-- Test-only native ride authorization and optional post-ride driver tips.
-- The $100 limit is a test implementation ceiling, not approved production pricing.

begin;

-- New tip charges require payment, tip-intake, and settlement gates. The
-- settlement worker checks its own gate and test-only credentials so it can
-- finish already-paid tips after intake or ride payments are switched off.
-- Turning settlement off stops new claims; a transfer already claimed by a
-- Worker may finish.
alter table private.live_ride_feature_flags
  add column tip_settlement_enabled boolean not null default false;

create or replace function private.live_ride_feature_enabled(p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select case p_feature
      when 'booking' then flags.booking_enabled
      when 'payments' then flags.payments_enabled
      when 'lifecycle' then flags.lifecycle_enabled
      when 'tracking' then flags.tracking_enabled
      when 'earnings' then flags.earnings_enabled
      when 'support' then flags.support_enabled
      when 'driver_profiles' then flags.driver_profiles_enabled
      when 'driver_route_estimates' then flags.driver_route_estimates_enabled
      when 'driver_feedback' then flags.driver_feedback_enabled
      when 'tips' then flags.tips_enabled
      when 'weekly_bookings' then flags.weekly_bookings_enabled
      when 'tip_settlement' then flags.tip_settlement_enabled
      else false
    end
    from private.live_ride_feature_flags as flags
    where flags.singleton
  ), false);
$function$;
revoke all on function private.live_ride_feature_enabled(text) from public, anon, authenticated, service_role;

alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings add constraint bookings_payment_method_check
  check (payment_method is null or payment_method = 'card');

create or replace function public.set_booking_payment_method(p_booking_ids uuid[], p_payment_method text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
begin
  if p_payment_method is distinct from 'card' then
    raise exception using errcode = '22023', message = 'Only in-app card checkout is available';
  end if;
  perform private.require_live_ride_feature('payments');
  return private.set_booking_payment_method(p_booking_ids, p_payment_method);
end;
$function$;
revoke all on function public.set_booking_payment_method(uuid[], text) from public, anon, authenticated, service_role;
grant execute on function public.set_booking_payment_method(uuid[], text) to authenticated;

create or replace function private.enforce_card_only_and_weekly_gate()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.payment_method is not null and new.payment_method <> 'card' then
    raise exception using errcode = 'P0001', message = 'Only in-app card checkout is available';
  end if;
  if new.recurring_series_id is not null then
    perform private.require_live_ride_feature('weekly_bookings');
    raise exception using errcode = 'P0001', message = 'Weekly rides remain unavailable until card authorization is supported';
  end if;
  return new;
end;
$function$;
revoke all on function private.enforce_card_only_and_weekly_gate() from public, anon, authenticated, service_role;
create trigger bookings_enforce_card_only_weekly_gate
  before insert or update of payment_method, recurring_series_id on public.bookings
  for each row execute function private.enforce_card_only_and_weekly_gate();

revoke all on function public.mark_booking_payment_received(uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_recurring_bookings_with_dispatch(uuid, uuid, smallint[], date, date, time without time zone, text, uuid)
  from public, anon, authenticated, service_role;

create or replace function public.prepare_booking_payment_intent(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_result jsonb;
begin
  perform private.require_live_ride_feature('payments');
  v_result := private.prepare_booking_checkout(p_booking_id);
  return (v_result - 'checkout_url' - 'checkout_session_id' - 'checkout_expires_at')
    || pg_catalog.jsonb_build_object('booking_id', p_booking_id);
end;
$function$;
revoke all on function public.prepare_booking_payment_intent(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_payment_intent(uuid) to authenticated;
revoke all on function public.prepare_booking_checkout(uuid) from public, anon, authenticated, service_role;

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
    or v_booking.recurring_series_id is not null or v_attempt.amount_cents <> v_booking.fare_total_cents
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
revoke all on function public.record_booking_payment_intent(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.record_booking_payment_intent(uuid, uuid, text) to service_role;

create or replace function public.fail_booking_payment_intent_creation(p_payment_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_booking_id uuid; v_recorded boolean := false;
begin
  update private.booking_payment_attempts as attempt
  set status = 'authorization_failed', updated_at = pg_catalog.clock_timestamp()
  where attempt.id = p_payment_attempt_id and attempt.status = 'pending'
  returning attempt.booking_id into v_booking_id;
  if found then
    update public.bookings as booking set payment_status = 'authorization_failed', payment_authorized_at = null
    where booking.id = v_booking_id and booking.status in ('pending', 'assigned')
      and booking.payment_method = 'card' and booking.payment_status = 'authorization_pending';
    v_recorded := true;
  end if;
  return pg_catalog.jsonb_build_object('recorded', v_recorded);
end;
$function$;
revoke all on function public.fail_booking_payment_intent_creation(uuid) from public, anon, authenticated, service_role;
grant execute on function public.fail_booking_payment_intent_creation(uuid) to service_role;

create table private.driver_stripe_connect_accounts (
  driver_id uuid primary key references public.profiles (id) on delete restrict,
  stripe_account_id text not null unique check (stripe_account_id ~ '^acct_[A-Za-z0-9]+$'),
  details_submitted boolean not null default false,
  payouts_enabled boolean not null default false,
  transfers_active boolean not null default false,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.driver_stripe_connect_accounts enable row level security;
revoke all on table private.driver_stripe_connect_accounts from public, anon, authenticated, service_role;

create table private.ride_tips (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete restrict,
  passenger_id uuid not null references public.profiles (id) on delete restrict,
  driver_id uuid not null references public.profiles (id) on delete restrict,
  amount_cents integer not null check (amount_cents between 50 and 10000),
  status text not null default 'pending' check (status in ('pending', 'transfer_pending', 'transferred', 'failed', 'refunded', 'reconciliation_required')),
  transferred_at timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (passenger_id <> driver_id)
);
alter table private.ride_tips enable row level security;
revoke all on table private.ride_tips from public, anon, authenticated, service_role;

create table private.ride_tip_payment_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tip_id uuid not null references private.ride_tips (id) on delete restrict,
  attempt_number integer not null check (attempt_number > 0),
  amount_cents integer not null check (amount_cents between 50 and 10000),
  payment_intent_id text unique check (payment_intent_id is null or payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
  transfer_id text unique check (transfer_id is null or transfer_id ~ '^tr_[A-Za-z0-9]+$'),
  status text not null default 'pending' check (status in ('pending', 'transfer_pending', 'transferred', 'failed', 'refunded', 'reconciliation_required')),
  transfer_claim_token uuid,
  transfer_claim_expires_at timestamptz,
  transfer_attempt_count smallint not null default 0 check (transfer_attempt_count between 0 and 12),
  transfer_retry_started_at timestamptz,
  transfer_retry_at timestamptz,
  transfer_last_error text check (transfer_last_error is null or transfer_last_error in (
    'stripe_unavailable', 'transfer_invalid_response', 'storage_unavailable',
    'late_success_after_closed', 'max_attempts', 'retry_window_expired', 'refund_requires_review'
  )),
  last_event_created_at timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (tip_id, attempt_number),
  check ((transfer_claim_token is null) = (transfer_claim_expires_at is null)),
  check (status = 'transfer_pending' or (transfer_claim_token is null and transfer_claim_expires_at is null))
);
alter table private.ride_tip_payment_attempts enable row level security;
revoke all on table private.ride_tip_payment_attempts from public, anon, authenticated, service_role;
create unique index ride_tip_payment_attempts_one_open_idx
  on private.ride_tip_payment_attempts (tip_id) where status in ('pending', 'transfer_pending');
create index ride_tip_transfer_retry_ready_idx
  on private.ride_tip_payment_attempts (transfer_retry_at, id)
  where status = 'transfer_pending' and transfer_id is null;

create table private.ride_tip_webhook_events (
  event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9]+$'),
  event_type text not null check (event_type in ('payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled', 'charge.refunded')),
  tip_id uuid references private.ride_tips (id) on delete set null,
  attempt_id uuid references private.ride_tip_payment_attempts (id) on delete set null,
  payment_intent_id text,
  processed_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.ride_tip_webhook_events enable row level security;
revoke all on table private.ride_tip_webhook_events from public, anon, authenticated, service_role;

create or replace function public.get_my_stripe_connect_account()
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_account private.driver_stripe_connect_accounts%rowtype;
begin
  perform private.require_live_ride_feature('tips');
  if v_user_id is null or not exists (select 1 from public.profiles p where p.id = v_user_id and p.role = 'driver') then
    raise exception using errcode = '42501', message = 'Driver access required';
  end if;
  select account.* into v_account from private.driver_stripe_connect_accounts account where account.driver_id = v_user_id;
  return pg_catalog.jsonb_build_object('connected', found,
    'accountId', case when found then v_account.stripe_account_id else null end,
    'detailsSubmitted', coalesce(v_account.details_submitted, false),
    'payoutsEnabled', coalesce(v_account.payouts_enabled, false),
    'transfersActive', coalesce(v_account.transfers_active, false));
end;
$function$;
revoke all on function public.get_my_stripe_connect_account() from public, anon, authenticated, service_role;
grant execute on function public.get_my_stripe_connect_account() to authenticated;

create or replace function public.get_driver_stripe_connect_account_id(p_driver_id uuid)
returns text language sql stable security definer set search_path = ''
as $function$
  select account.stripe_account_id from private.driver_stripe_connect_accounts account
  where account.driver_id = p_driver_id and account.details_submitted
    and account.payouts_enabled and account.transfers_active;
$function$;
revoke all on function public.get_driver_stripe_connect_account_id(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_driver_stripe_connect_account_id(uuid) to service_role;

create or replace function public.record_driver_stripe_connect_account(p_driver_id uuid, p_account_id text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
begin
  if p_driver_id is null or p_account_id !~ '^acct_[A-Za-z0-9]+$'
    or not exists (select 1 from public.profiles p where p.id = p_driver_id and p.role = 'driver')
  then raise exception using errcode = '22023', message = 'Driver Connect details are invalid'; end if;
  insert into private.driver_stripe_connect_accounts (driver_id, stripe_account_id)
  values (p_driver_id, p_account_id)
  on conflict (driver_id) do update
    set stripe_account_id = excluded.stripe_account_id, updated_at = pg_catalog.clock_timestamp()
    where private.driver_stripe_connect_accounts.stripe_account_id = excluded.stripe_account_id;
  if not found then raise exception using errcode = 'P0001', message = 'Driver already has another Connect account'; end if;
  return pg_catalog.jsonb_build_object('recorded', true);
end;
$function$;
revoke all on function public.record_driver_stripe_connect_account(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.record_driver_stripe_connect_account(uuid, text) to service_role;

create or replace function public.sync_driver_stripe_connect_account(
  p_account_id text, p_details_submitted boolean, p_payouts_enabled boolean, p_transfers_active boolean
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_driver_id uuid;
begin
  update private.driver_stripe_connect_accounts
  set details_submitted = p_details_submitted, payouts_enabled = p_payouts_enabled,
      transfers_active = p_transfers_active, updated_at = pg_catalog.clock_timestamp()
  where stripe_account_id = p_account_id returning driver_id into v_driver_id;
  return pg_catalog.jsonb_build_object('recorded', v_driver_id is not null);
end;
$function$;
revoke all on function public.sync_driver_stripe_connect_account(text, boolean, boolean, boolean) from public, anon, authenticated, service_role;
grant execute on function public.sync_driver_stripe_connect_account(text, boolean, boolean, boolean) to service_role;

create or replace function public.prepare_booking_tip_payment(p_booking_id uuid, p_amount_cents integer)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_tip private.ride_tips%rowtype;
  v_attempt private.ride_tip_payment_attempts%rowtype;
  v_attempt_no integer;
  v_has_tip boolean;
begin
  perform private.require_live_ride_feature('payments');
  perform private.require_live_ride_feature('tips');
  perform private.require_live_ride_feature('tip_settlement');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_amount_cents is null or p_amount_cents not between 50 and 10000 then
    raise exception using errcode = '22023', message = 'Tip amount must be between 50 cents and 100 dollars';
  end if;
  select booking.* into v_booking from public.bookings booking
  where booking.id = p_booking_id and booking.passenger_id = v_user_id and booking.status = 'completed'
    and booking.payment_method = 'card' and booking.payment_status = 'paid'
  for update;
  if not found or v_booking.assigned_driver_id is null then
    raise exception using errcode = '42501', message = 'Completed card-paid ride not found';
  end if;
  if not exists (select 1 from private.driver_stripe_connect_accounts account
    where account.driver_id = v_booking.assigned_driver_id and account.details_submitted
      and account.payouts_enabled and account.transfers_active)
  then raise exception using errcode = 'P0001', message = 'The assigned driver payout account is not ready to receive tips'; end if;

  select tip.* into v_tip from private.ride_tips tip where tip.booking_id = v_booking.id for update;
  v_has_tip := found;
  if v_has_tip then
    select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
    where attempt.tip_id = v_tip.id order by attempt.attempt_number desc limit 1 for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'The previous tip payment requires review';
    end if;
    if v_tip.status = 'reconciliation_required' then
      raise exception using errcode = 'P0001', message = 'The previous tip payment requires review';
    end if;
    if v_tip.status <> 'failed' then
      if v_tip.amount_cents <> p_amount_cents then
        raise exception using errcode = 'P0001', message = 'A tip amount has already been submitted for this ride';
      end if;
      return pg_catalog.jsonb_build_object('tipId', v_tip.id, 'paymentAttemptId', v_attempt.id,
        'paymentIntentId', v_attempt.payment_intent_id, 'amountCents', v_attempt.amount_cents,
        'currency', 'usd', 'status', v_attempt.status);
    end if;
    if v_attempt.status <> 'failed' or not exists (
      select 1 from private.ride_tip_webhook_events event
      where event.attempt_id = v_attempt.id and event.event_type = 'payment_intent.canceled'
    ) then
      raise exception using errcode = 'P0001', message = 'The previous tip payment requires review before retry';
    end if;
  end if;
  if not v_has_tip then
    insert into private.ride_tips (booking_id, passenger_id, driver_id, amount_cents)
    values (v_booking.id, v_user_id, v_booking.assigned_driver_id, p_amount_cents) returning * into v_tip;
    v_attempt_no := 1;
  else
    update private.ride_tips set amount_cents = p_amount_cents, status = 'pending',
      updated_at = pg_catalog.clock_timestamp() where id = v_tip.id returning * into v_tip;
    select coalesce(pg_catalog.max(attempt.attempt_number), 0) + 1 into v_attempt_no
    from private.ride_tip_payment_attempts attempt where attempt.tip_id = v_tip.id;
  end if;
  insert into private.ride_tip_payment_attempts (tip_id, attempt_number, amount_cents)
  values (v_tip.id, v_attempt_no, p_amount_cents) returning * into v_attempt;
  return pg_catalog.jsonb_build_object('tipId', v_tip.id, 'paymentAttemptId', v_attempt.id,
    'paymentIntentId', null, 'amountCents', v_attempt.amount_cents, 'currency', 'usd', 'status', v_attempt.status);
end;
$function$;
revoke all on function public.prepare_booking_tip_payment(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_tip_payment(uuid, integer) to authenticated;

create or replace function public.record_ride_tip_payment_intent(p_tip_id uuid, p_attempt_id uuid, p_payment_intent_id text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_tip private.ride_tips%rowtype; v_attempt private.ride_tip_payment_attempts%rowtype;
begin
  if p_tip_id is null or p_attempt_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' then
    raise exception using errcode = '22023', message = 'Tip PaymentIntent details are invalid';
  end if;
  select tip.* into v_tip from private.ride_tips tip where tip.id = p_tip_id for update;
  select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
  where attempt.id = p_attempt_id and attempt.tip_id = p_tip_id for update;
  if not found or v_tip.status <> 'pending' or v_attempt.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Tip attempt is no longer pending';
  end if;
  if v_attempt.payment_intent_id is not null and v_attempt.payment_intent_id <> p_payment_intent_id then
    raise exception using errcode = 'P0001', message = 'Tip attempt already has another intent';
  end if;
  update private.ride_tip_payment_attempts set payment_intent_id = p_payment_intent_id,
    updated_at = pg_catalog.clock_timestamp() where id = p_attempt_id;
  return pg_catalog.jsonb_build_object('recorded', true);
end;
$function$;
revoke all on function public.record_ride_tip_payment_intent(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.record_ride_tip_payment_intent(uuid, uuid, text) to service_role;

create or replace function public.get_booking_tip(p_booking_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_tip private.ride_tips%rowtype;
  v_attempt private.ride_tip_payment_attempts%rowtype;
begin
  perform private.require_live_ride_feature('tips');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if not exists (select 1 from public.bookings booking where booking.id = p_booking_id and booking.passenger_id = v_user_id) then
    raise exception using errcode = '42501', message = 'Ride request not found';
  end if;
  select tip.* into v_tip from private.ride_tips tip where tip.booking_id = p_booking_id;
  if not found then return pg_catalog.jsonb_build_object('tip', null); end if;
  select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
  where attempt.tip_id = v_tip.id order by attempt.attempt_number desc limit 1;
  return pg_catalog.jsonb_build_object('tip', pg_catalog.jsonb_build_object(
    'id', v_tip.id, 'amountCents', v_tip.amount_cents, 'status', v_tip.status, 'createdAt', v_tip.created_at
  ));
end;
$function$;
revoke all on function public.get_booking_tip(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_booking_tip(uuid) to authenticated;

create or replace function public.get_driver_tip_earnings()
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid(); v_count integer; v_amount bigint; v_activity jsonb;
begin
  perform private.require_live_ride_feature('earnings');
  if v_user_id is null or not exists (select 1 from public.profiles profile where profile.id = v_user_id and profile.role = 'driver') then
    raise exception using errcode = '42501', message = 'Driver access required';
  end if;
  select count(*)::integer, coalesce(sum(tip.amount_cents), 0) into v_count, v_amount
  from private.ride_tips tip where tip.driver_id = v_user_id and tip.status = 'transferred';
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'bookingId', tip.booking_id, 'amountCents', tip.amount_cents, 'createdAt', tip.transferred_at, 'currency', 'USD'
  ) order by tip.transferred_at desc), '[]'::jsonb) into v_activity
  from (select * from private.ride_tips item where item.driver_id = v_user_id and item.status = 'transferred'
    order by item.transferred_at desc limit 100) tip;
  return pg_catalog.jsonb_build_object(
    'summary', pg_catalog.jsonb_build_object('tipCount', v_count, 'transferredTipCents', v_amount, 'currency', 'USD'),
    'activity', v_activity
  );
end;
$function$;
revoke all on function public.get_driver_tip_earnings() from public, anon, authenticated, service_role;
grant execute on function public.get_driver_tip_earnings() to authenticated;

create or replace function public.apply_ride_tip_stripe_event(
  p_event_id text, p_event_type text, p_tip_id uuid, p_attempt_id uuid,
  p_payment_intent_id text, p_amount_cents integer, p_currency text,
  p_capture_method text, p_intent_status text, p_amount_received_cents integer,
  p_amount_refunded_cents integer, p_event_created_at timestamptz
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_tip private.ride_tips%rowtype; v_attempt private.ride_tip_payment_attempts%rowtype;
  v_duplicate boolean := false;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_event_id !~ '^evt_[A-Za-z0-9]+$' or p_event_type not in (
    'payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled', 'charge.refunded'
  ) or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' or p_currency is distinct from 'usd'
    or p_event_created_at is null or p_event_created_at > pg_catalog.clock_timestamp() + interval '5 minutes'
  then raise exception using errcode = '22023', message = 'Tip payment event is invalid'; end if;
  select tip.* into v_tip from private.ride_tips tip where tip.id = p_tip_id for update;
  select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
  where attempt.id = p_attempt_id and attempt.tip_id = p_tip_id for update;
  if not found or v_attempt.payment_intent_id is distinct from p_payment_intent_id
    or v_attempt.amount_cents <> p_amount_cents
  then raise exception using errcode = '22023', message = 'Tip payment event does not match the saved tip'; end if;
  insert into private.ride_tip_webhook_events (event_id, event_type, tip_id, attempt_id, payment_intent_id)
  values (p_event_id, p_event_type, p_tip_id, p_attempt_id, p_payment_intent_id)
  on conflict (event_id) do nothing;
  if not found then v_duplicate := true; end if;

  if p_event_type = 'payment_intent.succeeded' then
    if p_capture_method <> 'automatic' or p_intent_status <> 'succeeded'
      or p_amount_received_cents <> v_attempt.amount_cents
    then raise exception using errcode = '22023', message = 'Tip charge does not match the saved amount'; end if;
    if not v_duplicate and v_attempt.status = 'pending' then
      update private.ride_tip_payment_attempts
      set status = 'transfer_pending',
          transfer_retry_started_at = v_now,
          transfer_retry_at = v_now,
          last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
          updated_at = v_now
      where id = v_attempt.id;
      update private.ride_tips set status = 'transfer_pending', updated_at = v_now where id = v_tip.id;
      v_attempt.status := 'transfer_pending';
    elsif not v_duplicate and v_attempt.status = 'transfer_pending' then
      update private.ride_tip_payment_attempts
      set last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
          updated_at = v_now
      where id = v_attempt.id;
    elsif not v_duplicate and v_attempt.status in ('failed', 'refunded', 'reconciliation_required') then
      -- A charge arriving after its attempt was closed needs manual reconciliation.
      update private.ride_tip_payment_attempts
      set status = 'reconciliation_required', transfer_claim_token = null,
          transfer_claim_expires_at = null, transfer_last_error = 'late_success_after_closed',
          last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
          updated_at = v_now
      where id = v_attempt.id;
      update private.ride_tips set status = 'reconciliation_required', updated_at = v_now where id = v_tip.id;
      v_attempt.status := 'reconciliation_required';
    end if;

    -- Never authorize an inline payout from the webhook path. The Worker must
    -- use claim_pending_ride_tip_transfers and its claim token before Stripe.
  elsif p_event_type = 'payment_intent.payment_failed' then
    -- A failed card attempt leaves the PaymentIntent reusable. Keep this
    -- attempt open so retries use the same intent and cannot double-charge.
    if not v_duplicate and v_attempt.status = 'pending' then
      update private.ride_tip_payment_attempts
      set last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
        updated_at = pg_catalog.clock_timestamp() where id = v_attempt.id;
    end if;
  elsif p_event_type = 'payment_intent.canceled' then
    -- Stripe cancellation is terminal, so a retry may safely create a new
    -- PaymentIntent after this cancellation event is durably recorded.
    if not v_duplicate and v_attempt.status = 'pending' then
      update private.ride_tip_payment_attempts
      set status = 'failed', last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
        updated_at = pg_catalog.clock_timestamp() where id = v_attempt.id;
      update private.ride_tips set status = 'failed', updated_at = pg_catalog.clock_timestamp() where id = v_tip.id;
    end if;
  elsif p_event_type = 'charge.refunded' then
    if p_amount_refunded_cents is null or p_amount_refunded_cents < 0 or p_amount_refunded_cents > v_attempt.amount_cents then
      raise exception using errcode = '22023', message = 'Tip refund amount is invalid';
    end if;
    if not v_duplicate then
      update private.ride_tip_payment_attempts
      set status = 'reconciliation_required', transfer_claim_token = null,
        transfer_claim_expires_at = null, transfer_last_error = 'refund_requires_review',
        updated_at = v_now where id = v_attempt.id;
      update private.ride_tips set status = 'reconciliation_required', updated_at = v_now where id = v_tip.id;
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'duplicate', v_duplicate,
    'queuedForSettlement', v_attempt.status = 'transfer_pending',
    'tipId', v_tip.id, 'paymentAttemptId', v_attempt.id, 'bookingId', v_tip.booking_id
  );
end;
$function$;
revoke all on function public.apply_ride_tip_stripe_event(text, text, uuid, uuid, text, integer, text, text, text, integer, integer, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.apply_ride_tip_stripe_event(text, text, uuid, uuid, text, integer, text, text, text, integer, integer, timestamptz)
  to service_role;

create or replace function public.get_ride_tip_event_context(p_payment_intent_id text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_tip private.ride_tips%rowtype;
  v_attempt private.ride_tip_payment_attempts%rowtype;
begin
  if p_payment_intent_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' then
    raise exception using errcode = '22023', message = 'Payment intent ID is invalid';
  end if;
  select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
  where attempt.payment_intent_id = p_payment_intent_id;
  if not found then return pg_catalog.jsonb_build_object('found', false); end if;
  select tip.* into v_tip from private.ride_tips tip where tip.id = v_attempt.tip_id;
  if not found then return pg_catalog.jsonb_build_object('found', false); end if;
  return pg_catalog.jsonb_build_object(
    'found', true, 'tipId', v_tip.id, 'attemptId', v_attempt.id,
    'amountCents', v_attempt.amount_cents
  );
end;
$function$;
revoke all on function public.get_ride_tip_event_context(text) from public, anon, authenticated, service_role;
grant execute on function public.get_ride_tip_event_context(text) to service_role;

-- Workers claim small batches with short database locks, then call Stripe
-- outside the transaction using the stable attempt-based idempotency key.
-- The 22-hour retry window stays inside Stripe's idempotency-key retention.
create or replace function public.claim_pending_ride_tip_transfers(p_limit integer default 10)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_claims jsonb;
begin
  if p_limit is null or p_limit not between 1 and 10 then
    raise exception using errcode = '22023', message = 'Tip transfer batch size is invalid';
  end if;
  if not private.live_ride_feature_enabled('tip_settlement') then
    return pg_catalog.jsonb_build_object('settlementEnabled', false, 'claims', '[]'::jsonb);
  end if;

  -- Expired work that reached its retry bound is surfaced for reconciliation.
  with expired as materialized (
    update private.ride_tip_payment_attempts as attempt
    set status = 'reconciliation_required',
        transfer_claim_token = null,
        transfer_claim_expires_at = null,
        transfer_last_error = case
          when attempt.transfer_attempt_count >= 12 then 'max_attempts'
          else 'retry_window_expired'
        end,
        updated_at = v_now
    where attempt.status = 'transfer_pending'
      and attempt.transfer_id is null
      and attempt.transfer_retry_started_at is not null
      and (attempt.transfer_claim_expires_at is null or attempt.transfer_claim_expires_at <= v_now)
      and (attempt.transfer_attempt_count >= 12
        or attempt.transfer_retry_started_at <= v_now - interval '22 hours')
    returning attempt.tip_id
  )
  update private.ride_tips as tip
  set status = 'reconciliation_required', updated_at = v_now
  where tip.id in (select expired.tip_id from expired);

  with candidates as materialized (
    select attempt.id, tip.booking_id, attempt.amount_cents,
      account.stripe_account_id as connected_account_id
    from private.ride_tip_payment_attempts as attempt
    join private.ride_tips as tip on tip.id = attempt.tip_id
    join public.bookings as booking on booking.id = tip.booking_id
    join private.driver_stripe_connect_accounts as account on account.driver_id = tip.driver_id
    where attempt.status = 'transfer_pending'
      and attempt.transfer_id is null
      and attempt.transfer_retry_started_at > v_now - interval '22 hours'
      and attempt.transfer_retry_at <= v_now
      and attempt.transfer_attempt_count < 12
      and (attempt.transfer_claim_expires_at is null or attempt.transfer_claim_expires_at <= v_now)
      and tip.status = 'transfer_pending'
      and booking.status = 'completed'
      and booking.assigned_driver_id = tip.driver_id
      and booking.payment_method = 'card'
      and booking.payment_status = 'paid'
      and account.details_submitted
      and account.payouts_enabled
      and account.transfers_active
      and exists (
        select 1 from private.ride_tip_webhook_events as event
        where event.attempt_id = attempt.id
          and event.tip_id = tip.id
          and event.event_type = 'payment_intent.succeeded'
          and event.payment_intent_id = attempt.payment_intent_id
      )
    order by attempt.transfer_retry_at, attempt.id
    limit p_limit
    for update of attempt skip locked
  ), claimed as (
    update private.ride_tip_payment_attempts as attempt
    set transfer_claim_token = pg_catalog.gen_random_uuid(),
        transfer_claim_expires_at = v_now + interval '10 minutes',
        transfer_attempt_count = attempt.transfer_attempt_count + 1,
        updated_at = v_now
    from candidates
    where attempt.id = candidates.id
    returning attempt.id, candidates.booking_id, attempt.amount_cents,
      candidates.connected_account_id, attempt.transfer_claim_token
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'paymentAttemptId', claimed.id,
    'bookingId', claimed.booking_id,
    'amountCents', claimed.amount_cents,
    'connectedAccountId', claimed.connected_account_id,
    'claimToken', claimed.transfer_claim_token
  ) order by claimed.id), '[]'::jsonb)
  into v_claims
  from claimed;

  return pg_catalog.jsonb_build_object('settlementEnabled', true, 'claims', v_claims);
end;
$function$;
revoke all on function public.claim_pending_ride_tip_transfers(integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_pending_ride_tip_transfers(integer) to service_role;

create or replace function public.retry_ride_tip_transfer(
  p_attempt_id uuid, p_claim_token uuid, p_failure_code text
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_attempt private.ride_tip_payment_attempts%rowtype;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_retry_at timestamptz;
  v_terminal boolean;
begin
  if p_attempt_id is null or p_claim_token is null or p_failure_code is null
    or p_failure_code not in ('stripe_unavailable', 'transfer_invalid_response', 'storage_unavailable') then
    raise exception using errcode = '22023', message = 'Tip transfer retry details are invalid';
  end if;
  select attempt.* into v_attempt
  from private.ride_tip_payment_attempts as attempt
  where attempt.id = p_attempt_id
  for update;
  if not found or v_attempt.status <> 'transfer_pending'
    or v_attempt.transfer_claim_token is distinct from p_claim_token
    or v_attempt.transfer_id is not null then
    return pg_catalog.jsonb_build_object('recorded', false, 'status', 'stale_claim');
  end if;

  v_terminal := v_attempt.transfer_attempt_count >= 12
    or v_attempt.transfer_retry_started_at is null
    or v_attempt.transfer_retry_started_at <= v_now - interval '22 hours';
  if v_terminal then
    update private.ride_tip_payment_attempts
    set status = 'reconciliation_required', transfer_claim_token = null,
        transfer_claim_expires_at = null,
        transfer_last_error = case
          when v_attempt.transfer_attempt_count >= 12 then 'max_attempts'
          else 'retry_window_expired'
        end,
        updated_at = v_now
    where id = p_attempt_id;
    update private.ride_tips set status = 'reconciliation_required', updated_at = v_now
    where id = v_attempt.tip_id;
    return pg_catalog.jsonb_build_object('recorded', true, 'status', 'reconciliation_required');
  end if;

  v_retry_at := v_now + case
    when v_attempt.transfer_attempt_count <= 1 then interval '5 minutes'
    when v_attempt.transfer_attempt_count = 2 then interval '10 minutes'
    when v_attempt.transfer_attempt_count = 3 then interval '20 minutes'
    else interval '30 minutes'
  end;
  update private.ride_tip_payment_attempts
  set transfer_claim_token = null,
      transfer_claim_expires_at = null,
      transfer_retry_at = v_retry_at,
      transfer_last_error = p_failure_code,
      updated_at = v_now
  where id = p_attempt_id;
  return pg_catalog.jsonb_build_object('recorded', true, 'status', 'retry_scheduled', 'retryAt', v_retry_at);
end;
$function$;
revoke all on function public.retry_ride_tip_transfer(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.retry_ride_tip_transfer(uuid, uuid, text) to service_role;

-- Remove the pre-lease RPC so an older Worker cannot record an unclaimed
-- transfer. The caller must be upgraded to pass the claim token.
drop function if exists public.complete_ride_tip_transfer(uuid, text);

create or replace function public.complete_ride_tip_transfer(
  p_attempt_id uuid, p_claim_token uuid, p_transfer_id text
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_tip_id uuid;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_attempt_id is null or p_claim_token is null or p_transfer_id !~ '^tr_[A-Za-z0-9]+$' then
    raise exception using errcode = '22023', message = 'Tip transfer details are invalid';
  end if;
  update private.ride_tip_payment_attempts as attempt
  set transfer_id = p_transfer_id,
      status = 'transferred',
      transfer_claim_token = null,
      transfer_claim_expires_at = null,
      transfer_last_error = null,
      updated_at = v_now
  where attempt.id = p_attempt_id
    and attempt.status = 'transfer_pending'
    and attempt.transfer_id is null
    and attempt.transfer_claim_token = p_claim_token
  returning attempt.tip_id into v_tip_id;
  if not found then
    return pg_catalog.jsonb_build_object('recorded', false, 'status', 'stale_claim');
  end if;
  update private.ride_tips set status = 'transferred',
    transferred_at = coalesce(transferred_at, v_now), updated_at = v_now
  where id = v_tip_id;
  return pg_catalog.jsonb_build_object('recorded', true, 'status', 'transferred');
end;
$function$;
revoke all on function public.complete_ride_tip_transfer(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.complete_ride_tip_transfer(uuid, uuid, text) to service_role;

create or replace function public.admin_list_ride_tip_reconciliations(p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_items jsonb;
begin
  if v_user_id is null or not exists (
    select 1 from public.profiles as profile where profile.id = v_user_id and profile.pricing_admin
  ) then
    raise exception using errcode = '42501', message = 'Owner access required';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode = '22023', message = 'Tip reconciliation page size is invalid';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'bookingId', item.booking_id,
    'paymentAttemptId', item.id,
    'paymentIntentId', item.payment_intent_id,
    'transferId', item.transfer_id,
    'amountCents', item.amount_cents,
    'status', item.status,
    'lastError', item.transfer_last_error,
    'updatedAt', item.updated_at
  ) order by item.updated_at desc, item.id), '[]'::jsonb)
  into v_items
  from (
    select attempt.id, attempt.payment_intent_id, attempt.transfer_id, attempt.amount_cents,
      attempt.status, attempt.transfer_last_error, attempt.updated_at, tip.booking_id
    from private.ride_tip_payment_attempts as attempt
    join private.ride_tips as tip on tip.id = attempt.tip_id
    where attempt.status = 'reconciliation_required'
    order by attempt.updated_at desc, attempt.id
    limit p_limit
  ) as item;

  return pg_catalog.jsonb_build_object('items', v_items);
end;
$function$;
revoke all on function public.admin_list_ride_tip_reconciliations(integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_ride_tip_reconciliations(integer) to authenticated;

commit;
