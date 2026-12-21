begin;

-- Let an assigned driver indicate they are currently finishing another ride
-- before heading to this passenger's pickup, and update passenger cancellation
-- fee tiers:
--   assigned (including while on another ride): 0% fee (full refund)
--   driver_en_route: 50% fee (50% refund; odd cent kept by passenger)
--   arrived / in_progress: 100% charge (0% refund, no Stripe refund queued)
alter table public.bookings
  add column if not exists driver_on_other_ride_at timestamptz;

alter table public.bookings
  drop constraint if exists bookings_driver_on_other_ride_status_check;

alter table public.bookings
  add constraint bookings_driver_on_other_ride_status_check
  check (driver_on_other_ride_at is null or status = 'assigned');

create or replace function public.set_driver_on_other_ride(
  p_booking_id uuid,
  p_on_other_ride boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
begin
  perform private.require_live_ride_feature('lifecycle');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_on_other_ride is null then
    raise exception using errcode = '22023', message = 'Lifecycle status is invalid';
  end if;
  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
    and booking.assigned_driver_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;

  if v_booking.status <> 'assigned' then
    raise exception using errcode = 'P0001', message = 'Invalid lifecycle transition';
  end if;

  update public.bookings as booking
  set driver_on_other_ride_at = case
    when p_on_other_ride then coalesce(booking.driver_on_other_ride_at, pg_catalog.clock_timestamp())
    else null
  end
  where booking.id = p_booking_id
  returning * into v_booking;

  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;
revoke all on function public.set_driver_on_other_ride(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_driver_on_other_ride(uuid, boolean) to authenticated;

create or replace function public.update_booking_lifecycle(p_booking_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_allowed boolean := false;
begin
  perform private.require_live_ride_feature('lifecycle');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_status is null then
    raise exception using errcode = '22023', message = 'Lifecycle status is invalid';
  end if;
  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
    and booking.assigned_driver_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;

  if p_status = v_booking.status then
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
  end if;

  v_allowed := (v_booking.status = 'assigned' and p_status = 'driver_en_route')
    or (v_booking.status = 'driver_en_route' and p_status = 'arrived')
    or (v_booking.status = 'arrived' and p_status = 'in_progress')
    or (v_booking.status = 'in_progress' and p_status = 'completed');
  if not v_allowed then
    raise exception using errcode = 'P0001', message = 'Invalid lifecycle transition';
  end if;

  update public.bookings as booking
  set status = p_status,
      driver_on_other_ride_at = case when p_status = 'driver_en_route' then null else booking.driver_on_other_ride_at end
  where booking.id = p_booking_id
  returning * into v_booking;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;
revoke all on function public.update_booking_lifecycle(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_lifecycle(uuid, text) to authenticated;

-- Allow zero-refund cancellations (full fare kept once the driver has arrived).
alter table private.ride_cancellations
  drop constraint if exists ride_cancellations_refund_cents_check;

alter table private.ride_cancellations
  add constraint ride_cancellations_refund_cents_check
  check (refund_cents >= 0);

create or replace function public.cancel_accepted_ride(p_booking_id uuid, p_expected_status text, p_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  b public.bookings%rowtype;
  a private.booking_payment_attempts%rowtype;
  fee integer;
  refund integer;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or actor is null or (actor <> b.passenger_id and actor is distinct from b.assigned_driver_id) then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if b.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress') or b.status is distinct from p_expected_status then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  -- Cancellation fee tiers for passengers:
  --   assigned (including while driver finishes another ride): $0 (full refund)
  --   driver_en_route: 50% (odd cent stays with passenger)
  --   arrived / in_progress: 100% (no refund)
  fee := case
    when actor = b.assigned_driver_id or b.status = 'assigned' then 0
    when b.status = 'driver_en_route' then b.fare_total_cents / 2
    else b.fare_total_cents
  end;
  if p_fee_cents is distinct from fee then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  select * into a from private.booking_payment_attempts
  where booking_id = b.id order by attempt_number desc limit 1 for update;
  if not found or b.payment_status <> 'paid' or a.status <> 'paid' or a.amount_refunded_cents <> 0
     or a.amount_cents <> b.fare_total_cents or a.stripe_payment_intent_id is null then
    raise exception 'Payment still processing. Review cancellation again';
  end if;
  refund := a.amount_cents - fee;
  insert into private.ride_cancellations(booking_id, driver_id, cancelled_by, prior_status, attempt_id, fee_cents, refund_cents, outcome)
  values(
    b.id, b.assigned_driver_id, actor, b.status, a.id, fee, refund,
    case when refund > 0 then 'queued' else 'refunded' end
  );
  update public.bookings
  set status = 'cancelled',
      cancelled_at = clock_timestamp(),
      assigned_driver_id = null,
      assigned_at = null,
      driver_on_other_ride_at = null,
      driver_en_route_at = null,
      arrived_at = null,
      in_progress_at = null,
      cancellation_reason = case
        when actor = b.assigned_driver_id then 'Driver cancelled. Full refund requested.'
        when fee = 0 then 'Passenger cancelled before departure. Full refund requested.'
        when refund > 0 then 'Passenger cancelled after departure. 50% refund requested.'
        else 'Passenger cancelled after driver arrived. Full fare charged.'
      end
  where id = b.id returning * into b;
  return (to_jsonb(b) - 'passenger_id') || jsonb_build_object('feeCents', fee, 'refundCents', refund);
end
$function$;
revoke all on function public.cancel_accepted_ride(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.cancel_accepted_ride(uuid, text, integer) to authenticated;

create or replace function public.claim_ride_refund()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  c private.ride_cancellations%rowtype;
  a private.booking_payment_attempts%rowtype;
begin
  update private.ride_cancellations set outcome = 'review'
    where outcome = 'queued' and refund_cents > 0
      and (requested_at < now() - interval '20 hours' or tries >= 10) and retry_at <= now();
  select * into c from private.ride_cancellations
    where outcome = 'queued' and refund_cents > 0 and retry_at <= now()
    order by requested_at limit 1 for update skip locked;
  if not found then return '{}'::jsonb; end if;
  select * into a from private.booking_payment_attempts where id = c.attempt_id;
  if a.status <> 'paid' or a.amount_refunded_cents <> 0 or a.stripe_payment_intent_id is null then
    update private.ride_cancellations set outcome = 'review' where booking_id = c.booking_id;
    return '{}'::jsonb;
  end if;
  update private.ride_cancellations set tries = tries + 1, retry_at = now() + interval '5 minutes' where booking_id = c.booking_id;
  return jsonb_build_object('bookingId', c.booking_id, 'paymentIntentId', a.stripe_payment_intent_id, 'refundCents', c.refund_cents);
end
$function$;
revoke all on function public.claim_ride_refund() from public, anon, authenticated, service_role;
grant execute on function public.claim_ride_refund() to service_role;

commit;
