-- Test-mode Stripe authorization and arrival-payment support for Steadlane.
-- Review this migration before applying it. It has not been applied.
-- Card holds are created when a passenger books, then captured after driver acceptance.
-- Weekly rides use a payment method collected on arrival.

do $migration$
begin
  lock table public.bookings in share row exclusive mode;
  if exists (
    select 1 from public.bookings where status in ('pending', 'assigned')
  ) then
    raise exception using message = 'Resolve existing pending or assigned rides before applying the Steadlane payment migration.';
  end if;
end;
$migration$;

alter table public.bookings
  add column payment_method text,
  add column payment_status text not null default 'method_required',
  add column payment_authorized_at timestamptz,
  add column payment_received_at timestamptz,
  add column payment_received_by uuid references public.profiles (id) on delete set null;

alter table public.bookings
  add constraint bookings_payment_method_check check (
    payment_method is null or payment_method in (
      'card', 'cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other'
    )
  ),
  add constraint bookings_payment_status_check check (
    payment_status in (
      'method_required',
      'authorization_pending',
      'authorized',
      'capture_pending',
      'capture_failed',
      'authorization_failed',
      'authorization_expired',
      'due_on_arrival',
      'received',
      'paid',
      'partially_refunded',
      'refunded',
      'reconciliation_required',
      'cancelled'
    )
  ),
  add constraint bookings_payment_receipt_check check (
    (payment_received_at is null and payment_received_by is null)
    or (
      payment_received_at is not null
      and payment_received_by is not null
      and payment_method in ('cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other')
      and payment_status in ('received', 'cancelled')
    )
  );

update public.bookings
set payment_status = 'cancelled'
where status = 'cancelled';

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;
grant usage on schema private to service_role;

create table private.booking_payment_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  attempt_number integer not null check (attempt_number > 0),
  amount_cents integer not null check (amount_cents between 1 and 500000),
  currency text not null default 'usd' check (currency = 'usd'),
  status text not null default 'pending' check (
    status in (
      'pending',
      'authorized',
      'capture_pending',
      'capture_failed',
      'authorization_failed',
      'authorization_expired',
      'paid',
      'cancelled',
      'partially_refunded',
      'refunded'
    )
  ),
  stripe_checkout_session_id text unique check (
    stripe_checkout_session_id is null or stripe_checkout_session_id ~ '^cs_test_[A-Za-z0-9]+$'
  ),
  stripe_payment_intent_id text unique check (
    stripe_payment_intent_id is null or stripe_payment_intent_id ~ '^pi_[A-Za-z0-9]+$'
  ),
  checkout_url text check (
    checkout_url is null or checkout_url ~ '^https://checkout[.]stripe[.]com/c/pay/cs_test_[A-Za-z0-9]+([?#].*)?$'
  ),
  checkout_expires_at timestamptz,
  authorized_at timestamptz,
  authorization_expires_at timestamptz,
  captured_at timestamptz,
  last_payment_intent_event_at timestamptz,
  amount_refunded_cents integer not null default 0 check (amount_refunded_cents between 0 and amount_cents),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint booking_payment_attempts_unique_number unique (booking_id, attempt_number),
  constraint booking_payment_attempts_checkout_fields check (
    (stripe_checkout_session_id is null and checkout_url is null and checkout_expires_at is null)
    or (stripe_checkout_session_id is not null and checkout_url is not null and checkout_expires_at is not null)
  ),
  constraint booking_payment_attempts_authorization_fields check (
    (authorized_at is null and authorization_expires_at is null)
    or (authorized_at is not null and authorization_expires_at > authorized_at)
  ),
  constraint booking_payment_attempts_refund_state check (
    (status = 'partially_refunded' and amount_refunded_cents > 0 and amount_refunded_cents < amount_cents)
    or (status = 'refunded' and amount_refunded_cents = amount_cents)
    or (status not in ('partially_refunded', 'refunded') and amount_refunded_cents <= amount_cents)
  )
);

create index booking_payment_attempts_booking_number_idx
  on private.booking_payment_attempts (booking_id, attempt_number desc);
create unique index booking_payment_attempts_one_open_idx
  on private.booking_payment_attempts (booking_id)
  where status in ('pending', 'authorized', 'capture_pending', 'capture_failed');

alter table private.booking_payment_attempts enable row level security;
revoke all on table private.booking_payment_attempts from public, anon, authenticated, service_role;

create table private.stripe_webhook_events (
  event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9]+$'),
  event_type text not null check (event_type in (
    'checkout.session.completed',
    'checkout.session.expired',
    'payment_intent.amount_capturable_updated',
    'payment_intent.succeeded',
    'payment_intent.payment_failed',
    'payment_intent.canceled',
    'charge.refunded'
  )),
  livemode boolean not null default false check (livemode = false),
  payment_attempt_id uuid,
  booking_id uuid,
  payment_intent_id text,
  processed_at timestamptz not null default pg_catalog.clock_timestamp()
);

alter table private.stripe_webhook_events enable row level security;
revoke all on table private.stripe_webhook_events from public, anon, authenticated, service_role;

create or replace function public.set_booking_payment_method(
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
  if not found or v_role <> 'passenger' then
    raise exception using errcode = 'P0001', message = 'Passenger role required';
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
      raise exception using errcode = 'P0001', message = 'Weekly rides require a payment method used on arrival';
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

revoke all on function public.set_booking_payment_method(uuid[], text) from public, anon, authenticated, service_role;
grant execute on function public.set_booking_payment_method(uuid[], text) to authenticated;

create or replace function public.prepare_booking_checkout(p_booking_id uuid)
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
  if not found or v_role <> 'passenger' then
    raise exception using errcode = 'P0001', message = 'Passenger role required';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id and booking.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if v_booking.payment_method <> 'card' or v_booking.recurring_series_id is not null then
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

revoke all on function public.prepare_booking_checkout(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_checkout(uuid) to authenticated;

create or replace function public.record_booking_checkout_session(
  p_payment_attempt_id uuid,
  p_checkout_session_id text,
  p_checkout_url text,
  p_checkout_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking_id uuid;
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
begin
  if p_payment_attempt_id is null or p_checkout_session_id is null or p_checkout_url is null
    or p_checkout_expires_at is null
    or p_checkout_session_id !~ '^cs_test_[A-Za-z0-9]+$'
    or p_checkout_url !~ '^https://checkout[.]stripe[.]com/c/pay/cs_test_[A-Za-z0-9]+([?#].*)?$'
    or p_checkout_url !~ ('^https://checkout[.]stripe[.]com/c/pay/' || p_checkout_session_id || '([?#].*)?$')
    or p_checkout_expires_at <= pg_catalog.clock_timestamp()
    or p_checkout_expires_at > pg_catalog.clock_timestamp() + interval '25 hours'
  then
    raise exception using errcode = '22023', message = 'Checkout session details are invalid';
  end if;

  select attempt.booking_id into v_booking_id
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id;
  if not found then
    raise exception using errcode = '42501', message = 'Payment attempt not found';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = v_booking_id
  for update;
  if not found
    or v_booking.status not in ('pending', 'assigned')
    or v_booking.payment_method <> 'card'
    or v_booking.payment_status = 'reconciliation_required'
    or (v_booking.status = 'assigned' and v_booking.payment_status <> 'authorization_pending')
  then
    raise exception using errcode = 'P0001', message = 'Ride is no longer ready for Checkout';
  end if;

  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id and attempt.booking_id = v_booking.id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Payment attempt not found';
  end if;
  if v_attempt.amount_cents <> v_booking.fare_total_cents
    or v_attempt.currency <> pg_catalog.lower(v_booking.currency)
  then
    raise exception using errcode = '22023', message = 'Checkout amount does not match the saved fare';
  end if;
  if v_attempt.status <> 'pending' then
    if v_attempt.stripe_checkout_session_id = p_checkout_session_id then
      return pg_catalog.jsonb_build_object('recorded', true, 'payment_status', v_booking.payment_status);
    end if;
    if v_attempt.status not in ('authorized', 'capture_pending', 'capture_failed')
      or v_attempt.stripe_checkout_session_id is not null
    then
      raise exception using errcode = 'P0001', message = 'Payment attempt is no longer pending';
    end if;
  end if;
  if v_attempt.stripe_checkout_session_id is not null
    and v_attempt.stripe_checkout_session_id <> p_checkout_session_id
  then
    raise exception using errcode = 'P0001', message = 'Payment attempt already has a Checkout session';
  end if;

  update private.booking_payment_attempts
  set stripe_checkout_session_id = p_checkout_session_id,
      checkout_url = p_checkout_url,
      checkout_expires_at = p_checkout_expires_at,
      updated_at = pg_catalog.clock_timestamp()
  where id = p_payment_attempt_id;
  update public.bookings
  set payment_status = 'authorization_pending'
  where id = v_booking.id and payment_status = 'authorization_pending';
  return pg_catalog.jsonb_build_object('recorded', true, 'payment_status', v_booking.payment_status);
end;
$function$;

revoke all on function public.record_booking_checkout_session(uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.record_booking_checkout_session(uuid, text, text, timestamptz) to service_role;

create or replace function public.expire_booking_checkout_session(
  p_payment_attempt_id uuid,
  p_checkout_session_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking_id uuid;
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
begin
  select attempt.booking_id into v_booking_id
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id;
  if not found then
    raise exception using errcode = '42501', message = 'Payment attempt not found';
  end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = v_booking_id for update;
  if not found then raise exception using errcode = '42501', message = 'Booking not found'; end if;
  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id for update;
  if not found or v_attempt.stripe_checkout_session_id <> p_checkout_session_id then
    raise exception using errcode = '42501', message = 'Checkout session not found';
  end if;
  if v_attempt.status = 'pending' then
    update private.booking_payment_attempts
    set status = 'authorization_expired', updated_at = pg_catalog.clock_timestamp()
    where id = v_attempt.id;
    if v_booking.status = 'pending'
      or (v_booking.status = 'assigned' and v_booking.payment_status = 'authorization_pending')
    then
      update public.bookings
      set payment_status = 'authorization_expired'
      where id = v_booking.id and payment_status <> 'reconciliation_required';
    end if;
  end if;
  return pg_catalog.jsonb_build_object('expired', true);
end;
$function$;

revoke all on function public.expire_booking_checkout_session(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.expire_booking_checkout_session(uuid, text) to service_role;

create or replace function public.record_unavailable_booking_checkout_session(
  p_payment_attempt_id uuid,
  p_booking_id uuid,
  p_checkout_session_id text,
  p_checkout_url text,
  p_checkout_expires_at timestamptz,
  p_payment_intent_id text,
  p_checkout_status text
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
  if p_payment_attempt_id is null or p_booking_id is null
    or p_checkout_session_id is null or p_checkout_url is null or p_checkout_expires_at is null
    or p_checkout_session_id !~ '^cs_test_[A-Za-z0-9]+$'
    or p_checkout_url !~ ('^https://checkout[.]stripe[.]com/c/pay/' || p_checkout_session_id || '$')
    or (p_payment_intent_id is not null and p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$')
    or p_checkout_status is null
    or p_checkout_status not in ('complete', 'expired')
    or p_checkout_expires_at > pg_catalog.clock_timestamp() + interval '25 hours'
  then
    raise exception using errcode = '22023', message = 'Unavailable Checkout session details are invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
  for update;
  if not found
    or v_booking.status not in ('pending', 'assigned')
    or v_booking.payment_method <> 'card'
    or v_booking.payment_status = 'reconciliation_required'
    or (v_booking.status = 'assigned' and v_booking.payment_status not in ('authorization_pending', 'authorized', 'capture_pending'))
  then
    raise exception using errcode = 'P0001', message = 'Ride is no longer ready for Checkout';
  end if;

  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id and attempt.booking_id = v_booking.id
  for update;
  if not found
    or v_attempt.amount_cents <> v_booking.fare_total_cents
    or v_attempt.currency <> pg_catalog.lower(v_booking.currency)
    or exists (
      select 1 from private.booking_payment_attempts as newer
      where newer.booking_id = v_booking.id and newer.attempt_number > v_attempt.attempt_number
    )
  then
    raise exception using errcode = '22023', message = 'Checkout session does not match the current ride payment';
  end if;
  if v_attempt.stripe_checkout_session_id is not null then
    if v_attempt.stripe_checkout_session_id = p_checkout_session_id then
      return pg_catalog.jsonb_build_object('recorded', true, 'checkout_status', p_checkout_status);
    end if;
    raise exception using errcode = 'P0001', message = 'Payment attempt already has a Checkout session';
  end if;
  if v_attempt.status not in ('pending', 'authorized', 'capture_pending', 'capture_failed')
    or (v_attempt.stripe_payment_intent_id is not null
      and p_payment_intent_id is not null
      and v_attempt.stripe_payment_intent_id <> p_payment_intent_id)
  then
    raise exception using errcode = 'P0001', message = 'Payment attempt is no longer available';
  end if;

  update private.booking_payment_attempts
  set stripe_checkout_session_id = p_checkout_session_id,
      checkout_url = p_checkout_url,
      checkout_expires_at = p_checkout_expires_at,
      stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_payment_intent_id),
      status = case
        when p_checkout_status = 'expired' and status = 'pending' then 'authorization_expired'
        else status
      end,
      updated_at = pg_catalog.clock_timestamp()
  where id = v_attempt.id;

  if p_checkout_status = 'expired' and v_attempt.status = 'pending'
    and (v_booking.status = 'pending' or v_booking.payment_status = 'authorization_pending')
  then
    update public.bookings
    set payment_status = 'authorization_expired',
        payment_authorized_at = null
    where id = v_booking.id and payment_status = 'authorization_pending';
  end if;
  return pg_catalog.jsonb_build_object('recorded', true, 'checkout_status', p_checkout_status);
end;
$function$;

revoke all on function public.record_unavailable_booking_checkout_session(uuid, uuid, text, text, timestamptz, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_unavailable_booking_checkout_session(uuid, uuid, text, text, timestamptz, text, text) to service_role;

create or replace function public.prepare_booking_capture(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
begin
  select booking.* into v_booking
  from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then raise exception using errcode = '42501', message = 'Booking not found'; end if;

  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.booking_id = v_booking.id
  order by attempt.attempt_number desc
  limit 1
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('should_capture', false, 'payment_status', v_booking.payment_status);
  end if;

  if v_booking.payment_status = 'reconciliation_required' then
    return pg_catalog.jsonb_build_object('should_capture', false, 'payment_status', 'reconciliation_required');
  end if;
  if v_attempt.status in ('paid', 'partially_refunded', 'refunded') then
    return pg_catalog.jsonb_build_object('should_capture', false, 'payment_status', 'paid');
  end if;
  if v_booking.status <> 'assigned' or v_booking.payment_method <> 'card'
    or v_attempt.status not in ('authorized', 'capture_pending', 'capture_failed')
    or v_attempt.authorization_expires_at <= pg_catalog.clock_timestamp()
    or v_attempt.amount_cents <> v_booking.fare_total_cents
    or v_attempt.currency <> pg_catalog.lower(v_booking.currency)
    or v_attempt.stripe_payment_intent_id is null
  then
    return pg_catalog.jsonb_build_object('should_capture', false, 'payment_status', v_booking.payment_status);
  end if;

  update private.booking_payment_attempts
  set status = 'capture_pending',
      updated_at = pg_catalog.clock_timestamp()
  where id = v_attempt.id;
  update public.bookings
  set payment_status = 'capture_pending'
  where id = v_booking.id;
  return pg_catalog.jsonb_build_object(
    'should_capture', true,
    'payment_attempt_id', v_attempt.id,
    'payment_intent_id', v_attempt.stripe_payment_intent_id,
    'amount_cents', v_attempt.amount_cents,
    'currency', v_attempt.currency
  );
end;
$function$;

revoke all on function public.prepare_booking_capture(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_capture(uuid) to service_role;

create or replace function public.record_booking_capture_failure(
  p_payment_attempt_id uuid,
  p_payment_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking_id uuid;
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
begin
  if p_payment_status <> 'capture_failed' then
    raise exception using errcode = '22023', message = 'Capture failure state is invalid';
  end if;
  select attempt.booking_id into v_booking_id
  from private.booking_payment_attempts as attempt where attempt.id = p_payment_attempt_id;
  if not found then raise exception using errcode = '42501', message = 'Payment attempt not found'; end if;

  select booking.* into v_booking from public.bookings as booking where booking.id = v_booking_id for update;
  if not found then raise exception using errcode = '42501', message = 'Booking not found'; end if;
  select attempt.* into v_attempt from private.booking_payment_attempts as attempt where attempt.id = p_payment_attempt_id for update;
  if not found then raise exception using errcode = '42501', message = 'Payment attempt not found'; end if;

  if v_attempt.status in ('capture_pending', 'capture_failed')
    and v_booking.status = 'assigned'
    and v_booking.payment_status <> 'reconciliation_required'
  then
    update private.booking_payment_attempts
    set status = 'capture_failed', updated_at = pg_catalog.clock_timestamp()
    where id = v_attempt.id;
    update public.bookings set payment_status = 'capture_failed' where id = v_booking.id;
  end if;
  return pg_catalog.jsonb_build_object('recorded', true);
end;
$function$;

revoke all on function public.record_booking_capture_failure(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.record_booking_capture_failure(uuid, text) to service_role;

create or replace function public.prepare_booking_reauthorization(
  p_booking_id uuid,
  p_payment_attempt_id uuid,
  p_payment_status text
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
  if p_booking_id is null or p_payment_attempt_id is null
    or p_payment_status is null
    or p_payment_status not in ('authorization_failed', 'authorization_expired')
  then
    raise exception using errcode = '22023', message = 'Card reauthorization details are invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then raise exception using errcode = '42501', message = 'Booking not found'; end if;
  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id and attempt.booking_id = v_booking.id
  for update;
  if not found
    or v_booking.status <> 'assigned'
    or v_booking.payment_method <> 'card'
    or v_booking.payment_status <> 'capture_failed'
    or v_attempt.status <> 'capture_failed'
    or exists (
      select 1 from private.booking_payment_attempts as newer
      where newer.booking_id = v_booking.id and newer.attempt_number > v_attempt.attempt_number
    )
  then
    raise exception using errcode = 'P0001', message = 'Ride is not ready for card reauthorization';
  end if;

  update private.booking_payment_attempts
  set status = p_payment_status,
      updated_at = pg_catalog.clock_timestamp()
  where id = v_attempt.id;
  update public.bookings
  set payment_status = p_payment_status,
      payment_authorized_at = null
  where id = v_booking.id;
  return pg_catalog.jsonb_build_object('prepared', true, 'payment_status', p_payment_status);
end;
$function$;

revoke all on function public.prepare_booking_reauthorization(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_reauthorization(uuid, uuid, text) to service_role;

create or replace function public.record_stale_booking_payment_success(
  p_booking_id uuid,
  p_payment_attempt_id uuid,
  p_payment_intent_id text,
  p_amount_received_cents integer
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
  if p_booking_id is null or p_payment_attempt_id is null
    or p_payment_intent_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$'
    or p_amount_received_cents is null or p_amount_received_cents < 1
  then
    raise exception using errcode = '22023', message = 'Payment reconciliation details are invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then raise exception using errcode = '42501', message = 'Booking not found'; end if;
  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.id = p_payment_attempt_id and attempt.booking_id = v_booking.id
  for update;
  if not found or v_attempt.status not in ('authorization_failed', 'authorization_expired', 'cancelled')
    or not exists (
      select 1 from private.booking_payment_attempts as newer
      where newer.booking_id = v_booking.id and newer.attempt_number > v_attempt.attempt_number
    )
    or v_attempt.amount_cents <> p_amount_received_cents
    or (v_attempt.stripe_payment_intent_id is not null
      and v_attempt.stripe_payment_intent_id <> p_payment_intent_id)
  then
    raise exception using errcode = '22023', message = 'Completed payment does not match the saved ride fare';
  end if;

  update private.booking_payment_attempts
  set stripe_payment_intent_id = p_payment_intent_id,
      status = case
        when amount_refunded_cents = amount_cents then 'refunded'
        when amount_refunded_cents > 0 then 'partially_refunded'
        else 'paid'
      end,
      captured_at = coalesce(captured_at, pg_catalog.clock_timestamp()),
      last_payment_intent_event_at = greatest(
        coalesce(last_payment_intent_event_at, pg_catalog.clock_timestamp()),
        pg_catalog.clock_timestamp()
      ),
      updated_at = pg_catalog.clock_timestamp()
  where id = v_attempt.id;
  update public.bookings
  set payment_status = 'reconciliation_required',
      payment_received_at = null,
      payment_received_by = null
  where id = v_booking.id;
  return pg_catalog.jsonb_build_object('recorded', true, 'payment_status', 'reconciliation_required');
end;
$function$;

revoke all on function public.record_stale_booking_payment_success(uuid, uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_stale_booking_payment_success(uuid, uuid, text, integer) to service_role;

create or replace function public.prepare_booking_payment_release(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_payments jsonb := '[]'::jsonb;
begin
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then raise exception using errcode = '42501', message = 'Booking not found'; end if;
  if v_booking.status <> 'cancelled' or v_booking.payment_method <> 'card' then
    return pg_catalog.jsonb_build_object('release_required', false, 'payments', '[]'::jsonb);
  end if;
  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'payment_attempt_id', attempt.id,
      'checkout_session_id', attempt.stripe_checkout_session_id,
      'payment_intent_id', attempt.stripe_payment_intent_id
    ) order by attempt.attempt_number desc),
    '[]'::jsonb
  ) into v_payments
  from private.booking_payment_attempts as attempt
  where attempt.booking_id = v_booking.id
    and attempt.status in (
      'pending', 'authorized', 'capture_pending', 'capture_failed',
      'authorization_failed', 'authorization_expired', 'cancelled'
    )
    and (attempt.stripe_checkout_session_id is not null or attempt.stripe_payment_intent_id is not null);
  return pg_catalog.jsonb_build_object(
    'release_required', pg_catalog.jsonb_array_length(v_payments) > 0,
    'payments', v_payments
  );
end;
$function$;

revoke all on function public.prepare_booking_payment_release(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_payment_release(uuid) to service_role;

create or replace function public.mark_booking_payment_received(p_booking_id uuid)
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
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role <> 'driver' then raise exception using errcode = 'P0001', message = 'Driver role required'; end if;

  select booking.* into v_booking
  from public.bookings as booking where booking.id = p_booking_id for update;
  if not found or v_booking.assigned_driver_id <> v_user_id or v_booking.status <> 'assigned' then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;
  if v_booking.payment_method not in ('cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other') then
    raise exception using errcode = 'P0001', message = 'Ride is not paid on arrival';
  end if;
  if v_booking.payment_status = 'received' then
    return pg_catalog.to_jsonb(v_booking);
  end if;
  if v_booking.payment_status <> 'due_on_arrival' then
    raise exception using errcode = 'P0001', message = 'Arrival payment is not due';
  end if;

  update public.bookings
  set payment_status = 'received',
      payment_received_at = pg_catalog.clock_timestamp(),
      payment_received_by = v_user_id
  where id = p_booking_id
  returning * into v_booking;
  return pg_catalog.to_jsonb(v_booking);
end;
$function$;

revoke all on function public.mark_booking_payment_received(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mark_booking_payment_received(uuid) to authenticated;

create or replace function public.process_stripe_webhook_event(
  p_event_id text,
  p_event_type text,
  p_livemode boolean,
  p_payment_attempt_id uuid,
  p_booking_id uuid,
  p_checkout_session_id text,
  p_payment_intent_id text,
  p_amount_cents integer,
  p_amount_received_cents integer,
  p_amount_capturable_cents integer,
  p_amount_refunded_cents integer,
  p_currency text,
  p_session_payment_status text,
  p_intent_status text,
  p_capture_method text,
  p_event_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_attempt_id uuid := p_payment_attempt_id;
  v_booking_id uuid := p_booking_id;
  v_booking public.bookings%rowtype;
  v_attempt private.booking_payment_attempts%rowtype;
  v_duplicate boolean := false;
  v_applied boolean := false;
  v_should_capture boolean := false;
  v_cancel_payment_intent boolean := false;
  v_effective_refund_cents integer;
  v_current_attempt boolean := false;
  v_event_is_stale boolean := false;
begin
  if p_event_id is null or p_event_id !~ '^evt_[A-Za-z0-9]+$'
    or p_event_type not in (
      'checkout.session.completed', 'checkout.session.expired',
      'payment_intent.amount_capturable_updated', 'payment_intent.succeeded',
      'payment_intent.payment_failed', 'payment_intent.canceled', 'charge.refunded'
    )
    or p_livemode is distinct from false
    or p_event_created_at is null
    or p_event_created_at > pg_catalog.clock_timestamp() + interval '5 minutes'
  then
    raise exception using errcode = '22023', message = 'Stripe event is invalid';
  end if;

  if p_event_type = 'charge.refunded' and v_attempt_id is null and p_payment_intent_id is not null then
    select attempt.id, attempt.booking_id into v_attempt_id, v_booking_id
    from private.booking_payment_attempts as attempt
    where attempt.stripe_payment_intent_id = p_payment_intent_id;
  end if;

  insert into private.stripe_webhook_events (
    event_id, event_type, livemode, payment_attempt_id, booking_id, payment_intent_id
  ) values (
    p_event_id, p_event_type, p_livemode, v_attempt_id, v_booking_id, p_payment_intent_id
  ) on conflict (event_id) do nothing;
  if not found then
    v_duplicate := true;
    select event.payment_attempt_id, event.booking_id, event.payment_intent_id
    into v_attempt_id, v_booking_id, p_payment_intent_id
    from private.stripe_webhook_events as event
    where event.event_id = p_event_id;
  end if;

  if v_attempt_id is null and p_payment_intent_id is not null then
    select attempt.id, attempt.booking_id into v_attempt_id, v_booking_id
    from private.booking_payment_attempts as attempt
    where attempt.stripe_payment_intent_id = p_payment_intent_id;
  end if;
  if v_booking_id is null and v_attempt_id is not null then
    select attempt.booking_id into v_booking_id
    from private.booking_payment_attempts as attempt where attempt.id = v_attempt_id;
  end if;

  if v_booking_id is null then
    return pg_catalog.jsonb_build_object('duplicate', v_duplicate, 'applied', false);
  end if;

  select booking.* into v_booking
  from public.bookings as booking where booking.id = v_booking_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('duplicate', v_duplicate, 'applied', false);
  end if;
  if v_attempt_id is null then
    select attempt.id into v_attempt_id
    from private.booking_payment_attempts as attempt
    where attempt.booking_id = v_booking.id
    order by attempt.attempt_number desc limit 1;
  end if;
  select attempt.* into v_attempt
  from private.booking_payment_attempts as attempt
  where attempt.id = v_attempt_id and attempt.booking_id = v_booking.id
  for update;
  if not found then
    return pg_catalog.jsonb_build_object('duplicate', v_duplicate, 'applied', false);
  end if;
  select not exists (
    select 1 from private.booking_payment_attempts as newer
    where newer.booking_id = v_booking.id and newer.attempt_number > v_attempt.attempt_number
  ) into v_current_attempt;
  v_event_is_stale := v_attempt.last_payment_intent_event_at is not null
    and p_event_created_at < v_attempt.last_payment_intent_event_at;

  if v_duplicate then
    v_should_capture := p_event_type = 'payment_intent.amount_capturable_updated'
      and v_current_attempt
      and v_booking.payment_method = 'card'
      and v_booking.status = 'assigned'
      and v_attempt.status in ('authorized', 'capture_pending', 'capture_failed')
      and v_attempt.authorization_expires_at > pg_catalog.clock_timestamp();
    v_cancel_payment_intent := (v_booking.status = 'cancelled' or not v_current_attempt
      or v_booking.payment_method <> 'card' or v_booking.payment_status = 'reconciliation_required')
      and v_attempt.status in ('pending', 'authorized', 'capture_pending', 'capture_failed', 'cancelled', 'authorization_failed', 'authorization_expired')
      and p_payment_intent_id is not null;
    return pg_catalog.jsonb_build_object(
      'duplicate', true,
      'applied', true,
      'should_capture', v_should_capture,
      'cancel_payment_intent', v_cancel_payment_intent,
      'booking_id', v_booking.id
    );
  end if;

  if v_attempt.booking_id <> v_booking.id
    or v_attempt.passenger_id <> v_booking.passenger_id
    or (p_payment_attempt_id is not null and p_payment_attempt_id <> v_attempt.id)
    or (p_booking_id is not null and p_booking_id <> v_booking.id)
    or (p_amount_cents is not null and p_amount_cents <> v_attempt.amount_cents)
    or (p_currency is not null and pg_catalog.lower(p_currency) <> v_attempt.currency)
  then
    raise exception using errcode = '22023', message = 'Stripe event does not match the saved ride fare';
  end if;

  if p_event_type like 'checkout.session.%' then
    if p_checkout_session_id is null or p_checkout_session_id !~ '^cs_test_[A-Za-z0-9]+$' then
      raise exception using errcode = '22023', message = 'Checkout session ID is invalid';
    end if;
    if v_attempt.stripe_checkout_session_id is not null
      and v_attempt.stripe_checkout_session_id <> p_checkout_session_id
    then
      raise exception using errcode = '22023', message = 'Checkout session does not match the saved attempt';
    end if;
    if p_payment_intent_id is not null and p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' then
      raise exception using errcode = '22023', message = 'Payment intent ID is invalid';
    end if;
    if v_booking.status = 'cancelled' or not v_current_attempt or v_booking.payment_method <> 'card'
      or v_booking.payment_status = 'reconciliation_required'
    then
      if v_attempt.status not in ('paid', 'partially_refunded', 'refunded') then
        update private.booking_payment_attempts
        set stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_checkout_session_id),
            stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_payment_intent_id),
            checkout_url = coalesce(checkout_url, 'https://checkout.stripe.com/c/pay/' || p_checkout_session_id),
            checkout_expires_at = coalesce(checkout_expires_at, pg_catalog.clock_timestamp() + interval '24 hours'),
            status = 'cancelled',
            updated_at = pg_catalog.clock_timestamp()
        where id = v_attempt.id;
      end if;
      v_cancel_payment_intent := p_payment_intent_id is not null
        and v_attempt.status not in ('paid', 'partially_refunded', 'refunded');
    else
      update private.booking_payment_attempts
      set stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_checkout_session_id),
          stripe_payment_intent_id = coalesce(stripe_payment_intent_id, p_payment_intent_id),
          checkout_url = coalesce(checkout_url, 'https://checkout.stripe.com/c/pay/' || p_checkout_session_id),
          checkout_expires_at = coalesce(checkout_expires_at, pg_catalog.clock_timestamp() + interval '24 hours'),
          status = case when p_event_type = 'checkout.session.expired' and status = 'pending' then 'authorization_expired' else status end,
          updated_at = pg_catalog.clock_timestamp()
      where id = v_attempt.id;
      if p_event_type = 'checkout.session.expired'
        and v_attempt.status = 'pending'
        and v_booking.status in ('pending', 'assigned')
        and v_booking.payment_method = 'card'
      then
        update public.bookings
        set payment_status = 'authorization_expired', payment_authorized_at = null
        where id = v_booking.id and payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required');
      end if;
    end if;
    v_applied := true;
  elsif p_event_type = 'payment_intent.amount_capturable_updated' then
    if p_payment_intent_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$'
      or p_capture_method <> 'manual'
      or p_intent_status <> 'requires_capture'
      or p_amount_received_cents <> 0
      or p_amount_capturable_cents <> v_attempt.amount_cents
      or v_attempt.stripe_payment_intent_id is not null
        and v_attempt.stripe_payment_intent_id <> p_payment_intent_id
    then
      raise exception using errcode = '22023', message = 'Stripe authorization does not match the saved ride fare';
    end if;
    if v_booking.status = 'cancelled' or not v_current_attempt or v_booking.payment_method <> 'card'
      or v_booking.payment_status = 'reconciliation_required'
    then
      if v_attempt.status not in ('paid', 'partially_refunded', 'refunded') then
        update private.booking_payment_attempts
        set stripe_payment_intent_id = p_payment_intent_id,
            status = 'cancelled',
            last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
            updated_at = pg_catalog.clock_timestamp()
        where id = v_attempt.id;
      end if;
      v_cancel_payment_intent := true;
    elsif v_event_is_stale then
      v_applied := true;
    elsif v_attempt.status in ('paid', 'partially_refunded', 'refunded') then
      v_applied := true;
    elsif p_event_created_at + interval '7 days' <= pg_catalog.clock_timestamp() + interval '2 minutes' then
      update private.booking_payment_attempts
      set stripe_payment_intent_id = p_payment_intent_id,
          status = 'authorization_expired',
          last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
          updated_at = pg_catalog.clock_timestamp()
      where id = v_attempt.id;
      update public.bookings
      set payment_status = 'authorization_expired', payment_authorized_at = null
      where id = v_booking.id and payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required');
      v_cancel_payment_intent := true;
    else
      update private.booking_payment_attempts
      set stripe_payment_intent_id = p_payment_intent_id,
          status = case when v_booking.status = 'assigned' then 'capture_pending' else 'authorized' end,
          authorized_at = coalesce(authorized_at, p_event_created_at),
          authorization_expires_at = coalesce(authorization_expires_at, p_event_created_at + interval '7 days'),
          last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
          updated_at = pg_catalog.clock_timestamp()
      where id = v_attempt.id;
      if v_booking.status = 'assigned' then
        update public.bookings
        set payment_status = 'capture_pending', payment_authorized_at = coalesce(payment_authorized_at, p_event_created_at)
        where id = v_booking.id and payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required');
        v_should_capture := true;
      else
        update public.bookings
        set payment_status = 'authorized', payment_authorized_at = coalesce(payment_authorized_at, p_event_created_at)
        where id = v_booking.id and payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required');
      end if;
    end if;
    v_applied := true;
  elsif p_event_type = 'payment_intent.succeeded' then
    if p_payment_intent_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$'
      or p_capture_method <> 'manual'
      or p_intent_status <> 'succeeded'
      or p_amount_received_cents <> v_attempt.amount_cents
      or (v_attempt.stripe_payment_intent_id is not null and v_attempt.stripe_payment_intent_id <> p_payment_intent_id)
    then
      raise exception using errcode = '22023', message = 'Stripe capture does not match the saved ride fare';
    end if;
    v_effective_refund_cents := greatest(v_attempt.amount_refunded_cents, coalesce(p_amount_refunded_cents, 0));
    update private.booking_payment_attempts
    set stripe_payment_intent_id = p_payment_intent_id,
        last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
        status = case
          when v_effective_refund_cents = amount_cents then 'refunded'
          when v_effective_refund_cents > 0 then 'partially_refunded'
          else 'paid'
        end,
        captured_at = coalesce(captured_at, p_event_created_at),
        updated_at = pg_catalog.clock_timestamp()
    where id = v_attempt.id;
    if v_current_attempt and v_booking.payment_method = 'card' and v_booking.status = 'assigned'
      and v_booking.payment_status <> 'reconciliation_required'
    then
      update public.bookings
      set payment_status = case
            when v_effective_refund_cents = v_attempt.amount_cents then 'refunded'
            when v_effective_refund_cents > 0 then 'partially_refunded'
            else 'paid'
          end,
          payment_received_at = null,
          payment_received_by = null
      where id = v_booking.id;
    else
      update public.bookings
      set payment_status = 'reconciliation_required',
          payment_received_at = null,
          payment_received_by = null
      where id = v_booking.id;
    end if;
    v_applied := true;
  elsif p_event_type = 'payment_intent.payment_failed' then
    if p_payment_intent_id is null
      or (v_attempt.stripe_payment_intent_id is not null and v_attempt.stripe_payment_intent_id <> p_payment_intent_id)
    then
      raise exception using errcode = '22023', message = 'Stripe failure does not match the saved payment';
    end if;
    if not v_event_is_stale and v_attempt.status not in ('paid', 'partially_refunded', 'refunded') then
      if v_booking.status = 'cancelled' or not v_current_attempt or v_booking.payment_method <> 'card'
        or v_booking.payment_status = 'reconciliation_required'
      then
        update private.booking_payment_attempts
        set stripe_payment_intent_id = p_payment_intent_id,
            status = 'cancelled',
            last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
            updated_at = pg_catalog.clock_timestamp()
        where id = v_attempt.id;
        v_cancel_payment_intent := true;
      elsif v_booking.status = 'assigned' and v_attempt.status in ('capture_pending', 'capture_failed') then
        update private.booking_payment_attempts
        set stripe_payment_intent_id = p_payment_intent_id,
            status = 'capture_failed',
            last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
            updated_at = pg_catalog.clock_timestamp()
        where id = v_attempt.id;
        update public.bookings set payment_status = 'capture_failed' where id = v_booking.id
          and payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required');
      elsif v_booking.status = 'pending' and v_attempt.status in ('pending', 'authorization_failed') then
        update private.booking_payment_attempts
        set stripe_payment_intent_id = p_payment_intent_id,
            status = 'authorization_failed',
            last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
            updated_at = pg_catalog.clock_timestamp()
        where id = v_attempt.id;
        update public.bookings set payment_status = 'authorization_failed', payment_authorized_at = null where id = v_booking.id
          and payment_status <> 'reconciliation_required';
      end if;
    end if;
    v_applied := true;
  elsif p_event_type = 'payment_intent.canceled' then
    if p_payment_intent_id is null
      or (v_attempt.stripe_payment_intent_id is not null and v_attempt.stripe_payment_intent_id <> p_payment_intent_id)
    then
      raise exception using errcode = '22023', message = 'Stripe cancellation does not match the saved payment';
    end if;
    if not v_event_is_stale and v_attempt.status not in ('paid', 'partially_refunded', 'refunded') then
      update private.booking_payment_attempts
      set stripe_payment_intent_id = p_payment_intent_id,
          status = case when v_booking.status in ('pending', 'assigned') and v_current_attempt and v_booking.payment_method = 'card'
            then 'authorization_expired' else 'cancelled' end,
          last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
          updated_at = pg_catalog.clock_timestamp()
      where id = v_attempt.id;
      if v_booking.status in ('pending', 'assigned') and v_current_attempt and v_booking.payment_method = 'card' then
      update public.bookings set payment_status = 'authorization_expired', payment_authorized_at = null where id = v_booking.id
        and payment_status <> 'reconciliation_required';
      elsif v_booking.status = 'cancelled' and v_booking.payment_status <> 'reconciliation_required' then
        update public.bookings set payment_status = 'cancelled', payment_authorized_at = null where id = v_booking.id;
      end if;
    end if;
    v_applied := true;
  elsif p_event_type = 'charge.refunded' then
    if p_payment_intent_id is null or p_amount_refunded_cents is null
      or p_amount_refunded_cents < 0 or p_amount_refunded_cents > v_attempt.amount_cents
      or v_attempt.stripe_payment_intent_id is distinct from p_payment_intent_id
    then
      raise exception using errcode = '22023', message = 'Stripe refund total is invalid';
    end if;
    v_effective_refund_cents := greatest(v_attempt.amount_refunded_cents, p_amount_refunded_cents);
    update private.booking_payment_attempts
    set amount_refunded_cents = v_effective_refund_cents,
        last_payment_intent_event_at = greatest(coalesce(last_payment_intent_event_at, p_event_created_at), p_event_created_at),
        captured_at = coalesce(captured_at, p_event_created_at),
        status = case
          when v_effective_refund_cents = v_attempt.amount_cents then 'refunded'
          when v_effective_refund_cents > 0 then 'partially_refunded'
          else 'paid'
        end,
        updated_at = pg_catalog.clock_timestamp()
    where id = v_attempt.id;
    if v_current_attempt and v_booking.payment_method = 'card' and v_booking.status = 'assigned'
      and v_booking.payment_status <> 'reconciliation_required'
    then
      update public.bookings
      set payment_status = case
            when v_effective_refund_cents = v_attempt.amount_cents then 'refunded'
            when v_effective_refund_cents > 0 then 'partially_refunded'
            else 'paid'
          end,
          payment_received_at = null,
          payment_received_by = null
      where id = v_booking.id;
    else
      update public.bookings
      set payment_status = 'reconciliation_required',
          payment_received_at = null,
          payment_received_by = null
      where id = v_booking.id;
    end if;
    v_applied := true;
  else
    if p_payment_intent_id is not null then
      raise exception using errcode = '22023', message = 'Unexpected Stripe payment intent event';
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'duplicate', false,
    'applied', v_applied,
    'should_capture', v_should_capture,
    'cancel_payment_intent', v_cancel_payment_intent,
    'booking_id', v_booking.id
  );
end;
$function$;

revoke all on function public.process_stripe_webhook_event(text, text, boolean, uuid, uuid, text, text, integer, integer, integer, integer, text, text, text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.process_stripe_webhook_event(text, text, boolean, uuid, uuid, text, text, integer, integer, integer, integer, text, text, text, text, timestamptz) to service_role;

create or replace function private.guard_booking_payment_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_authorization_ok boolean := false;
begin
  if old.status = 'pending' and new.status = 'assigned' then
    if new.payment_method = 'card' then
      select exists (
        select 1
        from private.booking_payment_attempts as attempt
        where attempt.booking_id = new.id
          and attempt.status = 'authorized'
          and attempt.amount_cents = new.fare_total_cents
          and attempt.currency = pg_catalog.lower(new.currency)
          and attempt.authorization_expires_at > pg_catalog.clock_timestamp() + interval '2 minutes'
          and attempt.authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      ) into v_authorization_ok;
      if new.payment_status <> 'authorized'
        or new.payment_authorized_at is null
        or new.payment_authorized_at <= pg_catalog.clock_timestamp() - interval '6 days 23 hours'
        or not v_authorization_ok
      then
        raise exception using errcode = 'P0001', message = 'A fresh card authorization is required before accepting this ride';
      end if;
    elsif new.payment_method not in ('cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other')
      or new.payment_status <> 'due_on_arrival'
    then
      raise exception using errcode = 'P0001', message = 'An arrival payment method is required before accepting this ride';
    end if;
  end if;

  if old.status = 'pending' and new.status = 'cancelled' then
    if new.payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required') then
      new.payment_status := 'cancelled';
    end if;
    new.payment_received_at := null;
    new.payment_received_by := null;
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_booking_payment_transition() from public, anon, authenticated, service_role;

create trigger bookings_guard_payment_transition
  before update of status on public.bookings
  for each row execute function private.guard_booking_payment_transition();

drop policy if exists bookings_select_open_driver_queue on public.bookings;
create policy bookings_select_open_driver_queue
  on public.bookings
  for select
  to authenticated
  using (
    status = 'pending'
    and (
      (payment_method in ('cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other') and payment_status = 'due_on_arrival')
      or (
        payment_method = 'card'
        and payment_status = 'authorized'
        and payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
        and payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
      )
    )
    and exists (
      select 1 from public.profiles as profile
      where profile.id = (select auth.uid()) and profile.role = 'driver'
    )
    and exists (
      select 1
      from public.driver_weekly_availability as availability
      where availability.driver_id = (select auth.uid())
        and availability.day_of_week = extract(
          isodow from (bookings.pickup_at at time zone 'America/New_York')
        )::smallint
        and (bookings.pickup_at at time zone 'America/New_York')::time >= availability.start_time
        and (bookings.pickup_at at time zone 'America/New_York')::time < availability.end_time
    )
    and not exists (
      select 1
      from public.driver_responses as response
      where response.booking_id = bookings.id
        and response.driver_id = (select auth.uid())
    )
  );
