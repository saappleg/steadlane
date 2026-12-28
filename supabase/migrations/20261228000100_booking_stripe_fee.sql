begin;

-- Store the actual Stripe processing fee reported by Stripe for the captured
-- ride charge. The column stays null until the payment_intent.succeeded
-- webhook records the fee, so driver earnings can mark estimates as estimates.
alter table public.bookings
  add column if not exists stripe_fee_cents integer
    check (stripe_fee_cents is null or stripe_fee_cents between 0 and 500000);

comment on column public.bookings.stripe_fee_cents is
  'Actual Stripe processing fee in cents for the captured ride charge; null until recorded.';

create or replace function public.record_booking_stripe_fee(
  p_booking_id uuid,
  p_payment_intent_id text,
  p_stripe_fee_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
begin
  if p_booking_id is null
    or p_payment_intent_id is null
    or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$'
    or p_stripe_fee_cents is null
    or p_stripe_fee_cents < 0
    or p_stripe_fee_cents > 500000
  then
    raise exception using errcode = '22023', message = 'Stripe fee record is invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('recorded', false);
  end if;

  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.booking_id = v_booking.id
    and attempt.stripe_payment_intent_id = p_payment_intent_id
  order by attempt.attempt_number desc
  limit 1;
  if not found
    or v_attempt.status not in ('paid', 'partially_refunded', 'refunded')
    or p_stripe_fee_cents > v_attempt.amount_cents
  then
    return pg_catalog.jsonb_build_object('recorded', false);
  end if;

  update public.bookings as booking
  set stripe_fee_cents = p_stripe_fee_cents
  where booking.id = v_booking.id;

  return pg_catalog.jsonb_build_object('recorded', true);
end;
$function$;

revoke all on function public.record_booking_stripe_fee(uuid, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.record_booking_stripe_fee(uuid, text, integer) to service_role;

create or replace function public.get_driver_earnings()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_count bigint;
  v_gross_cents bigint;
  v_take_home_cents bigint;
  v_estimated_count bigint;
  v_activity jsonb;
begin
  perform private.require_live_ride_feature('earnings');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;

  with completed as (
    select
      coalesce(booking.fare_total_cents, 0) as fare_cents,
      coalesce(booking.fare_booking_fee_cents, 0) as booking_fee_cents,
      coalesce(
        booking.stripe_fee_cents,
        least(
          coalesce(booking.fare_total_cents, 0),
          ((coalesce(booking.fare_total_cents, 0) * 29 + 500) / 1000) + 30
        )
      ) as stripe_fee_cents,
      (booking.stripe_fee_cents is null) as stripe_fee_estimated,
      case
        when booking.pickup_fee_approved_at is not null then booking.pickup_fee_cents
        else 0
      end as pickup_fee_cents
    from public.bookings as booking
    where booking.assigned_driver_id = v_user_id
      and booking.status = 'completed'
  )
  select
    pg_catalog.count(*)::bigint,
    coalesce(pg_catalog.sum(completed.fare_cents), 0)::bigint,
    coalesce(
      pg_catalog.sum(
        greatest(
          0,
          completed.fare_cents - completed.booking_fee_cents - completed.stripe_fee_cents
        ) + completed.pickup_fee_cents
      ),
      0
    )::bigint,
    pg_catalog.count(*) filter (where completed.stripe_fee_estimated)
  into v_count, v_gross_cents, v_take_home_cents, v_estimated_count
  from completed;

  with completed as (
    select
      booking.id,
      booking.completed_at,
      coalesce(booking.fare_total_cents, 0) as fare_cents,
      coalesce(booking.fare_booking_fee_cents, 0) as booking_fee_cents,
      coalesce(
        booking.stripe_fee_cents,
        least(
          coalesce(booking.fare_total_cents, 0),
          ((coalesce(booking.fare_total_cents, 0) * 29 + 500) / 1000) + 30
        )
      ) as stripe_fee_cents,
      (booking.stripe_fee_cents is null) as stripe_fee_estimated,
      case
        when booking.pickup_fee_approved_at is not null then booking.pickup_fee_cents
        else 0
      end as pickup_fee_cents,
      booking.pickup_label,
      booking.destination_label,
      booking.currency,
      booking.payment_status,
      booking.provisional
    from public.bookings as booking
    where booking.assigned_driver_id = v_user_id
      and booking.status = 'completed'
    order by booking.completed_at desc
    limit 100
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'bookingId', completed.id,
        'completedAt', completed.completed_at,
        'pickupLabel', completed.pickup_label,
        'destinationLabel', completed.destination_label,
        'grossFareCents', completed.fare_cents,
        'bookingFeeCents', completed.booking_fee_cents,
        'stripeFeeCents', completed.stripe_fee_cents,
        'stripeFeeEstimated', completed.stripe_fee_estimated,
        'pickupFeeCents', completed.pickup_fee_cents,
        'takeHomePayCents', greatest(
          0,
          completed.fare_cents - completed.booking_fee_cents - completed.stripe_fee_cents
        ) + completed.pickup_fee_cents,
        'currency', completed.currency,
        'paymentStatus', completed.payment_status,
        'provisional', completed.provisional
      ) order by completed.completed_at desc
    ),
    '[]'::jsonb
  ) into v_activity
  from completed;

  return pg_catalog.jsonb_build_object(
    'summary', pg_catalog.jsonb_build_object(
      'currency', 'USD',
      'completedRideCount', v_count,
      'grossCompletedFareCents', v_gross_cents,
      'takeHomePayCents', v_take_home_cents,
      'estimatedStripeFeeCount', v_estimated_count,
      'provisional', true,
      'description', 'Gross completed provisional fares; not net earnings or a payout.',
      'takeHomeDescription',
        'Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout.'
    ),
    'activity', v_activity
  );
end;
$function$;

revoke all on function public.get_driver_earnings() from public, anon, authenticated, service_role;
grant execute on function public.get_driver_earnings() to authenticated;

commit;
