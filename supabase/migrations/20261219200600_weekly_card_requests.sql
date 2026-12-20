begin;

-- Authorize each occurrence separately using the existing ride PaymentIntent flow.

create or replace function private.enforce_card_only_and_weekly_gate()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.payment_method is not null and new.payment_method <> 'card' then
    raise exception using errcode = 'P0001', message = 'Only in-app card checkout is available';
  end if;
  if new.recurring_series_id is not null then
    perform private.require_live_ride_feature('weekly_bookings');
    perform private.require_live_ride_feature('payments');
  end if;
  return new;
end;
$function$;

create or replace function private.set_booking_payment_method(
  p_booking_ids uuid[],
  p_payment_method text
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
  v_result jsonb;
  v_count integer := 0;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_booking_ids is null
    or pg_catalog.cardinality(p_booking_ids) not between 1 and 100
    or p_payment_method not in ('card', 'cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other')
    or p_payment_method is null
  then
    raise exception using errcode = '22023', message = 'Payment method details are invalid';
  end if;
  if (select pg_catalog.count(distinct booking_id) from pg_catalog.unnest(p_booking_ids) as input(booking_id))
    <> pg_catalog.cardinality(p_booking_ids)
  then
    raise exception using errcode = '22023', message = 'Ride request list contains duplicates';
  end if;

  for v_booking in
    select booking.*
    from public.bookings as booking
    where booking.id = any(p_booking_ids)
      and booking.passenger_id = v_user_id
    order by booking.id
    for update
  loop
    v_count := v_count + 1;
    if v_booking.status <> 'pending' then
      raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
    end if;
    if p_payment_method = 'card' and v_booking.recurring_series_id is not null then
      perform private.require_live_ride_feature('weekly_bookings');
    end if;
    if v_booking.payment_method is not null and v_booking.payment_method <> p_payment_method then
      if not (
        v_booking.payment_method = 'card'
        and p_payment_method <> 'card'
        and v_booking.payment_status in ('authorization_failed', 'authorization_expired')
      ) then
        raise exception using errcode = 'P0001', message = 'Payment method already selected';
      end if;
    end if;
    if v_booking.payment_method = p_payment_method then
      continue;
    end if;
    update public.bookings as booking
    set payment_method = p_payment_method,
        payment_status = case when p_payment_method = 'card' then 'authorization_pending' else 'due_on_arrival' end,
        payment_authorized_at = null,
        payment_received_at = null,
        payment_received_by = null
    where booking.id = v_booking.id;
  end loop;

  if v_count <> pg_catalog.cardinality(p_booking_ids) then
    raise exception using errcode = '42501', message = 'One or more ride requests were not found';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(booking) order by booking.pickup_at),
    '[]'::jsonb
  ) into v_result
  from public.bookings as booking
  where booking.id = any(p_booking_ids)
    and booking.passenger_id = v_user_id;
  return pg_catalog.jsonb_build_object('bookings', v_result);
end;
$function$;

create or replace function private.prepare_booking_checkout(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
  v_attempt_found boolean := false;
  v_attempt_number integer;
  v_stale_payments jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id and booking.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if v_booking.payment_method <> 'card' then
    raise exception using errcode = 'P0001', message = 'This ride is not eligible for card authorization';
  end if;
  if v_booking.payment_status = 'reconciliation_required' then
    raise exception using errcode = 'P0001', message = 'Payment needs review before another payment can be attempted';
  end if;
  if v_booking.fare_total_cents not between 1 and 500000
    or v_booking.currency <> 'USD'
    or not v_booking.provisional
  then
    raise exception using errcode = 'P0001', message = 'Stored fare is not payable';
  end if;
  if v_booking.status not in ('pending', 'assigned') then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer payable';
  end if;

  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.booking_id = v_booking.id
  order by attempt.attempt_number desc
  limit 1
  for update;
  v_attempt_found := found;

  if v_attempt_found and v_attempt.status in ('authorized', 'capture_pending', 'capture_failed')
    and v_attempt.authorization_expires_at <= pg_catalog.clock_timestamp()
  then
    update private.booking_payment_attempts
    set status = 'authorization_expired',
        updated_at = pg_catalog.clock_timestamp()
    where id = v_attempt.id;
    update public.bookings
    set payment_status = 'authorization_expired',
        payment_authorized_at = null
    where id = v_booking.id;
    v_attempt.status := 'authorization_expired';
    v_booking.payment_status := 'authorization_expired';
  end if;

  if v_attempt_found and v_attempt.status in ('pending', 'authorized', 'capture_pending', 'capture_failed', 'paid', 'partially_refunded', 'refunded') then
    select coalesce(
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'payment_attempt_id', attempt.id,
        'amount_cents', attempt.amount_cents,
        'checkout_session_id', attempt.stripe_checkout_session_id,
        'payment_intent_id', attempt.stripe_payment_intent_id
      ) order by attempt.attempt_number desc),
      '[]'::jsonb
    ) into v_stale_payments
    from private.booking_payment_attempts as attempt
    where attempt.booking_id = v_booking.id
      and attempt.attempt_number < v_attempt.attempt_number
      and attempt.status in ('authorization_failed', 'authorization_expired', 'cancelled')
      and (attempt.stripe_checkout_session_id is not null or attempt.stripe_payment_intent_id is not null);
    return pg_catalog.jsonb_build_object(
      'payment_attempt_id', v_attempt.id,
      'payment_status', case when v_attempt.status = 'pending' then 'pending' else v_attempt.status end,
      'amount_cents', v_attempt.amount_cents,
      'currency', v_attempt.currency,
      'pickup_at', v_booking.pickup_at,
      'booking_status', v_booking.status,
      'checkout_session_id', v_attempt.stripe_checkout_session_id,
      'checkout_url', v_attempt.checkout_url,
      'payment_intent_id', v_attempt.stripe_payment_intent_id,
      'checkout_expires_at', v_attempt.checkout_expires_at,
      'stale_payments', v_stale_payments
    );
  end if;

  if v_booking.status = 'assigned'
    and v_booking.payment_status not in ('capture_failed', 'authorization_failed', 'authorization_expired', 'authorization_pending')
  then
    raise exception using errcode = 'P0001', message = 'Ride is not ready for a replacement authorization';
  end if;

  v_attempt_number := case when v_attempt_found then v_attempt.attempt_number + 1 else 1 end;
  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'payment_attempt_id', attempt.id,
      'amount_cents', attempt.amount_cents,
      'checkout_session_id', attempt.stripe_checkout_session_id,
      'payment_intent_id', attempt.stripe_payment_intent_id
    ) order by attempt.attempt_number desc),
    '[]'::jsonb
  ) into v_stale_payments
  from private.booking_payment_attempts as attempt
  where attempt.booking_id = v_booking.id
    and attempt.status in ('authorization_failed', 'authorization_expired', 'cancelled')
    and (attempt.stripe_checkout_session_id is not null or attempt.stripe_payment_intent_id is not null);
  insert into private.booking_payment_attempts (
    booking_id, passenger_id, attempt_number, amount_cents, currency, status
  ) values (
    v_booking.id, v_user_id, v_attempt_number, v_booking.fare_total_cents,
    pg_catalog.lower(v_booking.currency), 'pending'
  ) returning * into v_attempt;

  update public.bookings
  set payment_status = 'authorization_pending',
      payment_authorized_at = null
  where id = v_booking.id;

  return pg_catalog.jsonb_build_object(
    'payment_attempt_id', v_attempt.id,
    'payment_status', 'pending',
    'amount_cents', v_attempt.amount_cents,
    'currency', v_attempt.currency,
    'pickup_at', v_booking.pickup_at,
    'booking_status', v_booking.status,
    'checkout_session_id', null,
    'checkout_url', null,
    'payment_intent_id', null,
    'checkout_expires_at', null,
    'stale_payments', v_stale_payments
  );
end;
$function$;

create or replace function public.record_booking_payment_intent(
  p_payment_attempt_id uuid, p_booking_id uuid, p_payment_intent_id text
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
begin
  if p_payment_attempt_id is null or p_booking_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' then
    raise exception using errcode = '22023', message = 'Payment intent details are invalid';
  end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id for update;
  select attempt.* into v_attempt from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id and attempt.booking_id = p_booking_id for update;
  if not found or v_booking.status not in ('pending', 'assigned') or v_booking.payment_method <> 'card'
    or v_attempt.amount_cents <> v_booking.fare_total_cents
    or v_attempt.currency <> pg_catalog.lower(v_booking.currency)
    or v_attempt.status not in ('pending', 'authorized', 'capture_pending', 'capture_failed')
    or v_attempt.stripe_checkout_session_id is not null
  then raise exception using errcode = 'P0001', message = 'Ride payment attempt is no longer available'; end if;
  if v_attempt.stripe_payment_intent_id is not null and v_attempt.stripe_payment_intent_id <> p_payment_intent_id then
    raise exception using errcode = 'P0001', message = 'Payment attempt already has another intent';
  end if;
  update private.booking_payment_attempts set stripe_payment_intent_id = p_payment_intent_id,
    updated_at = pg_catalog.clock_timestamp() where id = p_payment_attempt_id;
  return pg_catalog.jsonb_build_object('recorded', true);
end;
$function$;

create or replace function public.create_recurring_bookings_with_dispatch(
  p_quote_id uuid,
  p_idempotency_key uuid,
  p_weekdays smallint[],
  p_start_date date,
  p_end_date date,
  p_pickup_time time without time zone,
  p_payment_method text,
  p_requested_driver_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_created jsonb;
  v_ids uuid[] := array[]::uuid[];
  v_payment jsonb;
  v_row jsonb;
  v_dispatch jsonb;
  v_booking_id uuid;
  v_bookings jsonb := '[]'::jsonb;
begin
  perform private.require_live_ride_feature('booking');
  perform private.require_live_ride_feature('weekly_bookings');
  perform private.require_live_ride_feature('payments');
  if p_payment_method is distinct from 'card' then raise exception 'Only card payments are supported'; end if;
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_requested_driver_id = v_user_id then
    raise exception using errcode = '22023', message = 'Drivers cannot request themselves';
  end if;
  v_created := public.create_recurring_bookings_from_quote(
    p_quote_id, p_idempotency_key, p_weekdays, p_start_date, p_end_date, p_pickup_time
  );
  if v_created is null or pg_catalog.jsonb_typeof(v_created -> 'bookings') <> 'array'
    or pg_catalog.jsonb_array_length(v_created -> 'bookings') not between 1 and 100
  then
    raise exception using errcode = 'P0001', message = 'Recurring booking service returned invalid requests';
  end if;
  for v_row in select item.value from pg_catalog.jsonb_array_elements(v_created -> 'bookings') as item(value)
  loop
    if not (v_row ? 'id') or (v_row ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception using errcode = 'P0001', message = 'Recurring booking service returned an invalid request ID';
    end if;
    v_ids := pg_catalog.array_append(v_ids, (v_row ->> 'id')::uuid);
  end loop;
  -- A replay after a driver decision must return the original series, not
  -- restart dispatch or try to change a past payment.
  if exists(select 1 from public.bookings where id=any(v_ids) and payment_method is not null) then
    return v_created;
  end if;
  v_payment := public.set_booking_payment_method(v_ids, p_payment_method);
  if v_payment is null or pg_catalog.jsonb_typeof(v_payment -> 'bookings') <> 'array'
    or pg_catalog.jsonb_array_length(v_payment -> 'bookings') <> pg_catalog.cardinality(v_ids)
  then
    raise exception using errcode = 'P0001', message = 'Payment method could not be saved';
  end if;
  for v_row in select item.value from pg_catalog.jsonb_array_elements(v_payment -> 'bookings') as item(value)
  loop
    v_booking_id := (v_row ->> 'id')::uuid;
    if v_row ->> 'status' = 'pending' then
      v_dispatch := public.initialize_booking_dispatch(v_booking_id, p_requested_driver_id);
      v_bookings := v_bookings || pg_catalog.jsonb_build_array(v_dispatch -> 'booking');
    else
      v_bookings := v_bookings || pg_catalog.jsonb_build_array(v_row);
    end if;
  end loop;
  return pg_catalog.jsonb_build_object('series', v_created -> 'series', 'bookings', v_bookings);
end;
$function$;

revoke all on function public.create_recurring_bookings_with_dispatch(uuid,uuid,smallint[],date,date,time without time zone,text,uuid) from public,anon,service_role;
grant execute on function public.create_recurring_bookings_with_dispatch(uuid,uuid,smallint[],date,date,time without time zone,text,uuid) to authenticated;
commit;
