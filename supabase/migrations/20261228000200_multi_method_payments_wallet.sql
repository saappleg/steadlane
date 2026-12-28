-- Multi-method payments, Steadlane Wallet, verified cash backup cards, direct
-- merchant payments and the driver cash-commission ledger.

begin;

-- 1. Tables -----------------------------------------------------------------

create table public.rider_wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  balance_cents bigint not null default 0 check (balance_cents between 0 and 100000000),
  held_cents bigint not null default 0 check (held_cents >= 0 and held_cents <= balance_cents),
  currency text not null default 'USD' check (currency = 'USD'),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.rider_wallets enable row level security;
revoke all on table public.rider_wallets from public, anon, authenticated, service_role;

create table public.wallet_topups (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount_cents integer not null check (amount_cents in (2500, 5000, 10000)),
  provider text not null check (provider in ('stripe', 'paypal', 'venmo', 'cash_app')),
  status text not null default 'pending' check (status in ('pending', 'pending_verification', 'paid', 'failed', 'cancelled')),
  provider_order_id text check (provider_order_id is null or provider_order_id ~ '^[A-Za-z0-9_-]{4,80}$'),
  provider_reference text check (provider_reference is null or provider_reference ~ '^[A-Za-z0-9._-]{4,160}$'),
  payment_link text check (payment_link is null or (pg_catalog.length(payment_link) <= 500 and payment_link ~ '^https://')),
  receipt_code text not null unique check (receipt_code ~ '^SLW-[A-Z0-9]{10}$'),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  completed_at timestamptz,
  check (status <> 'paid' or (completed_at is not null and provider_reference is not null))
);
alter table public.wallet_topups enable row level security;
revoke all on table public.wallet_topups from public, anon, authenticated, service_role;
create index wallet_topups_user_created_idx on public.wallet_topups (user_id, created_at desc);

create table public.wallet_transactions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  topup_id uuid references public.wallet_topups (id) on delete set null,
  kind text not null check (kind in ('topup', 'ride_charge', 'cancellation_fee', 'refund', 'adjustment')),
  amount_cents integer not null check (amount_cents <> 0 and amount_cents between -100000000 and 100000000),
  balance_after_cents bigint not null check (balance_after_cents between 0 and 100000000),
  provider text check (provider is null or provider in ('stripe', 'paypal', 'venmo', 'cash_app', 'wallet')),
  provider_reference text check (provider_reference is null or pg_catalog.length(provider_reference) <= 160),
  note text check (note is null or pg_catalog.length(note) <= 200),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.wallet_transactions enable row level security;
revoke all on table public.wallet_transactions from public, anon, authenticated, service_role;
create index wallet_transactions_user_created_idx on public.wallet_transactions (user_id, created_at desc);

create table public.rider_payment_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  stripe_customer_id text not null unique check (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.rider_payment_profiles enable row level security;
revoke all on table public.rider_payment_profiles from public, anon, authenticated, service_role;

create table public.rider_payment_methods (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null default 'stripe' check (provider = 'stripe'),
  stripe_customer_id text not null check (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_payment_method_id text not null unique check (stripe_payment_method_id ~ '^pm_[A-Za-z0-9]+$'),
  brand text not null check (brand ~ '^[a-z0-9_]{2,32}$'),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  exp_month smallint not null check (exp_month between 1 and 12),
  exp_year smallint not null check (exp_year between 2024 and 2100),
  funding text not null default 'unknown' check (funding in ('credit', 'debit', 'prepaid', 'unknown')),
  is_default boolean not null default false,
  verified_at timestamptz not null default pg_catalog.clock_timestamp(),
  removed_at timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.rider_payment_methods enable row level security;
revoke all on table public.rider_payment_methods from public, anon, authenticated, service_role;
create index rider_payment_methods_user_active_idx on public.rider_payment_methods (user_id, removed_at);
create unique index rider_payment_methods_one_default_idx on public.rider_payment_methods (user_id)
  where is_default and removed_at is null;

alter table public.bookings
  add column backup_payment_method_id uuid references public.rider_payment_methods (id) on delete set null;
grant select (backup_payment_method_id) on table public.bookings to authenticated;

alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings add constraint bookings_payment_method_check
  check (payment_method is null or payment_method in ('card', 'cash', 'wallet', 'paypal', 'venmo', 'cash_app'));

create table public.direct_payments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  purpose text not null check (purpose in ('ride', 'wallet_topup')),
  booking_id uuid references public.bookings (id) on delete cascade,
  topup_id uuid references public.wallet_topups (id) on delete cascade,
  provider text not null check (provider in ('paypal', 'venmo', 'cash_app')),
  status text not null default 'pending' check (status in ('pending', 'pending_verification', 'authorized', 'captured', 'voided', 'failed')),
  amount_cents integer not null check (amount_cents between 1 and 500000),
  currency text not null default 'USD' check (currency = 'USD'),
  receipt_code text not null unique check (receipt_code ~ '^SL-[A-Z0-9]{10}$'),
  provider_order_id text check (provider_order_id is null or provider_order_id ~ '^[A-Za-z0-9_-]{4,80}$'),
  provider_authorization_id text check (provider_authorization_id is null or provider_authorization_id ~ '^[A-Za-z0-9_-]{4,80}$'),
  provider_capture_id text check (provider_capture_id is null or provider_capture_id ~ '^[A-Za-z0-9_.-]{4,100}$'),
  provider_reference text check (provider_reference is null or provider_reference ~ '^[A-Za-z0-9._-]{4,160}$'),
  payment_link text check (payment_link is null or (pg_catalog.length(payment_link) <= 500 and payment_link ~ '^https://')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  authorized_at timestamptz,
  captured_at timestamptz,
  verified_by uuid references public.profiles (id) on delete set null,
  check ((purpose = 'ride') = (booking_id is not null)),
  check ((purpose = 'wallet_topup') = (topup_id is not null))
);
alter table public.direct_payments enable row level security;
revoke all on table public.direct_payments from public, anon, authenticated, service_role;
create unique index direct_payments_one_ride_idx on public.direct_payments (booking_id)
  where booking_id is not null and status not in ('voided', 'failed');
create unique index direct_payments_one_topup_idx on public.direct_payments (topup_id)
  where topup_id is not null and status not in ('voided', 'failed');
create index direct_payments_order_idx on public.direct_payments (provider, provider_order_id);

create table public.direct_payment_events (
  event_id text primary key check (pg_catalog.length(event_id) between 4 and 160),
  provider text not null check (provider in ('paypal', 'venmo', 'cash_app')),
  event_type text not null check (pg_catalog.length(event_type) between 2 and 80),
  provider_reference text check (provider_reference is null or pg_catalog.length(provider_reference) <= 160),
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.direct_payment_events enable row level security;
revoke all on table public.direct_payment_events from public, anon, authenticated, service_role;

create table public.driver_ledger (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  driver_id uuid not null references public.profiles (id) on delete restrict,
  booking_id uuid references public.bookings (id) on delete set null,
  entry_type text not null check (entry_type in ('cash_commission', 'payout', 'adjustment')),
  amount_cents integer not null check (amount_cents <> 0 and amount_cents between -100000000 and 100000000),
  fare_cents integer check (fare_cents is null or fare_cents >= 0),
  commission_rate_bps integer check (commission_rate_bps is null or commission_rate_bps between 0 and 5000),
  description text check (description is null or pg_catalog.length(description) <= 240),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.driver_ledger enable row level security;
revoke all on table public.driver_ledger from public, anon, authenticated, service_role;
create unique index driver_ledger_one_cash_commission_idx on public.driver_ledger (booking_id)
  where entry_type = 'cash_commission' and booking_id is not null;
create index driver_ledger_driver_created_idx on public.driver_ledger (driver_id, created_at desc);

create table private.payment_settings (
  singleton boolean primary key default true check (singleton),
  cash_commission_rate_bps integer not null default 1500 check (cash_commission_rate_bps between 0 and 5000),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
insert into private.payment_settings (singleton) values (true) on conflict (singleton) do nothing;

create table private.wallet_holds (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount_cents integer not null check (amount_cents between 1 and 500000),
  captured_cents integer not null default 0 check (captured_cents >= 0 and captured_cents <= amount_cents),
  status text not null default 'held' check (status in ('held', 'captured', 'released')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

create table private.cancellation_charges (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  payment_method text not null check (payment_method in ('cash', 'paypal', 'venmo')),
  amount_cents integer not null check (amount_cents between 1 and 250000),
  status text not null default 'pending' check (status in ('pending', 'processing', 'charged', 'failed', 'review')),
  provider text not null,
  provider_reference text check (provider_reference is null or pg_catalog.length(provider_reference) <= 100),
  backup_payment_method_id uuid references public.rider_payment_methods (id) on delete set null,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default pg_catalog.clock_timestamp(),
  last_error text check (last_error is null or pg_catalog.length(last_error) <= 200),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  completed_at timestamptz
);

create table private.direct_capture_queue (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  payment_id uuid not null references public.direct_payments (id) on delete cascade,
  kind text not null check (kind in ('capture', 'void')),
  amount_cents integer check (amount_cents is null or amount_cents between 1 and 500000),
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed', 'review')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default pg_catalog.clock_timestamp(),
  last_error text check (last_error is null or pg_catalog.length(last_error) <= 200),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  completed_at timestamptz,
  check ((kind = 'capture') = (amount_cents is not null))
);

-- 2. Helpers ----------------------------------------------------------------

create or replace function private.payment_customer_uid()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  return v_uid;
end
$$;
revoke all on function private.payment_customer_uid() from public, anon, authenticated, service_role;

create or replace function private.payment_safe_method(p_method public.rider_payment_methods)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', p_method.id,
    'provider', p_method.provider,
    'brand', p_method.brand,
    'last4', p_method.last4,
    'expMonth', p_method.exp_month,
    'expYear', p_method.exp_year,
    'funding', p_method.funding,
    'isDefault', p_method.is_default,
    'verifiedAt', p_method.verified_at
  );
$$;
revoke all on function private.payment_safe_method(public.rider_payment_methods) from public, anon, authenticated, service_role;

-- 3. Wallet RPCs ------------------------------------------------------------

create or replace function public.get_my_wallet()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_wallet public.rider_wallets%rowtype;
begin
  insert into public.rider_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into v_wallet from public.rider_wallets where user_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'wallet', pg_catalog.jsonb_build_object(
      'balanceCents', v_wallet.balance_cents,
      'heldCents', v_wallet.held_cents,
      'availableCents', v_wallet.balance_cents - v_wallet.held_cents,
      'currency', v_wallet.currency
    ),
    'transactions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'amountCents', t.amount_cents,
        'balanceAfterCents', t.balance_after_cents, 'bookingId', t.booking_id,
        'provider', t.provider, 'note', t.note, 'createdAt', t.created_at
      ) order by t.created_at desc)
      from (
        select * from public.wallet_transactions
        where user_id = v_uid order by created_at desc limit 50
      ) as t
    ), '[]'::jsonb),
    'topups', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', u.id, 'amountCents', u.amount_cents, 'provider', u.provider,
        'status', u.status, 'receiptCode', u.receipt_code,
        'paymentLink', case when u.status in ('pending', 'pending_verification') then u.payment_link else null end,
        'createdAt', u.created_at, 'completedAt', u.completed_at
      ) order by u.created_at desc)
      from (
        select * from public.wallet_topups
        where user_id = v_uid order by created_at desc limit 20
      ) as u
    ), '[]'::jsonb)
  );
end
$$;
revoke all on function public.get_my_wallet() from public, anon, authenticated, service_role;
grant execute on function public.get_my_wallet() to authenticated;

create or replace function public.prepare_wallet_topup(p_amount_cents integer, p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_topup public.wallet_topups%rowtype;
  v_code text;
begin
  if p_amount_cents is null or p_amount_cents not in (2500, 5000, 10000) then
    raise exception using errcode = '22023', message = 'Choose a $25, $50, or $100 wallet top-up';
  end if;
  if p_provider is null or p_provider not in ('stripe', 'paypal', 'venmo', 'cash_app') then
    raise exception using errcode = '22023', message = 'Choose a supported wallet top-up method';
  end if;
  v_code := 'SLW-' || upper(substr(md5(pg_catalog.gen_random_uuid()::text), 1, 10));
  insert into public.wallet_topups (user_id, amount_cents, provider, receipt_code)
  values (v_uid, p_amount_cents, p_provider, v_code)
  returning * into v_topup;
  return pg_catalog.jsonb_build_object(
    'topupId', v_topup.id, 'amountCents', v_topup.amount_cents,
    'provider', v_topup.provider, 'status', v_topup.status,
    'receiptCode', v_topup.receipt_code, 'createdAt', v_topup.created_at
  );
end
$$;
revoke all on function public.prepare_wallet_topup(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.prepare_wallet_topup(integer, text) to authenticated;

create or replace function public.record_wallet_topup_provider(
  p_topup_id uuid,
  p_provider text,
  p_provider_order_id text default null,
  p_payment_link text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topup public.wallet_topups%rowtype;
begin
  if p_topup_id is null or p_provider is null then
    raise exception using errcode = '22023', message = 'Wallet top-up details are invalid';
  end if;
  if p_provider_order_id is not null and p_provider_order_id !~ '^[A-Za-z0-9_-]{4,80}$' then
    raise exception using errcode = '22023', message = 'Provider order ID is invalid';
  end if;
  if p_payment_link is not null and (pg_catalog.length(p_payment_link) > 500 or p_payment_link !~ '^https://') then
    raise exception using errcode = '22023', message = 'Payment link is invalid';
  end if;
  select * into v_topup from public.wallet_topups where id = p_topup_id for update;
  if not found or v_topup.provider <> p_provider or v_topup.status <> 'pending' then
    return pg_catalog.jsonb_build_object('recorded', false);
  end if;
  update public.wallet_topups
  set provider_order_id = coalesce(p_provider_order_id, provider_order_id),
      payment_link = coalesce(p_payment_link, payment_link),
      updated_at = pg_catalog.clock_timestamp()
  where id = p_topup_id;
  return pg_catalog.jsonb_build_object('recorded', true, 'topupId', v_topup.id,
    'providerOrderId', coalesce(p_provider_order_id, v_topup.provider_order_id));
end
$$;
revoke all on function public.record_wallet_topup_provider(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_wallet_topup_provider(uuid, text, text, text) to service_role;

create or replace function public.complete_wallet_topup(
  p_topup_id uuid,
  p_provider text,
  p_provider_reference text,
  p_amount_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topup public.wallet_topups%rowtype;
  v_wallet public.rider_wallets%rowtype;
begin
  if p_topup_id is null or p_provider is null or p_provider_reference is null
    or p_provider_reference !~ '^[A-Za-z0-9._-]{4,160}$'
    or p_amount_cents is null or p_amount_cents not in (2500, 5000, 10000)
  then
    raise exception using errcode = '22023', message = 'Wallet top-up confirmation is invalid';
  end if;
  select * into v_topup from public.wallet_topups where id = p_topup_id for update;
  if not found then
    return pg_catalog.jsonb_build_object('recorded', false, 'reason', 'not_found');
  end if;
  if v_topup.provider <> p_provider or v_topup.amount_cents <> p_amount_cents then
    raise exception using errcode = '22023', message = 'Wallet top-up does not match';
  end if;
  if v_topup.status = 'paid' then
    select * into v_wallet from public.rider_wallets where user_id = v_topup.user_id;
    return pg_catalog.jsonb_build_object('recorded', true, 'duplicate', true,
      'topupId', v_topup.id, 'balanceCents', v_wallet.balance_cents,
      'availableCents', v_wallet.balance_cents - v_wallet.held_cents);
  end if;
  if v_topup.status not in ('pending', 'pending_verification') then
    return pg_catalog.jsonb_build_object('recorded', false, 'reason', 'not_payable');
  end if;
  update public.wallet_topups
  set status = 'paid', provider_reference = p_provider_reference,
      completed_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
  where id = p_topup_id;
  insert into public.rider_wallets (user_id, balance_cents)
  values (v_topup.user_id, p_amount_cents)
  on conflict (user_id) do update
    set balance_cents = public.rider_wallets.balance_cents + excluded.balance_cents,
        updated_at = pg_catalog.clock_timestamp()
  returning * into v_wallet;
  insert into public.wallet_transactions
    (user_id, topup_id, kind, amount_cents, balance_after_cents, provider, provider_reference, note)
  values
    (v_topup.user_id, v_topup.id, 'topup', p_amount_cents, v_wallet.balance_cents,
     p_provider, p_provider_reference, 'Wallet top-up ' || v_topup.receipt_code);
  return pg_catalog.jsonb_build_object('recorded', true, 'duplicate', false,
    'topupId', v_topup.id, 'balanceCents', v_wallet.balance_cents,
    'availableCents', v_wallet.balance_cents - v_wallet.held_cents);
end
$$;
revoke all on function public.complete_wallet_topup(uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.complete_wallet_topup(uuid, text, text, integer) to service_role;

create or replace function public.fail_wallet_topup(p_topup_id uuid, p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.wallet_topups
  set status = 'failed', updated_at = pg_catalog.clock_timestamp()
  where id = p_topup_id and provider = p_provider and status in ('pending', 'pending_verification');
  return pg_catalog.jsonb_build_object('recorded', found);
end
$$;
revoke all on function public.fail_wallet_topup(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.fail_wallet_topup(uuid, text) to service_role;

create or replace function public.submit_wallet_topup_reference(p_topup_id uuid, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_topup public.wallet_topups%rowtype;
begin
  if p_reference is null or p_reference !~ '^[A-Za-z0-9._-]{4,80}$' then
    raise exception using errcode = '22023', message = 'Enter a valid Cash App payment reference';
  end if;
  select * into v_topup from public.wallet_topups
  where id = p_topup_id and user_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Wallet top-up not found';
  end if;
  if v_topup.provider <> 'cash_app' or v_topup.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Wallet top-up is not waiting for a Cash App reference';
  end if;
  update public.wallet_topups
  set status = 'pending_verification', provider_reference = p_reference,
      updated_at = pg_catalog.clock_timestamp()
  where id = p_topup_id;
  return pg_catalog.jsonb_build_object('topupId', v_topup.id, 'status', 'pending_verification',
    'amountCents', v_topup.amount_cents, 'provider', 'cash_app',
    'reference', p_reference, 'receiptCode', v_topup.receipt_code);
end
$$;
revoke all on function public.submit_wallet_topup_reference(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_wallet_topup_reference(uuid, text) to authenticated;

create or replace function public.get_wallet_topup_context(p_topup_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_topup public.wallet_topups%rowtype;
  v_direct public.direct_payments%rowtype;
begin
  select * into v_topup from public.wallet_topups where id = p_topup_id;
  if not found then return pg_catalog.jsonb_build_object('found', false); end if;
  select * into v_direct from public.direct_payments
  where topup_id = p_topup_id and status not in ('voided', 'failed')
  order by created_at desc limit 1;
  return pg_catalog.jsonb_build_object(
    'found', true, 'topupId', v_topup.id, 'userId', v_topup.user_id,
    'amountCents', v_topup.amount_cents, 'provider', v_topup.provider,
    'status', v_topup.status, 'providerOrderId', v_topup.provider_order_id,
    'providerReference', v_topup.provider_reference, 'paymentLink', v_topup.payment_link,
    'receiptCode', v_topup.receipt_code,
    'paymentId', case when v_direct.id is null then null else v_direct.id end,
    'directStatus', case when v_direct.id is null then null else v_direct.status end
  );
end
$$;
revoke all on function public.get_wallet_topup_context(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_wallet_topup_context(uuid) to service_role;

-- 4. Verified backup payment methods ---------------------------------------

create or replace function public.get_rider_stripe_customer()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_customer text;
begin
  select stripe_customer_id into v_customer from public.rider_payment_profiles where user_id = v_uid;
  return pg_catalog.jsonb_build_object('customerId', v_customer);
end
$$;
revoke all on function public.get_rider_stripe_customer() from public, anon, authenticated, service_role;
grant execute on function public.get_rider_stripe_customer() to authenticated;

create or replace function public.record_rider_stripe_customer(p_user_id uuid, p_customer_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing text;
begin
  if p_user_id is null or p_customer_id is null or p_customer_id !~ '^cus_[A-Za-z0-9]+$'
    or not exists (select 1 from public.profiles where id = p_user_id and role in ('passenger', 'driver'))
  then
    raise exception using errcode = '22023', message = 'Stripe customer details are invalid';
  end if;
  select stripe_customer_id into v_existing from public.rider_payment_profiles where user_id = p_user_id for update;
  if found then
    if v_existing <> p_customer_id then
      raise exception using errcode = 'P0001', message = 'Stripe customer already exists for this account';
    end if;
    return pg_catalog.jsonb_build_object('recorded', true, 'customerId', v_existing);
  end if;
  insert into public.rider_payment_profiles (user_id, stripe_customer_id) values (p_user_id, p_customer_id);
  return pg_catalog.jsonb_build_object('recorded', true, 'customerId', p_customer_id);
end
$$;
revoke all on function public.record_rider_stripe_customer(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.record_rider_stripe_customer(uuid, text) to service_role;

create or replace function public.save_rider_payment_method(
  p_user_id uuid,
  p_customer_id text,
  p_payment_method_id text,
  p_brand text,
  p_last4 text,
  p_exp_month integer,
  p_exp_year integer,
  p_funding text,
  p_make_default boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method public.rider_payment_methods%rowtype;
  v_existing_user uuid;
  v_funding text := coalesce(p_funding, 'unknown');
  v_has_default boolean;
  v_other_default boolean;
begin
  if p_user_id is null or p_customer_id is null or p_customer_id !~ '^cus_[A-Za-z0-9]+$'
    or p_payment_method_id is null or p_payment_method_id !~ '^pm_[A-Za-z0-9]+$'
    or p_brand is null or p_brand !~ '^[a-z0-9_]{2,32}$'
    or p_last4 is null or p_last4 !~ '^[0-9]{4}$'
    or p_exp_month is null or p_exp_month not between 1 and 12
    or p_exp_year is null or p_exp_year not between 2024 and 2100
    or v_funding not in ('credit', 'debit', 'prepaid', 'unknown')
    or not exists (select 1 from public.profiles where id = p_user_id and role in ('passenger', 'driver'))
  then
    raise exception using errcode = '22023', message = 'Payment method details are invalid';
  end if;
  if not exists (
    select 1 from public.rider_payment_profiles
    where user_id = p_user_id and stripe_customer_id = p_customer_id
  ) then
    raise exception using errcode = 'P0001', message = 'Stripe customer does not match this account';
  end if;
  select user_id into v_existing_user from public.rider_payment_methods
  where stripe_payment_method_id = p_payment_method_id;
  if found and v_existing_user <> p_user_id then
    raise exception using errcode = '42501', message = 'Payment method belongs to another account';
  end if;

  select exists(
    select 1 from public.rider_payment_methods
    where user_id = p_user_id and is_default and removed_at is null
      and stripe_payment_method_id <> p_payment_method_id
  ) into v_has_default;
  select coalesce(p_make_default, false) or not v_has_default into v_other_default;

  if v_other_default then
    update public.rider_payment_methods
    set is_default = false
    where user_id = p_user_id and is_default and removed_at is null
      and stripe_payment_method_id <> p_payment_method_id;
  end if;

  insert into public.rider_payment_methods
    (user_id, stripe_customer_id, stripe_payment_method_id, brand, last4, exp_month, exp_year, funding, is_default)
  values
    (p_user_id, p_customer_id, p_payment_method_id, p_brand, p_last4, p_exp_month, p_exp_year, v_funding, v_other_default)
  on conflict (stripe_payment_method_id) do update
    set stripe_customer_id = excluded.stripe_customer_id,
        brand = excluded.brand,
        last4 = excluded.last4,
        exp_month = excluded.exp_month,
        exp_year = excluded.exp_year,
        funding = excluded.funding,
        is_default = excluded.is_default,
        removed_at = null,
        verified_at = pg_catalog.clock_timestamp()
  returning * into v_method;
  return private.payment_safe_method(v_method);
end
$$;
revoke all on function public.save_rider_payment_method(uuid, text, text, text, text, integer, integer, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.save_rider_payment_method(uuid, text, text, text, text, integer, integer, text, boolean) to service_role;

create or replace function public.list_rider_payment_methods()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
begin
  return coalesce((
    select pg_catalog.jsonb_agg(private.payment_safe_method(method) order by method.is_default desc, method.created_at desc)
    from public.rider_payment_methods as method
    where method.user_id = v_uid and method.removed_at is null
  ), '[]'::jsonb);
end
$$;
revoke all on function public.list_rider_payment_methods() from public, anon, authenticated, service_role;
grant execute on function public.list_rider_payment_methods() to authenticated;

create or replace function public.remove_rider_payment_method(p_method_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_method public.rider_payment_methods%rowtype;
  v_next uuid;
begin
  update public.rider_payment_methods
  set removed_at = pg_catalog.clock_timestamp(), is_default = false
  where id = p_method_id and user_id = v_uid and removed_at is null
  returning * into v_method;
  if not found then
    raise exception using errcode = '42501', message = 'Payment method not found';
  end if;
  if v_method.is_default then
    select id into v_next from public.rider_payment_methods
    where user_id = v_uid and removed_at is null
    order by created_at desc limit 1;
    if v_next is not null then
      update public.rider_payment_methods set is_default = true where id = v_next;
    end if;
  end if;
  return pg_catalog.jsonb_build_object('removed', true, 'id', v_method.id);
end
$$;
revoke all on function public.remove_rider_payment_method(uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_rider_payment_method(uuid) to authenticated;

create or replace function public.get_rider_payment_method_context(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_method public.rider_payment_methods%rowtype;
  v_customer text;
begin
  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then return pg_catalog.jsonb_build_object('found', false); end if;
  select * into v_method from public.rider_payment_methods
  where id = v_booking.backup_payment_method_id and removed_at is null;
  select stripe_customer_id into v_customer from public.rider_payment_profiles
  where user_id = v_booking.passenger_id;
  return pg_catalog.jsonb_build_object(
    'found', true, 'bookingId', v_booking.id, 'userId', v_booking.passenger_id,
    'paymentMethod', v_booking.payment_method, 'paymentStatus', v_booking.payment_status,
    'amountCents', v_booking.fare_total_cents,
    'backupMethodId', v_booking.backup_payment_method_id,
    'stripeCustomerId', v_customer,
    'stripePaymentMethodId', v_method.stripe_payment_method_id,
    'brand', v_method.brand, 'last4', v_method.last4
  );
end
$$;
revoke all on function public.get_rider_payment_method_context(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_rider_payment_method_context(uuid) to service_role;

-- 5. Booking payment method selection, gates and cancellation ----------------

create or replace function private.enforce_card_only_and_weekly_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_method is not null
    and new.payment_method not in ('card', 'cash', 'wallet', 'paypal', 'venmo', 'cash_app')
  then
    raise exception using errcode = 'P0001', message = 'Choose a supported payment method';
  end if;
  if new.recurring_series_id is not null then
    perform private.require_live_ride_feature('weekly_bookings');
    perform private.require_live_ride_feature('payments');
  end if;
  return new;
end
$$;
revoke all on function private.enforce_card_only_and_weekly_gate() from public, anon, authenticated, service_role;

create or replace function public.set_booking_payment_method(
  p_booking_ids uuid[],
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_result jsonb;
  v_count integer := 0;
  v_method public.rider_payment_methods%rowtype;
  v_wallet public.rider_wallets%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_available bigint;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_booking_ids is null
    or pg_catalog.cardinality(p_booking_ids) not between 1 and 100
    or p_payment_method is null
    or p_payment_method not in ('card', 'cash', 'wallet', 'paypal', 'venmo', 'cash_app')
  then
    raise exception using errcode = '22023', message = 'Payment method details are invalid';
  end if;
  if (select pg_catalog.count(distinct booking_id) from pg_catalog.unnest(p_booking_ids) as input(booking_id))
    <> pg_catalog.cardinality(p_booking_ids)
  then
    raise exception using errcode = '22023', message = 'Ride request list contains duplicates';
  end if;

  for v_booking in
    select booking.* from public.bookings as booking
    where booking.id = any(p_booking_ids) and booking.passenger_id = v_uid
    order by booking.id for update
  loop
    v_count := v_count + 1;
    if v_booking.status <> 'pending' then
      raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
    end if;
    if v_booking.recurring_series_id is not null then
      if p_payment_method <> 'card' then
        raise exception using errcode = 'P0001', message = 'Weekly rides require in-app card authorization';
      end if;
      perform private.require_live_ride_feature('weekly_bookings');
      perform private.require_live_ride_feature('payments');
    end if;
    if v_booking.payment_method is not null
      and v_booking.payment_method <> p_payment_method
      and v_booking.payment_status not in ('authorization_failed', 'authorization_expired')
    then
      raise exception using errcode = 'P0001', message = 'Payment method already selected';
    end if;
    if v_booking.payment_method = p_payment_method
      and v_booking.payment_status not in ('authorization_failed', 'authorization_expired')
    then
      continue;
    end if;

    if v_booking.payment_method = 'wallet' then
      select * into v_hold from private.wallet_holds
      where booking_id = v_booking.id and status = 'held' for update;
      if found then
        update public.rider_wallets
        set held_cents = held_cents - v_hold.amount_cents, updated_at = pg_catalog.clock_timestamp()
        where user_id = v_uid and held_cents >= v_hold.amount_cents;
        update private.wallet_holds
        set status = 'released', updated_at = pg_catalog.clock_timestamp()
        where booking_id = v_booking.id;
      end if;
    end if;

    if p_payment_method = 'card' then
      perform private.require_live_ride_feature('payments');
      update public.bookings
      set payment_method = 'card', payment_status = 'authorization_pending',
          payment_authorized_at = null, payment_received_at = null,
          payment_received_by = null, backup_payment_method_id = null
      where id = v_booking.id;
    elsif p_payment_method = 'wallet' then
      if v_booking.fare_total_cents not between 1 and 500000 then
        raise exception using errcode = 'P0001', message = 'Stored fare is not payable';
      end if;
      insert into public.rider_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
      select * into v_wallet from public.rider_wallets where user_id = v_uid for update;
      v_available := v_wallet.balance_cents - v_wallet.held_cents;
      if v_available < v_booking.fare_total_cents then
        raise exception using errcode = 'P0001', message = 'Wallet balance is too low for this ride';
      end if;
      update public.rider_wallets
      set held_cents = held_cents + v_booking.fare_total_cents, updated_at = pg_catalog.clock_timestamp()
      where user_id = v_uid;
      insert into private.wallet_holds (booking_id, user_id, amount_cents, captured_cents, status)
      values (v_booking.id, v_uid, v_booking.fare_total_cents, 0, 'held')
      on conflict (booking_id) do update
        set amount_cents = excluded.amount_cents, captured_cents = 0,
            status = 'held', updated_at = pg_catalog.clock_timestamp();
      update public.bookings
      set payment_method = 'wallet', payment_status = 'authorized',
          payment_authorized_at = pg_catalog.clock_timestamp(),
          payment_received_at = null, payment_received_by = null,
          backup_payment_method_id = null
      where id = v_booking.id;
    elsif p_payment_method = 'cash' then
      select method.* into v_method from public.rider_payment_methods as method
      where method.user_id = v_uid and method.removed_at is null
        and (method.exp_year > extract(year from current_date)::integer
          or (method.exp_year = extract(year from current_date)::integer
            and method.exp_month >= extract(month from current_date)::integer))
      order by method.is_default desc, method.created_at desc limit 1;
      if not found then
        raise exception using errcode = 'P0001', message = 'A verified backup payment method is required for cash rides';
      end if;
      update public.bookings
      set payment_method = 'cash', payment_status = 'due_on_arrival',
          payment_authorized_at = null, payment_received_at = null,
          payment_received_by = null, backup_payment_method_id = v_method.id
      where id = v_booking.id;
    else
      update public.bookings
      set payment_method = p_payment_method, payment_status = 'authorization_pending',
          payment_authorized_at = null, payment_received_at = null,
          payment_received_by = null, backup_payment_method_id = null
      where id = v_booking.id;
    end if;
  end loop;

  if v_count <> pg_catalog.cardinality(p_booking_ids) then
    raise exception using errcode = '42501', message = 'One or more ride requests were not found';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(booking) order by booking.pickup_at), '[]'::jsonb)
  into v_result
  from public.bookings as booking
  where booking.id = any(p_booking_ids) and booking.passenger_id = v_uid;
  return pg_catalog.jsonb_build_object('bookings', v_result);
end
$$;
revoke all on function public.set_booking_payment_method(uuid[], text) from public, anon, authenticated, service_role;
grant execute on function public.set_booking_payment_method(uuid[], text) to authenticated;

create or replace function public.cancel_booking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_direct public.direct_payments%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  select booking.* into v_booking from public.bookings as booking
  where booking.id = p_booking_id and booking.passenger_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if v_booking.status = 'cancelled' then
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
  end if;
  if v_booking.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
  end if;

  if v_booking.payment_method = 'wallet' then
    select * into v_hold from private.wallet_holds
    where booking_id = v_booking.id and status = 'held' for update;
    if found then
      update public.rider_wallets
      set held_cents = held_cents - v_hold.amount_cents, updated_at = pg_catalog.clock_timestamp()
      where user_id = v_booking.passenger_id and held_cents >= v_hold.amount_cents;
      update private.wallet_holds
      set status = 'released', updated_at = pg_catalog.clock_timestamp()
      where booking_id = v_booking.id;
    end if;
  elsif v_booking.payment_method in ('paypal', 'venmo', 'cash_app') then
    select * into v_direct from public.direct_payments
    where booking_id = v_booking.id and status in ('pending', 'pending_verification', 'authorized')
    order by created_at desc limit 1 for update;
    if found then
      if v_direct.status = 'authorized' and v_direct.provider in ('paypal', 'venmo') then
        insert into private.direct_capture_queue (booking_id, payment_id, kind)
        values (v_booking.id, v_direct.id, 'void') on conflict (booking_id) do nothing;
      else
        update public.direct_payments
        set status = 'voided', updated_at = pg_catalog.clock_timestamp()
        where id = v_direct.id;
      end if;
    end if;
  end if;

  update public.bookings
  set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
      payment_status = case when payment_method = 'card' then payment_status else 'cancelled' end,
      payment_authorized_at = case when payment_method = 'card' then payment_authorized_at else null end
  where id = p_booking_id
  returning * into v_booking;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;
revoke all on function public.cancel_booking(uuid) from public, anon, authenticated, service_role;
grant execute on function public.cancel_booking(uuid) to authenticated;

-- 6. Direct payments --------------------------------------------------------

create or replace function public.prepare_direct_payment(p_booking_id uuid, p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_booking public.bookings%rowtype;
  v_direct public.direct_payments%rowtype;
  v_code text;
begin
  if p_provider is null or p_provider not in ('paypal', 'venmo', 'cash_app') then
    raise exception using errcode = '22023', message = 'Choose a supported direct payment method';
  end if;
  select * into v_booking from public.bookings
  where id = p_booking_id and passenger_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if v_booking.payment_method <> p_provider then
    raise exception using errcode = 'P0001', message = 'Payment method does not match this ride';
  end if;
  if v_booking.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
  end if;
  if v_booking.payment_status = 'authorized' then
    raise exception using errcode = 'P0001', message = 'Payment is already complete';
  end if;
  if v_booking.payment_status <> 'authorization_pending' then
    raise exception using errcode = 'P0001', message = 'Ride payment is not ready for direct payment';
  end if;
  if v_booking.fare_total_cents not between 1 and 500000 then
    raise exception using errcode = 'P0001', message = 'Stored fare is not payable';
  end if;
  select * into v_direct from public.direct_payments
  where booking_id = p_booking_id and provider = p_provider
    and status in ('pending', 'pending_verification', 'authorized')
  order by created_at desc limit 1;
  if found then
    return pg_catalog.jsonb_build_object(
      'paymentId', v_direct.id, 'receiptCode', v_direct.receipt_code,
      'amountCents', v_direct.amount_cents, 'provider', v_direct.provider,
      'status', v_direct.status, 'providerOrderId', v_direct.provider_order_id,
      'paymentLink', v_direct.payment_link
    );
  end if;
  v_code := 'SL-' || upper(substr(md5(pg_catalog.gen_random_uuid()::text), 1, 10));
  insert into public.direct_payments (user_id, purpose, booking_id, provider, amount_cents, receipt_code)
  values (v_uid, 'ride', p_booking_id, p_provider, v_booking.fare_total_cents, v_code)
  returning * into v_direct;
  return pg_catalog.jsonb_build_object(
    'paymentId', v_direct.id, 'receiptCode', v_direct.receipt_code,
    'amountCents', v_direct.amount_cents, 'provider', v_direct.provider,
    'status', v_direct.status, 'providerOrderId', v_direct.provider_order_id,
    'paymentLink', v_direct.payment_link
  );
end
$$;
revoke all on function public.prepare_direct_payment(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.prepare_direct_payment(uuid, text) to authenticated;

create or replace function public.record_direct_payment_order(p_payment_id uuid, p_provider_order_id text, p_payment_link text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_payment_id is null or p_provider_order_id is null or p_provider_order_id !~ '^[A-Za-z0-9_-]{4,80}$'
    or (p_payment_link is not null and (pg_catalog.length(p_payment_link) > 500 or p_payment_link !~ '^https://'))
  then
    raise exception using errcode = '22023', message = 'Direct payment order is invalid';
  end if;
  update public.direct_payments
  set provider_order_id = p_provider_order_id,
      payment_link = coalesce(p_payment_link, payment_link),
      updated_at = pg_catalog.clock_timestamp()
  where id = p_payment_id and purpose = 'ride' and status = 'pending'
    and provider in ('paypal', 'venmo');
  return pg_catalog.jsonb_build_object('recorded', found, 'paymentId', p_payment_id);
end
$$;
revoke all on function public.record_direct_payment_order(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_direct_payment_order(uuid, text, text) to service_role;

create or replace function public.confirm_direct_payment(
  p_payment_id uuid,
  p_provider_authorization_id text,
  p_amount_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_direct public.direct_payments%rowtype;
  v_booking public.bookings%rowtype;
begin
  if p_payment_id is null or p_provider_authorization_id is null
    or p_provider_authorization_id !~ '^[A-Za-z0-9_-]{4,80}$'
    or p_amount_cents is null or p_amount_cents not between 1 and 500000
  then
    raise exception using errcode = '22023', message = 'Direct payment confirmation is invalid';
  end if;
  select * into v_direct from public.direct_payments where id = p_payment_id for update;
  if not found or v_direct.purpose <> 'ride' or v_direct.provider not in ('paypal', 'venmo') then
    return pg_catalog.jsonb_build_object('recorded', false, 'reason', 'not_found');
  end if;
  if v_direct.status = 'authorized' then
    return pg_catalog.jsonb_build_object('recorded', true, 'duplicate', true,
      'paymentId', v_direct.id, 'bookingId', v_direct.booking_id,
      'userId', v_direct.user_id, 'provider', v_direct.provider, 'receiptCode', v_direct.receipt_code);
  end if;
  if v_direct.status <> 'pending' or v_direct.amount_cents <> p_amount_cents then
    return pg_catalog.jsonb_build_object('recorded', false, 'reason', 'not_payable');
  end if;
  select * into v_booking from public.bookings where id = v_direct.booking_id for update;
  if not found or v_booking.status <> 'pending' or v_booking.payment_method <> v_direct.provider
    or v_booking.payment_status <> 'authorization_pending'
    or v_booking.fare_total_cents <> p_amount_cents
  then
    return pg_catalog.jsonb_build_object('recorded', false, 'reason', 'booking_changed');
  end if;
  update public.direct_payments
  set status = 'authorized', provider_authorization_id = p_provider_authorization_id,
      provider_reference = p_provider_authorization_id,
      authorized_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
  where id = v_direct.id;
  update public.bookings
  set payment_status = 'authorized', payment_authorized_at = pg_catalog.clock_timestamp(),
      payment_received_at = null, payment_received_by = null
  where id = v_booking.id;
  return pg_catalog.jsonb_build_object('recorded', true, 'duplicate', false,
    'paymentId', v_direct.id, 'bookingId', v_booking.id, 'userId', v_direct.user_id,
    'provider', v_direct.provider, 'receiptCode', v_direct.receipt_code);
end
$$;
revoke all on function public.confirm_direct_payment(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.confirm_direct_payment(uuid, text, integer) to service_role;

create or replace function public.submit_direct_payment_reference(p_booking_id uuid, p_provider text, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_direct public.direct_payments%rowtype;
begin
  if p_provider is distinct from 'cash_app' then
    raise exception using errcode = '22023', message = 'Only Cash App uses a payment reference';
  end if;
  if p_reference is null or p_reference !~ '^[A-Za-z0-9._-]{4,80}$' then
    raise exception using errcode = '22023', message = 'Enter a valid Cash App payment reference';
  end if;
  select * into v_direct from public.direct_payments
  where booking_id = p_booking_id and user_id = v_uid and purpose = 'ride'
    and provider = 'cash_app' and status = 'pending' for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Cash App payment not found or already submitted';
  end if;
  update public.direct_payments
  set status = 'pending_verification', provider_reference = p_reference,
      updated_at = pg_catalog.clock_timestamp()
  where id = v_direct.id;
  return pg_catalog.jsonb_build_object('paymentId', v_direct.id, 'status', 'pending_verification',
    'reference', p_reference, 'receiptCode', v_direct.receipt_code);
end
$$;
revoke all on function public.submit_direct_payment_reference(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_direct_payment_reference(uuid, text, text) to authenticated;

create or replace function public.get_direct_payment_for_booking(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_booking public.bookings%rowtype;
  v_direct public.direct_payments%rowtype;
begin
  select * into v_booking from public.bookings where id = p_booking_id and passenger_id = v_uid;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  select * into v_direct from public.direct_payments
  where booking_id = p_booking_id and purpose = 'ride'
  order by created_at desc limit 1;
  if not found then return pg_catalog.jsonb_build_object('found', false); end if;
  return pg_catalog.jsonb_build_object(
    'found', true, 'paymentId', v_direct.id, 'provider', v_direct.provider,
    'status', v_direct.status, 'amountCents', v_direct.amount_cents,
    'receiptCode', v_direct.receipt_code, 'providerReference', v_direct.provider_reference,
    'paymentLink', v_direct.payment_link, 'createdAt', v_direct.created_at
  );
end
$$;
revoke all on function public.get_direct_payment_for_booking(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_direct_payment_for_booking(uuid) to authenticated;

create or replace function public.get_direct_payment_context(p_payment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_direct public.direct_payments%rowtype;
  v_fare integer;
begin
  select * into v_direct from public.direct_payments where id = p_payment_id;
  if not found then return pg_catalog.jsonb_build_object('found', false); end if;
  if v_direct.booking_id is not null then
    select fare_total_cents into v_fare from public.bookings where id = v_direct.booking_id;
  end if;
  return pg_catalog.jsonb_build_object(
    'found', true, 'paymentId', v_direct.id, 'purpose', v_direct.purpose,
    'provider', v_direct.provider, 'status', v_direct.status,
    'amountCents', v_direct.amount_cents, 'userId', v_direct.user_id,
    'bookingId', v_direct.booking_id, 'topupId', v_direct.topup_id,
    'providerOrderId', v_direct.provider_order_id,
    'providerAuthorizationId', v_direct.provider_authorization_id,
    'providerReference', v_direct.provider_reference,
    'receiptCode', v_direct.receipt_code, 'fareCents', v_fare
  );
end
$$;
revoke all on function public.get_direct_payment_context(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_direct_payment_context(uuid) to service_role;

create or replace function public.get_direct_payment_context_by_order(p_provider text, p_order_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_direct public.direct_payments%rowtype;
  v_topup public.wallet_topups%rowtype;
begin
  select * into v_direct from public.direct_payments
  where provider = p_provider and provider_order_id = p_order_id
  order by created_at desc limit 1;
  if found then
    return pg_catalog.jsonb_build_object(
      'found', true, 'purpose', v_direct.purpose, 'paymentId', v_direct.id,
      'topupId', v_direct.topup_id, 'bookingId', v_direct.booking_id,
      'userId', v_direct.user_id, 'provider', v_direct.provider,
      'status', v_direct.status, 'amountCents', v_direct.amount_cents,
      'providerOrderId', v_direct.provider_order_id,
      'providerAuthorizationId', v_direct.provider_authorization_id,
      'receiptCode', v_direct.receipt_code
    );
  end if;
  select * into v_topup from public.wallet_topups
  where provider = p_provider and provider_order_id = p_order_id
  order by created_at desc limit 1;
  if found then
    return pg_catalog.jsonb_build_object(
      'found', true, 'purpose', 'wallet_topup', 'paymentId', null,
      'topupId', v_topup.id, 'bookingId', null, 'userId', v_topup.user_id,
      'provider', v_topup.provider, 'status', v_topup.status,
      'amountCents', v_topup.amount_cents,
      'providerOrderId', v_topup.provider_order_id,
      'providerAuthorizationId', null, 'receiptCode', v_topup.receipt_code
    );
  end if;
  return pg_catalog.jsonb_build_object('found', false);
end
$$;
revoke all on function public.get_direct_payment_context_by_order(text, text) from public, anon, authenticated, service_role;
grant execute on function public.get_direct_payment_context_by_order(text, text) to service_role;

create or replace function public.record_direct_payment_event(
  p_event_id text,
  p_provider text,
  p_event_type text,
  p_provider_reference text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted text;
begin
  if p_event_id is null or pg_catalog.length(p_event_id) not between 4 and 160
    or p_provider not in ('paypal', 'venmo', 'cash_app')
    or p_event_type is null or pg_catalog.length(p_event_type) not between 2 and 80
  then
    raise exception using errcode = '22023', message = 'Direct payment event is invalid';
  end if;
  insert into public.direct_payment_events (event_id, provider, event_type, provider_reference, payload)
  values (p_event_id, p_provider, p_event_type, p_provider_reference, coalesce(p_payload, '{}'::jsonb))
  on conflict (event_id) do nothing
  returning event_id into v_inserted;
  return pg_catalog.jsonb_build_object('recorded', v_inserted is not null, 'duplicate', v_inserted is null);
end
$$;
revoke all on function public.record_direct_payment_event(text, text, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_direct_payment_event(text, text, text, text, jsonb) to service_role;

-- 7. Cash App manual verification and direct payment listing -----------------

create or replace function public.list_pending_direct_verifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select pg_catalog.jsonb_agg(entry order by entry ->> 'createdAt')
    from (
      select pg_catalog.jsonb_build_object(
        'kind', 'ride', 'id', d.id, 'userId', d.user_id, 'amountCents', d.amount_cents,
        'reference', d.provider_reference, 'receiptCode', d.receipt_code,
        'bookingId', d.booking_id, 'topupId', null, 'createdAt', d.created_at
      ) as entry
      from public.direct_payments as d
      where d.provider = 'cash_app' and d.purpose = 'ride' and d.status = 'pending_verification'
      union all
      select pg_catalog.jsonb_build_object(
        'kind', 'wallet_topup', 'id', t.id, 'userId', t.user_id, 'amountCents', t.amount_cents,
        'reference', t.provider_reference, 'receiptCode', t.receipt_code,
        'bookingId', null, 'topupId', t.id, 'createdAt', t.created_at
      ) as entry
      from public.wallet_topups as t
      where t.provider = 'cash_app' and t.status = 'pending_verification'
    ) as pending
  ), '[]'::jsonb);
end
$$;
revoke all on function public.list_pending_direct_verifications() from public, anon, authenticated, service_role;
grant execute on function public.list_pending_direct_verifications() to service_role;

create or replace function public.resolve_cash_app_verification(
  p_kind text,
  p_id uuid,
  p_approve boolean,
  p_verified_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_direct public.direct_payments%rowtype;
  v_booking public.bookings%rowtype;
  v_topup public.wallet_topups%rowtype;
  v_completed jsonb;
begin
  if p_kind is null or p_kind not in ('ride', 'wallet_topup') or p_id is null or p_approve is null then
    raise exception using errcode = '22023', message = 'Cash App verification details are invalid';
  end if;
  if p_kind = 'ride' then
    select * into v_direct from public.direct_payments
    where id = p_id and provider = 'cash_app' and purpose = 'ride' for update;
    if not found or v_direct.status <> 'pending_verification' then
      return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_pending');
    end if;
    select * into v_booking from public.bookings where id = v_direct.booking_id for update;
    if not found then return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_found'); end if;
    if p_approve then
      if v_booking.status <> 'pending' or v_booking.payment_method <> 'cash_app'
        or v_booking.payment_status <> 'authorization_pending'
      then
        return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'booking_changed');
      end if;
      update public.direct_payments
      set status = 'authorized', provider_authorization_id = provider_reference,
          authorized_at = pg_catalog.clock_timestamp(), verified_by = p_verified_by,
          updated_at = pg_catalog.clock_timestamp()
      where id = v_direct.id;
      update public.bookings
      set payment_status = 'authorized', payment_authorized_at = pg_catalog.clock_timestamp()
      where id = v_booking.id;
      return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'ride', 'id', v_direct.id,
        'approved', true, 'bookingId', v_booking.id, 'userId', v_direct.user_id,
        'amountCents', v_direct.amount_cents, 'receiptCode', v_direct.receipt_code);
    end if;
    update public.direct_payments
    set status = 'failed', verified_by = p_verified_by, updated_at = pg_catalog.clock_timestamp()
    where id = v_direct.id;
    update public.bookings
    set payment_status = 'authorization_failed', payment_authorized_at = null
    where id = v_booking.id and payment_status = 'authorization_pending';
    return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'ride', 'id', v_direct.id,
      'approved', false, 'bookingId', v_booking.id, 'userId', v_direct.user_id,
      'amountCents', v_direct.amount_cents, 'receiptCode', v_direct.receipt_code);
  end if;

  select * into v_topup from public.wallet_topups
  where id = p_id and provider = 'cash_app' for update;
  if not found or v_topup.status <> 'pending_verification' then
    return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_pending');
  end if;
  if p_approve then
    v_completed := public.complete_wallet_topup(v_topup.id, 'cash_app', v_topup.provider_reference, v_topup.amount_cents);
    if coalesce((v_completed ->> 'recorded')::boolean, false) is not true then
      return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_payable');
    end if;
    return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'wallet_topup', 'id', v_topup.id,
      'approved', true, 'userId', v_topup.user_id, 'amountCents', v_topup.amount_cents,
      'receiptCode', v_topup.receipt_code, 'balanceCents', v_completed -> 'balanceCents');
  end if;
  update public.wallet_topups
  set status = 'failed', updated_at = pg_catalog.clock_timestamp()
  where id = v_topup.id;
  return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'wallet_topup', 'id', v_topup.id,
    'approved', false, 'userId', v_topup.user_id, 'amountCents', v_topup.amount_cents,
    'receiptCode', v_topup.receipt_code);
end
$$;
revoke all on function public.resolve_cash_app_verification(text, uuid, boolean, uuid) from public, anon, authenticated, service_role;
grant execute on function public.resolve_cash_app_verification(text, uuid, boolean, uuid) to service_role;

-- 8. Booking acceptance, lifecycle completion, arrival receipt and cancellation

create or replace function public.mark_booking_payment_received(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
begin
  perform private.require_live_ride_feature('booking');
  if v_uid is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role <> 'driver' then raise exception using errcode = 'P0001', message = 'Driver role required'; end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id for update;
  if not found or v_booking.assigned_driver_id <> v_uid
    or v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed')
  then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;
  if v_booking.payment_method <> 'cash' then
    raise exception using errcode = 'P0001', message = 'Ride is not paid on arrival';
  end if;
  if v_booking.payment_status = 'received' then
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
  end if;
  if v_booking.payment_status <> 'due_on_arrival' then
    raise exception using errcode = 'P0001', message = 'Arrival payment is not due';
  end if;
  update public.bookings
  set payment_status = 'received', payment_received_at = pg_catalog.clock_timestamp(),
      payment_received_by = v_uid
  where id = p_booking_id returning * into v_booking;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;
revoke all on function public.mark_booking_payment_received(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mark_booking_payment_received(uuid) to authenticated;

create or replace function public.respond_to_booking(p_booking_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_existing_decision text;
  v_booking public.bookings%rowtype;
  v_local_pickup timestamp without time zone;
  v_ready boolean := false;
begin
  perform private.require_live_ride_feature('booking');
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_decision is null or p_decision not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Decision must be accept or decline';
  end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid for share;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select response.decision into v_existing_decision
  from public.driver_responses as response
  where response.booking_id = p_booking_id and response.driver_id = v_uid;
  if found then
    if v_existing_decision <> p_decision then
      raise exception using errcode = 'P0001', message = 'Driver decision already recorded';
    end if;
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
  end if;
  if v_booking.status <> 'pending'
    or not exists (
      select 1 from private.booking_dispatch_candidates as candidate
      where candidate.booking_id = p_booking_id
        and candidate.driver_id = v_uid and candidate.state = 'offered'
    )
  then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer offered to this driver';
  end if;

  v_ready := case v_booking.payment_method
    when 'cash' then v_booking.payment_status = 'due_on_arrival'
      and v_booking.backup_payment_method_id is not null
    when 'wallet' then v_booking.payment_status = 'authorized'
    when 'card' then v_booking.payment_status = 'authorized'
      and v_booking.payment_authorized_at is not null
      and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      and v_booking.payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
    when 'paypal' then v_booking.payment_status = 'authorized'
      and v_booking.payment_authorized_at is not null
      and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      and v_booking.payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = 'paypal' and d.status = 'authorized')
    when 'venmo' then v_booking.payment_status = 'authorized'
      and v_booking.payment_authorized_at is not null
      and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      and v_booking.payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = 'venmo' and d.status = 'authorized')
    when 'cash_app' then v_booking.payment_status = 'authorized'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = 'cash_app' and d.status in ('authorized', 'captured'))
    else false
  end;
  if p_decision = 'accept' and not v_ready then
    raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
  end if;

  if p_decision = 'accept' then
    v_local_pickup := v_booking.pickup_at at time zone 'America/New_York';
    perform 1 from public.driver_weekly_availability as availability
    where availability.driver_id = v_uid
      and availability.day_of_week = extract(isodow from v_local_pickup)::smallint
      and v_local_pickup::time >= availability.start_time
      and v_local_pickup::time < availability.end_time
    for share;
    if not found or not private.driver_available_for_booking(p_booking_id, v_uid) then
      raise exception using errcode = 'P0001', message = 'Driver is not available for this pickup';
    end if;
  end if;

  insert into public.driver_responses (booking_id, driver_id, decision)
  values (p_booking_id, v_uid, p_decision);
  if p_decision = 'accept' then
    update private.booking_dispatch_candidates
    set state = 'accepted', responded_at = pg_catalog.clock_timestamp()
    where booking_id = p_booking_id and driver_id = v_uid and state = 'offered';
    update public.bookings
    set status = 'assigned', assigned_driver_id = v_uid, assigned_at = pg_catalog.clock_timestamp()
    where id = p_booking_id returning * into v_booking;
  else
    update private.booking_dispatch_candidates
    set state = 'declined', responded_at = pg_catalog.clock_timestamp()
    where booking_id = p_booking_id and driver_id = v_uid and state = 'offered';
    perform private.advance_booking_dispatch(p_booking_id);
    select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
    insert into public.booking_activity (booking_id, actor_id, event_type, status, detail)
    values (p_booking_id, v_uid, 'dispatch_updated', v_booking.status,
      case when v_booking.dispatch_status = 'cancelled_no_drivers'
        then 'No directory-listed drivers are available for this pickup time.'
        else 'A driver declined this request. Steadlane is checking the next listed driver.' end);
  end if;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;
revoke all on function public.respond_to_booking(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.respond_to_booking(uuid, text) to authenticated;

create or replace function public.update_booking_lifecycle(p_booking_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_allowed boolean := false;
  v_hold private.wallet_holds%rowtype;
  v_wallet public.rider_wallets%rowtype;
  v_rate integer := 1500;
  v_cut integer;
  v_direct public.direct_payments%rowtype;
begin
  perform private.require_live_ride_feature('lifecycle');
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_status is null then
    raise exception using errcode = '22023', message = 'Lifecycle status is invalid';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select booking.* into v_booking from public.bookings as booking
  where booking.id = p_booking_id and booking.assigned_driver_id = v_uid for update;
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
  if v_booking.status = 'arrived' and p_status = 'in_progress'
    and v_booking.pickup_distance_miles is not null and v_booking.pickup_distance_miles > 0
    and v_booking.pickup_fee_approved_at is null
  then
    raise exception using errcode = 'P0001', message = 'Passenger must approve the pickup distance fee before starting the ride';
  end if;

  update public.bookings as booking
  set status = p_status,
      driver_on_other_ride_at = case when p_status = 'driver_en_route' then null else booking.driver_on_other_ride_at end,
      pickup_fee_cents = case
        when p_status = 'completed' and booking.pickup_distance_miles is not null
          and booking.pickup_fee_approved_at is not null
          then least(100000, greatest(0, round(booking.pickup_distance_miles * booking.pickup_rate_per_mile * 100)::integer))
        else booking.pickup_fee_cents
      end
  where booking.id = p_booking_id
  returning * into v_booking;

  if p_status = 'completed' then
    if v_booking.payment_method = 'cash' and v_booking.payment_status in ('due_on_arrival', 'received') then
      update public.bookings
      set payment_status = 'received',
          payment_received_at = coalesce(payment_received_at, pg_catalog.clock_timestamp()),
          payment_received_by = coalesce(payment_received_by, v_uid)
      where id = v_booking.id;
      select cash_commission_rate_bps into v_rate from private.payment_settings where singleton;
      v_cut := round(v_booking.fare_total_cents * coalesce(v_rate, 1500) / 10000.0)::integer;
      if v_cut > 0 and not exists (
        select 1 from public.driver_ledger dl
        where dl.booking_id = v_booking.id and dl.entry_type = 'cash_commission'
      ) then
        insert into public.driver_ledger
          (driver_id, booking_id, entry_type, amount_cents, fare_cents, commission_rate_bps, description)
        values
          (v_uid, v_booking.id, 'cash_commission', -v_cut, v_booking.fare_total_cents,
           coalesce(v_rate, 1500), 'Platform commission on cash fare collected by driver');
      end if;
    elsif v_booking.payment_method = 'wallet' and v_booking.payment_status = 'authorized' then
      select * into v_hold from private.wallet_holds
      where booking_id = v_booking.id and status = 'held' for update;
      if found then
        select * into v_wallet from public.rider_wallets where user_id = v_hold.user_id for update;
        if v_wallet.balance_cents >= v_hold.amount_cents and v_wallet.held_cents >= v_hold.amount_cents then
          update public.rider_wallets
          set balance_cents = balance_cents - v_hold.amount_cents,
              held_cents = held_cents - v_hold.amount_cents,
              updated_at = pg_catalog.clock_timestamp()
          where user_id = v_hold.user_id returning * into v_wallet;
          update private.wallet_holds
          set status = 'captured', captured_cents = amount_cents, updated_at = pg_catalog.clock_timestamp()
          where booking_id = v_booking.id;
          insert into public.wallet_transactions
            (user_id, booking_id, kind, amount_cents, balance_after_cents, provider, note)
          values
            (v_hold.user_id, v_booking.id, 'ride_charge', -v_hold.amount_cents,
             v_wallet.balance_cents, 'wallet', 'Ride fare ' || v_booking.id::text);
          update public.bookings set payment_status = 'paid' where id = v_booking.id;
        else
          update public.bookings set payment_status = 'reconciliation_required' where id = v_booking.id;
        end if;
      else
        update public.bookings set payment_status = 'reconciliation_required' where id = v_booking.id;
      end if;
    elsif v_booking.payment_method in ('paypal', 'venmo') and v_booking.payment_status = 'authorized' then
      select * into v_direct from public.direct_payments
      where booking_id = v_booking.id and status = 'authorized'
      order by created_at desc limit 1;
      if found then
        insert into private.direct_capture_queue (booking_id, payment_id, kind, amount_cents)
        values (v_booking.id, v_direct.id, 'capture', v_booking.fare_total_cents)
        on conflict (booking_id) do nothing;
      else
        update public.bookings set payment_status = 'reconciliation_required' where id = v_booking.id;
      end if;
    elsif v_booking.payment_method = 'cash_app' and v_booking.payment_status = 'authorized' then
      update public.direct_payments
      set status = 'captured', captured_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
      where booking_id = v_booking.id and provider = 'cash_app' and status = 'authorized';
      update public.bookings set payment_status = 'paid' where id = v_booking.id;
    end if;
    select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
  end if;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;
revoke all on function public.update_booking_lifecycle(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_lifecycle(uuid, text) to authenticated;

create or replace function public.cancel_accepted_ride(p_booking_id uuid, p_expected_status text, p_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  b public.bookings%rowtype;
  a private.booking_payment_attempts%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_wallet public.rider_wallets%rowtype;
  v_direct public.direct_payments%rowtype;
  fee integer;
  refund integer;
  v_method text;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or actor is null or (actor <> b.passenger_id and actor is distinct from b.assigned_driver_id) then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if b.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress') or b.status is distinct from p_expected_status then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  fee := case
    when actor = b.assigned_driver_id or b.status = 'assigned' then 0
    when b.status = 'driver_en_route' then b.fare_total_cents / 2
    else b.fare_total_cents
  end;
  if p_fee_cents is distinct from fee then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  v_method := b.payment_method;

  if v_method = 'card' then
    select * into a from private.booking_payment_attempts
    where booking_id = b.id order by attempt_number desc limit 1 for update;
    if not found or b.payment_status <> (case when b.incremental_hold then 'authorized' else 'paid' end)
      or a.status <> b.payment_status or a.amount_refunded_cents <> 0
      or a.amount_cents <> b.fare_total_cents or a.stripe_payment_intent_id is null
    then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    refund := case when b.incremental_hold then 0 else a.amount_cents - fee end;
    insert into private.ride_cancellations(booking_id, driver_id, cancelled_by, prior_status, attempt_id, fee_cents, refund_cents, outcome)
    values (b.id, b.assigned_driver_id, actor, b.status, a.id, fee, refund,
      case when refund > 0 then 'queued' else 'refunded' end);
    update public.bookings
    set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
        assigned_driver_id = null, assigned_at = null, driver_on_other_ride_at = null,
        driver_en_route_at = null, arrived_at = null, in_progress_at = null,
        cancellation_reason = case
          when b.incremental_hold and fee = 0 then 'No fee. Card hold release requested.'
          when b.incremental_hold then 'Cancellation fee will be taken from the card hold.'
          when actor = b.assigned_driver_id then 'Driver cancelled. Full refund requested.'
          when fee = 0 then 'Passenger cancelled before departure. Full refund requested.'
          when refund > 0 then 'Passenger cancelled after departure. 50% refund requested.'
          else 'Passenger cancelled after driver arrived. Full fare charged.'
        end
    where id = b.id returning * into b;
    return (pg_catalog.to_jsonb(b) - 'passenger_id') || pg_catalog.jsonb_build_object(
      'feeCents', fee, 'refundCents', refund, 'paymentMethod', 'card');
  end if;

  if v_method = 'wallet' then
    if b.payment_status <> 'authorized' then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    select * into v_hold from private.wallet_holds
    where booking_id = b.id and status = 'held' for update;
    if not found or v_hold.amount_cents <> b.fare_total_cents then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    select * into v_wallet from public.rider_wallets where user_id = v_hold.user_id for update;
    if v_wallet.balance_cents < fee or v_wallet.held_cents < v_hold.amount_cents then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    refund := v_hold.amount_cents - fee;
    update public.rider_wallets
    set balance_cents = balance_cents - fee, held_cents = held_cents - v_hold.amount_cents,
        updated_at = pg_catalog.clock_timestamp()
    where user_id = v_hold.user_id returning * into v_wallet;
    update private.wallet_holds
    set status = case when fee > 0 then 'captured' else 'released' end,
        captured_cents = fee, updated_at = pg_catalog.clock_timestamp()
    where booking_id = b.id;
    if fee > 0 then
      insert into public.wallet_transactions
        (user_id, booking_id, kind, amount_cents, balance_after_cents, provider, note)
      values
        (v_hold.user_id, b.id, 'cancellation_fee', -fee, v_wallet.balance_cents,
         'wallet', 'Late cancellation fee');
    end if;
    update public.bookings
    set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
        assigned_driver_id = null, assigned_at = null, driver_on_other_ride_at = null,
        driver_en_route_at = null, arrived_at = null, in_progress_at = null,
        payment_status = case when fee > 0 then 'paid' else 'cancelled' end,
        payment_authorized_at = case when fee > 0 then payment_authorized_at else null end,
        cancellation_reason = case when fee = 0 then 'No fee. Wallet hold released.'
          else 'Cancellation fee taken from Steadlane Wallet.' end
    where id = b.id returning * into b;
    return (pg_catalog.to_jsonb(b) - 'passenger_id') || pg_catalog.jsonb_build_object(
      'feeCents', fee, 'refundCents', refund, 'paymentMethod', 'wallet', 'walletChargedCents', fee);
  end if;

  -- Cash and direct account payments.
  if v_method = 'cash' then
    if b.payment_status not in ('due_on_arrival', 'received') or b.backup_payment_method_id is null then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
  elsif v_method in ('paypal', 'venmo', 'cash_app') then
    select * into v_direct from public.direct_payments
    where booking_id = b.id and provider = v_method and status = 'authorized'
    order by created_at desc limit 1 for update;
    if b.payment_status <> 'authorized' or not found then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
  else
    raise exception 'Payment still processing. Review cancellation again';
  end if;

  if v_method = 'cash' and fee > 0 then
    insert into private.cancellation_charges
      (booking_id, user_id, payment_method, amount_cents, provider, backup_payment_method_id)
    values (b.id, b.passenger_id, 'cash', fee, 'stripe', b.backup_payment_method_id)
    on conflict (booking_id) do nothing;
  elsif v_method in ('paypal', 'venmo') and fee > 0 then
    insert into private.cancellation_charges
      (booking_id, user_id, payment_method, amount_cents, provider, provider_reference)
    values (b.id, b.passenger_id, v_method, fee, v_method, v_direct.provider_authorization_id)
    on conflict (booking_id) do nothing;
  elsif v_method in ('paypal', 'venmo') and fee = 0 then
    insert into private.direct_capture_queue (booking_id, payment_id, kind)
    values (b.id, v_direct.id, 'void') on conflict (booking_id) do nothing;
  elsif v_method = 'cash_app' then
    update public.direct_payments
    set status = case when fee > 0 then 'captured' else 'voided' end,
        captured_at = case when fee > 0 then pg_catalog.clock_timestamp() else null end,
        updated_at = pg_catalog.clock_timestamp()
    where id = v_direct.id;
  end if;

  update public.bookings
  set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
      assigned_driver_id = null, assigned_at = null, driver_on_other_ride_at = null,
      driver_en_route_at = null, arrived_at = null, in_progress_at = null,
      payment_status = case
        when fee = 0 then 'cancelled'
        when v_method = 'cash_app' then 'paid'
        else payment_status
      end,
      cancellation_reason = case
        when fee = 0 and v_method in ('paypal', 'venmo') then 'No fee. Direct payment authorization release requested.'
        when fee = 0 and v_method = 'cash_app' then 'No fee. Cash App refund review required.'
        when fee = 0 then 'No fee. Ride cancelled.'
        when v_method = 'cash' then 'Cash cancellation fee will be charged to the backup payment method.'
        when v_method = 'cash_app' then 'Cancellation fee retained from Cash App payment. Review any remaining balance for refund.'
        else 'Cancellation fee will be charged to the direct payment authorization.'
      end
  where id = b.id returning * into b;
  return (pg_catalog.to_jsonb(b) - 'passenger_id') || pg_catalog.jsonb_build_object(
    'feeCents', fee, 'refundCents', 0, 'paymentMethod', v_method,
    'cancellationChargeQueued', fee > 0 and v_method in ('cash', 'paypal', 'venmo'));
end
$$;
revoke all on function public.cancel_accepted_ride(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.cancel_accepted_ride(uuid, text, integer) to authenticated;

create or replace function public.release_cancelled_booking_funds(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_direct public.direct_payments%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or b.status <> 'cancelled' then
    return pg_catalog.jsonb_build_object('released', false);
  end if;
  if b.payment_method = 'wallet' then
    select * into v_hold from private.wallet_holds
    where booking_id = b.id and status = 'held' for update;
    if found then
      update public.rider_wallets
      set held_cents = held_cents - v_hold.amount_cents, updated_at = pg_catalog.clock_timestamp()
      where user_id = v_hold.user_id and held_cents >= v_hold.amount_cents;
      update private.wallet_holds
      set status = 'released', updated_at = pg_catalog.clock_timestamp()
      where booking_id = b.id;
      return pg_catalog.jsonb_build_object('released', true, 'paymentMethod', 'wallet');
    end if;
  elsif b.payment_method in ('paypal', 'venmo', 'cash_app') then
    select * into v_direct from public.direct_payments
    where booking_id = b.id and status in ('pending', 'pending_verification', 'authorized')
    order by created_at desc limit 1 for update;
    if found then
      if v_direct.status = 'authorized' and v_direct.provider in ('paypal', 'venmo') then
        insert into private.direct_capture_queue (booking_id, payment_id, kind)
        values (b.id, v_direct.id, 'void') on conflict (booking_id) do nothing;
        return pg_catalog.jsonb_build_object('released', true, 'paymentMethod', b.payment_method, 'queuedVoid', true);
      end if;
      update public.direct_payments
      set status = 'voided', updated_at = pg_catalog.clock_timestamp() where id = v_direct.id;
      return pg_catalog.jsonb_build_object('released', true, 'paymentMethod', b.payment_method);
    end if;
  end if;
  return pg_catalog.jsonb_build_object('released', false);
end
$$;
revoke all on function public.release_cancelled_booking_funds(uuid) from public, anon, authenticated, service_role;
grant execute on function public.release_cancelled_booking_funds(uuid) to service_role;

-- 9. Settlement queues ------------------------------------------------------

create or replace function public.claim_cancellation_charges(p_limit integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  v_ids := array(
    select id from private.cancellation_charges
    where (status in ('pending', 'failed') and next_attempt_at <= pg_catalog.clock_timestamp())
      or (status = 'processing' and updated_at < pg_catalog.clock_timestamp() - interval '10 minutes')
    order by created_at limit least(greatest(coalesce(p_limit, 5), 1), 10)
    for update skip locked
  );
  if pg_catalog.cardinality(v_ids) = 0 then return '[]'::jsonb; end if;
  update private.cancellation_charges
  set status = 'processing', attempt_count = attempt_count + 1, updated_at = pg_catalog.clock_timestamp()
  where id = any(v_ids);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'chargeId', c.id, 'bookingId', c.booking_id, 'userId', c.user_id,
      'paymentMethod', c.payment_method, 'amountCents', c.amount_cents,
      'provider', c.provider, 'providerReference', c.provider_reference,
      'stripeCustomerId', p.stripe_customer_id,
      'stripePaymentMethodId', m.stripe_payment_method_id,
      'brand', m.brand, 'last4', m.last4
    ))
    from private.cancellation_charges c
    left join public.rider_payment_profiles p on p.user_id = c.user_id
    left join public.rider_payment_methods m on m.id = c.backup_payment_method_id
    where c.id = any(v_ids)
  ), '[]'::jsonb);
end
$$;
revoke all on function public.claim_cancellation_charges(integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_cancellation_charges(integer) to service_role;

create or replace function public.complete_cancellation_charge(p_charge_id uuid, p_provider_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_charge private.cancellation_charges%rowtype;
begin
  update private.cancellation_charges
  set status = 'charged', provider_reference = coalesce(p_provider_reference, provider_reference),
      completed_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp(),
      last_error = null
  where id = p_charge_id and status in ('pending', 'processing', 'failed', 'review')
  returning * into v_charge;
  if not found then return pg_catalog.jsonb_build_object('recorded', false); end if;
  update public.bookings
  set payment_status = 'paid'
  where id = v_charge.booking_id and status = 'cancelled'
    and payment_method in ('cash', 'paypal', 'venmo') and payment_status <> 'paid';
  return pg_catalog.jsonb_build_object('recorded', true, 'chargeId', v_charge.id,
    'bookingId', v_charge.booking_id, 'bookingPaymentStatus', 'paid');
end
$$;
revoke all on function public.complete_cancellation_charge(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.complete_cancellation_charge(uuid, text) to service_role;

create or replace function public.fail_cancellation_charge(p_charge_id uuid, p_error text, p_final boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_charge private.cancellation_charges%rowtype;
  v_status text;
begin
  select * into v_charge from private.cancellation_charges where id = p_charge_id for update;
  if not found then return pg_catalog.jsonb_build_object('recorded', false); end if;
  if coalesce(p_final, false) or v_charge.attempt_count >= 3 then
    v_status := 'review';
    update private.cancellation_charges
    set status = 'review', last_error = left(coalesce(p_error, 'charge failed'), 200),
        updated_at = pg_catalog.clock_timestamp()
    where id = v_charge.id;
    update public.bookings
    set payment_status = 'reconciliation_required'
    where id = v_charge.booking_id and status = 'cancelled' and payment_status <> 'paid';
  else
    v_status := 'failed';
    update private.cancellation_charges
    set status = 'failed', last_error = left(coalesce(p_error, 'charge failed'), 200),
        next_attempt_at = pg_catalog.clock_timestamp() + (v_charge.attempt_count * interval '1 hour'),
        updated_at = pg_catalog.clock_timestamp()
    where id = v_charge.id;
  end if;
  return pg_catalog.jsonb_build_object('recorded', true, 'status', v_status);
end
$$;
revoke all on function public.fail_cancellation_charge(uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.fail_cancellation_charge(uuid, text, boolean) to service_role;

create or replace function public.claim_direct_settlements(p_limit integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  v_ids := array(
    select id from private.direct_capture_queue
    where (status in ('pending', 'failed') and next_attempt_at <= pg_catalog.clock_timestamp())
      or (status = 'processing' and updated_at < pg_catalog.clock_timestamp() - interval '10 minutes')
    order by created_at limit least(greatest(coalesce(p_limit, 5), 1), 10)
    for update skip locked
  );
  if pg_catalog.cardinality(v_ids) = 0 then return '[]'::jsonb; end if;
  update private.direct_capture_queue
  set status = 'processing', attempt_count = attempt_count + 1, updated_at = pg_catalog.clock_timestamp()
  where id = any(v_ids);
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'queueId', q.id, 'bookingId', q.booking_id, 'paymentId', q.payment_id,
      'kind', q.kind, 'amountCents', q.amount_cents, 'provider', d.provider,
      'providerOrderId', d.provider_order_id,
      'providerAuthorizationId', d.provider_authorization_id
    ))
    from private.direct_capture_queue q
    join public.direct_payments d on d.id = q.payment_id
    where q.id = any(v_ids)
  ), '[]'::jsonb);
end
$$;
revoke all on function public.claim_direct_settlements(integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_direct_settlements(integer) to service_role;

create or replace function public.complete_direct_settlement(p_queue_id uuid, p_provider_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queue private.direct_capture_queue%rowtype;
begin
  select * into v_queue from private.direct_capture_queue where id = p_queue_id for update;
  if not found then return pg_catalog.jsonb_build_object('recorded', false); end if;
  update private.direct_capture_queue
  set status = 'done', completed_at = pg_catalog.clock_timestamp(),
      updated_at = pg_catalog.clock_timestamp(), last_error = null
  where id = v_queue.id;
  if v_queue.kind = 'capture' then
    update public.direct_payments
    set status = 'captured', provider_capture_id = left(coalesce(p_provider_reference, provider_capture_id), 100),
        captured_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
    where id = v_queue.payment_id and status in ('authorized', 'captured');
    update public.bookings
    set payment_status = 'paid'
    where id = v_queue.booking_id and status = 'completed' and payment_status = 'authorized';
  else
    update public.direct_payments
    set status = 'voided', updated_at = pg_catalog.clock_timestamp()
    where id = v_queue.payment_id and status = 'authorized';
    update public.bookings
    set payment_status = 'cancelled', payment_authorized_at = null
    where id = v_queue.booking_id and status = 'cancelled' and payment_status <> 'paid';
  end if;
  return pg_catalog.jsonb_build_object('recorded', true, 'queueId', v_queue.id,
    'kind', v_queue.kind, 'bookingId', v_queue.booking_id);
end
$$;
revoke all on function public.complete_direct_settlement(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.complete_direct_settlement(uuid, text) to service_role;

create or replace function public.fail_direct_settlement(p_queue_id uuid, p_error text, p_final boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queue private.direct_capture_queue%rowtype;
  v_status text;
begin
  select * into v_queue from private.direct_capture_queue where id = p_queue_id for update;
  if not found then return pg_catalog.jsonb_build_object('recorded', false); end if;
  if coalesce(p_final, false) or v_queue.attempt_count >= 3 then
    v_status := 'review';
    update private.direct_capture_queue
    set status = 'review', last_error = left(coalesce(p_error, 'settlement failed'), 200),
        updated_at = pg_catalog.clock_timestamp()
    where id = v_queue.id;
    update public.bookings
    set payment_status = 'reconciliation_required'
    where id = v_queue.booking_id and payment_status <> 'paid';
  else
    v_status := 'failed';
    update private.direct_capture_queue
    set status = 'failed', last_error = left(coalesce(p_error, 'settlement failed'), 200),
        next_attempt_at = pg_catalog.clock_timestamp() + (v_queue.attempt_count * interval '1 hour'),
        updated_at = pg_catalog.clock_timestamp()
    where id = v_queue.id;
  end if;
  return pg_catalog.jsonb_build_object('recorded', true, 'status', v_status);
end
$$;
revoke all on function public.fail_direct_settlement(uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.fail_direct_settlement(uuid, text, boolean) to service_role;

-- 10. Settings and driver ledger read ---------------------------------------

create or replace function public.set_cash_commission_rate(p_bps integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_bps is null or p_bps not between 0 and 5000 then
    raise exception using errcode = '22023', message = 'Cash commission rate must be between 0 and 5000 basis points';
  end if;
  update private.payment_settings
  set cash_commission_rate_bps = p_bps, updated_at = pg_catalog.clock_timestamp()
  where singleton;
  return pg_catalog.jsonb_build_object('recorded', true, 'cashCommissionRateBps', p_bps);
end
$$;
revoke all on function public.set_cash_commission_rate(integer) from public, anon, authenticated, service_role;
grant execute on function public.set_cash_commission_rate(integer) to service_role;

create or replace function public.get_driver_ledger()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  return pg_catalog.jsonb_build_object(
    'balanceOwedCents', coalesce((
      select -sum(amount_cents)::bigint from public.driver_ledger where driver_id = v_uid
    ), 0),
    'entries', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', e.id, 'bookingId', e.booking_id, 'entryType', e.entry_type,
        'amountCents', e.amount_cents, 'fareCents', e.fare_cents,
        'commissionRateBps', e.commission_rate_bps, 'description', e.description,
        'createdAt', e.created_at
      ) order by e.created_at desc)
      from (
        select * from public.driver_ledger where driver_id = v_uid
        order by created_at desc limit 100
      ) as e
    ), '[]'::jsonb)
  );
end
$$;
revoke all on function public.get_driver_ledger() from public, anon, authenticated, service_role;
grant execute on function public.get_driver_ledger() to authenticated;

-- 10. Driver acceptance guard for every payment method ----------------------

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
    elsif new.payment_method = 'cash' then
      if new.payment_status <> 'due_on_arrival' or new.backup_payment_method_id is null then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method = 'wallet' then
      if new.payment_status <> 'authorized' or not exists (
        select 1 from private.wallet_holds as hold
        where hold.booking_id = new.id and hold.status = 'held'
          and hold.amount_cents = new.fare_total_cents
      ) then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method in ('paypal', 'venmo') then
      if new.payment_status <> 'authorized'
        or new.payment_authorized_at is null
        or new.payment_authorized_at <= pg_catalog.clock_timestamp() - interval '6 days 23 hours'
        or new.payment_authorized_at > pg_catalog.clock_timestamp() + interval '2 minutes'
        or not exists (
          select 1 from public.direct_payments as direct
          where direct.booking_id = new.id and direct.provider = new.payment_method
            and direct.status = 'authorized'
        )
      then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method = 'cash_app' then
      if new.payment_status <> 'authorized' or not exists (
        select 1 from public.direct_payments as direct
        where direct.booking_id = new.id and direct.provider = 'cash_app'
          and direct.status in ('authorized', 'captured')
      ) then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    else
      raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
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

commit;
