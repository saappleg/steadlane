alter table private.booking_payment_attempts add column incremental_until timestamptz;
alter table public.bookings add column incremental_hold boolean not null default false;
grant select(incremental_hold) on public.bookings to authenticated;
create function private.choose_ride_hold() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending' and new.status='assigned' and new.extra_time_v1 and new.recurring_series_id is null
     and new.payment_method='card' and new.payment_status='authorized' then
    new.incremental_hold := coalesce((select a.status='authorized' and a.amount_cents=new.fare_total_cents
      and least(a.incremental_until,a.authorization_expires_at) >
        greatest(new.pickup_at,clock_timestamp()) + interval '12 hours' + new.duration_minutes * interval '1 minute'
      and a.incremental_until is not null from private.booking_payment_attempts a
      where a.booking_id=new.id order by attempt_number desc limit 1),false);
  end if;
  return new;
end $$;
revoke all on function private.choose_ride_hold() from public,anon,authenticated;
create trigger choose_ride_hold before update of status on public.bookings for each row execute function private.choose_ride_hold();

alter function public.prepare_booking_capture(uuid) rename to prepare_standard_booking_capture;
revoke all on function public.prepare_standard_booking_capture(uuid) from public,anon,authenticated,service_role;
create function public.prepare_booking_capture(p_booking_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bookings%rowtype;
begin
  select * into b from public.bookings where id=p_booking_id for update;
  if b.incremental_hold then
    return jsonb_build_object('should_capture',false,'payment_status',b.payment_status);
  end if;
  return public.prepare_standard_booking_capture(p_booking_id);
end $$;
revoke all on function public.prepare_booking_capture(uuid) from public,anon,authenticated;
grant execute on function public.prepare_booking_capture(uuid) to service_role;

-- Lock the booking before the attempt throughout. Only the Worker can register
-- Stripe eligibility, read terminal settlement amounts or confirm a capture.
create function public.ride_hold(p_action text,p_booking uuid default null,p_intent text default null,
 p_amount integer default null,p_until timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bookings%rowtype; a private.booking_payment_attempts%rowtype; target integer;
begin
  if p_action='list' then
    return (select coalesce(jsonb_agg(id),'[]'::jsonb) from (
      select id from public.bookings where incremental_hold and status in ('completed','cancelled')
      and payment_status='authorized' order by id limit 10) q);
  end if;
  select * into b from public.bookings where id=p_booking for update;
  if not found then return null; end if;
  select * into a from private.booking_payment_attempts where booking_id=b.id order by attempt_number desc limit 1 for update;
  if not found or a.stripe_payment_intent_id is null or
    (p_action <> 'prepare' and a.stripe_payment_intent_id is distinct from p_intent) then return null; end if;
  if not b.incremental_hold then
    if p_action='register' and b.status='pending' and a.amount_cents=p_amount and p_until>clock_timestamp() then
      update private.booking_payment_attempts set incremental_until=p_until where id=a.id;
    end if;
    return null;
  end if;
  if b.payment_status <> 'authorized' or a.status <> 'authorized' then return 'true'::jsonb; end if;
  if b.status='completed' then target:=b.fare_total_cents+b.extra_time_cents;
  elsif b.status='cancelled' then
    select fee_cents into strict target from private.ride_cancellations where booking_id=b.id and attempt_id=a.id;
  end if;
  if p_action='prepare' and target is not null then
    return jsonb_build_object('booking',b.id,'attempt',a.id,'intent',a.stripe_payment_intent_id,
      'base',a.amount_cents,'target',target,'completed',b.status='completed');
  elsif p_action='paid' and p_amount>0 and (target=p_amount or (b.status='completed' and p_amount=a.amount_cents)) then
    update private.booking_payment_attempts set status='paid',amount_cents=p_amount,captured_at=clock_timestamp(),updated_at=clock_timestamp() where id=a.id;
    update public.bookings set payment_status='paid',extra_time_paid_at=case when p_amount>a.amount_cents then clock_timestamp() end where id=b.id;
  elsif p_action='released' and target=0 then
    update private.booking_payment_attempts set status='cancelled',updated_at=clock_timestamp() where id=a.id;
    update public.bookings set payment_status='cancelled',payment_authorized_at=null where id=b.id;
  elsif p_action in ('paid','released','review') then
    update public.bookings set payment_status='reconciliation_required' where id=b.id;
  end if;
  return 'true'::jsonb;
end $$;
revoke all on function public.ride_hold(text,uuid,text,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.ride_hold(text,uuid,text,integer,timestamptz) to service_role;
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
  if not found or b.payment_status <> (case when b.incremental_hold then 'authorized' else 'paid' end) or a.status <> b.payment_status or a.amount_refunded_cents <> 0
     or a.amount_cents <> b.fare_total_cents or a.stripe_payment_intent_id is null then
    raise exception 'Payment still processing. Review cancellation again';
  end if;
  refund := case when b.incremental_hold then 0 else a.amount_cents - fee end;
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
        when b.incremental_hold and fee=0 then 'No fee. Card hold release requested.'
        when b.incremental_hold then 'Cancellation fee will be taken from the card hold.'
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

