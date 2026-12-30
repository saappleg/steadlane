
begin;

-- Steadlane Rewards: Steadlane Bucks (stored-value ride credit), percent-off
-- coupons, and automatic ride rewards. Campaign note: cash rides still require
-- a verified backup card; no cash payment path changes here.

-- 1. Tables -----------------------------------------------------------------

create table public.loyalty_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  bucks_balance_cents integer not null default 0 check (bucks_balance_cents >= 0),
  lifetime_earned_cents integer not null default 0 check (lifetime_earned_cents >= 0),
  lifetime_redeemed_cents integer not null default 0 check (lifetime_redeemed_cents >= 0),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.loyalty_accounts enable row level security;
revoke all on table public.loyalty_accounts from public, anon, authenticated, service_role;

create table public.loyalty_ledger (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  kind text not null check (kind in ('owner_grant', 'owner_adjustment', 'ride_reward', 'ride_redemption', 'redemption_refund')),
  amount_cents integer not null check (amount_cents <> 0 and amount_cents between -500000 and 500000),
  balance_after_cents integer not null check (balance_after_cents >= 0),
  note text check (note is null or pg_catalog.length(note) <= 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table public.loyalty_ledger enable row level security;
revoke all on table public.loyalty_ledger from public, anon, authenticated, service_role;
create index loyalty_ledger_user_created_idx on public.loyalty_ledger (user_id, created_at desc);
create unique index loyalty_ledger_one_redemption_idx on public.loyalty_ledger (booking_id)
  where booking_id is not null and kind = 'ride_redemption';
create unique index loyalty_ledger_one_reward_idx on public.loyalty_ledger (booking_id)
  where booking_id is not null and kind = 'ride_reward';
create unique index loyalty_ledger_one_refund_idx on public.loyalty_ledger (booking_id)
  where booking_id is not null and kind = 'redemption_refund';

create table public.loyalty_coupons (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]{3,23}$'),
  rider_id uuid references public.profiles (id) on delete cascade,
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 2 and 80),
  percent_off integer not null check (percent_off between 1 and 100),
  max_discount_cents integer check (max_discount_cents is null or max_discount_cents between 50 and 500000),
  min_fare_cents integer not null default 0 check (min_fare_cents between 0 and 500000),
  expires_at timestamptz,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  revoked_at timestamptz
);
alter table public.loyalty_coupons enable row level security;
revoke all on table public.loyalty_coupons from public, anon, authenticated, service_role;
create index loyalty_coupons_rider_status_idx on public.loyalty_coupons (rider_id, status);

create table public.loyalty_coupon_redemptions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  coupon_id uuid not null references public.loyalty_coupons (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  discount_cents integer not null check (discount_cents between 1 and 500000),
  status text not null default 'applied' check (status in ('applied', 'released')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  released_at timestamptz
);
alter table public.loyalty_coupon_redemptions enable row level security;
revoke all on table public.loyalty_coupon_redemptions from public, anon, authenticated, service_role;
create unique index loyalty_coupon_redemptions_one_applied_idx
  on public.loyalty_coupon_redemptions (coupon_id, user_id) where status = 'applied';

create table private.loyalty_settings (
  singleton boolean primary key default true check (singleton),
  earn_rate_bps integer not null default 500 check (earn_rate_bps between 0 and 2500),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
insert into private.loyalty_settings (singleton, earn_rate_bps) values (true, 500)
  on conflict (singleton) do nothing;
alter table private.loyalty_settings enable row level security;
revoke all on table private.loyalty_settings from public, anon, authenticated, service_role;

-- 2. Booking reward columns and discounted amount due ------------------------

alter table public.bookings
  add column loyalty_coupon_id uuid references public.loyalty_coupons (id) on delete set null,
  add column loyalty_coupon_percent integer not null default 0 check (loyalty_coupon_percent between 0 and 100),
  add column loyalty_coupon_discount_cents integer not null default 0 check (loyalty_coupon_discount_cents >= 0),
  add column loyalty_bucks_applied_cents integer not null default 0 check (loyalty_bucks_applied_cents >= 0),
  add column loyalty_discount_cents integer not null default 0 check (loyalty_discount_cents >= 0),
  add column loyalty_applied_at timestamptz,
  add column loyalty_released_at timestamptz,
  add column amount_due_cents integer generated always as (greatest(0, fare_total_cents - loyalty_discount_cents)) stored;

alter table public.bookings
  add constraint bookings_loyalty_discount_check check (
    loyalty_discount_cents = loyalty_coupon_discount_cents + loyalty_bucks_applied_cents
    and loyalty_discount_cents <= greatest(0, fare_total_cents - 100)
    and (loyalty_coupon_discount_cents = 0 or loyalty_coupon_percent between 1 and 100)
  );

grant select (amount_due_cents, loyalty_discount_cents, loyalty_coupon_discount_cents,
  loyalty_bucks_applied_cents, loyalty_coupon_percent, loyalty_applied_at)
  on table public.bookings to authenticated;

-- 3. Rider loyalty RPCs -----------------------------------------------------

create or replace function public.get_my_loyalty()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_account public.loyalty_accounts%rowtype;
  v_rate integer := 500;
begin
  select * into v_account from public.loyalty_accounts where user_id = v_uid;
  select earn_rate_bps into v_rate from private.loyalty_settings where singleton;
  return pg_catalog.jsonb_build_object(
    'bucksBalanceCents', coalesce(v_account.bucks_balance_cents, 0),
    'lifetimeEarnedCents', coalesce(v_account.lifetime_earned_cents, 0),
    'lifetimeRedeemedCents', coalesce(v_account.lifetime_redeemed_cents, 0),
    'earnRateBps', coalesce(v_rate, 500),
    'ledger', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', entry.id, 'kind', entry.kind, 'amountCents', entry.amount_cents,
        'balanceAfterCents', entry.balance_after_cents, 'note', entry.note,
        'bookingId', entry.booking_id, 'createdAt', entry.created_at
      ) order by entry.created_at desc, entry.id desc)
      from (
        select * from public.loyalty_ledger
        where user_id = v_uid
        order by created_at desc, id desc
        limit 50
      ) as entry
    ), '[]'::jsonb),
    'coupons', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', coupon.id, 'code', coupon.code, 'title', coupon.title,
        'percentOff', coupon.percent_off, 'maxDiscountCents', coupon.max_discount_cents,
        'minFareCents', coupon.min_fare_cents, 'expiresAt', coupon.expires_at,
        'status', coupon.status
      ) order by coupon.created_at desc)
      from (
        select * from public.loyalty_coupons
        where rider_id = v_uid and status = 'active'
          and (expires_at is null or expires_at > pg_catalog.clock_timestamp())
        order by created_at desc
        limit 20
      ) as coupon
    ), '[]'::jsonb)
  );
end
$$;
revoke all on function public.get_my_loyalty() from public, anon, authenticated, service_role;
grant execute on function public.get_my_loyalty() to authenticated;

create or replace function public.preview_booking_loyalty(
  p_fare_cents integer,
  p_bucks_cents integer default 0,
  p_coupon_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_coupon public.loyalty_coupons%rowtype;
  v_code text;
  v_coupon_discount integer := 0;
  v_coupon_percent integer := 0;
  v_coupon_json jsonb := null;
  v_balance integer := 0;
  v_bucks integer := 0;
  v_discount integer := 0;
begin
  if p_fare_cents is null or p_fare_cents not between 100 and 500000 then
    raise exception using errcode = '22023', message = 'Fare is invalid for rewards';
  end if;
  if p_bucks_cents is null then p_bucks_cents := 0; end if;
  if p_bucks_cents < 0 or p_bucks_cents > 500000 then
    raise exception using errcode = '22023', message = 'Loyalty details are invalid';
  end if;
  if p_coupon_code is not null
    and (pg_catalog.length(pg_catalog.btrim(p_coupon_code)) < 1 or pg_catalog.length(p_coupon_code) > 32)
  then
    raise exception using errcode = '22023', message = 'Loyalty details are invalid';
  end if;
  if p_fare_cents < 100 then
    raise exception using errcode = 'P0001', message = 'Ride fare is too low to apply rewards';
  end if;
  v_code := nullif(upper(pg_catalog.btrim(coalesce(p_coupon_code, ''))), '');
  if v_code is not null then
    select * into v_coupon from public.loyalty_coupons where code = v_code;
    if not found or (v_coupon.rider_id is not null and v_coupon.rider_id <> v_uid) then
      raise exception using errcode = 'P0001', message = 'Coupon not found';
    end if;
    if v_coupon.status <> 'active' then
      raise exception using errcode = 'P0001', message = 'Coupon not found';
    end if;
    if v_coupon.expires_at is not null and v_coupon.expires_at <= pg_catalog.clock_timestamp() then
      raise exception using errcode = 'P0001', message = 'Coupon has expired';
    end if;
    if exists (
      select 1 from public.loyalty_coupon_redemptions as redemption
      where redemption.coupon_id = v_coupon.id and redemption.user_id = v_uid
        and redemption.status = 'applied'
    ) then
      raise exception using errcode = 'P0001', message = 'Coupon was already used';
    end if;
    if p_fare_cents < v_coupon.min_fare_cents then
      raise exception using errcode = 'P0001', message = 'Coupon requires a higher fare';
    end if;
    v_coupon_discount := floor(p_fare_cents * v_coupon.percent_off / 100.0)::integer;
    if v_coupon.max_discount_cents is not null then
      v_coupon_discount := least(v_coupon_discount, v_coupon.max_discount_cents);
    end if;
    v_coupon_discount := least(v_coupon_discount, p_fare_cents - 100);
    if v_coupon_discount < 1 then
      raise exception using errcode = 'P0001', message = 'Coupon requires a higher fare';
    end if;
    v_coupon_percent := v_coupon.percent_off;
    v_coupon_json := pg_catalog.jsonb_build_object(
      'id', v_coupon.id, 'code', v_coupon.code, 'title', v_coupon.title
    );
  end if;
  select bucks_balance_cents into v_balance from public.loyalty_accounts where user_id = v_uid;
  v_balance := coalesce(v_balance, 0);
  v_bucks := least(
    p_bucks_cents,
    v_balance,
    greatest(0, p_fare_cents - v_coupon_discount - 100)
  );
  v_bucks := greatest(0, v_bucks);
  v_discount := v_coupon_discount + v_bucks;
  return pg_catalog.jsonb_build_object(
    'fareCents', p_fare_cents,
    'couponDiscountCents', v_coupon_discount,
    'couponPercent', v_coupon_percent,
    'coupon', v_coupon_json,
    'bucksAppliedCents', v_bucks,
    'discountCents', v_discount,
    'amountDueCents', p_fare_cents - v_discount,
    'bucksBalanceCents', v_balance,
    'minimumDueCents', 100
  );
end
$$;
revoke all on function public.preview_booking_loyalty(integer, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.preview_booking_loyalty(integer, integer, text) to authenticated;

create or replace function public.apply_booking_loyalty(
  p_booking_id uuid,
  p_bucks_cents integer,
  p_coupon_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_booking public.bookings%rowtype;
  v_account public.loyalty_accounts%rowtype;
  v_coupon public.loyalty_coupons%rowtype;
  v_coupon_found boolean := false;
  v_code text;
  v_coupon_discount integer := 0;
  v_coupon_percent integer := 0;
  v_bucks integer := 0;
  v_discount integer := 0;
  v_remaining integer;
begin
  if p_bucks_cents is null then p_bucks_cents := 0; end if;
  if p_bucks_cents < 0 or p_bucks_cents > 500000 then
    raise exception using errcode = '22023', message = 'Loyalty details are invalid';
  end if;
  if p_coupon_code is not null
    and (pg_catalog.length(pg_catalog.btrim(p_coupon_code)) < 1 or pg_catalog.length(p_coupon_code) > 32)
  then
    raise exception using errcode = '22023', message = 'Loyalty details are invalid';
  end if;
  select * into v_booking from public.bookings
  where id = p_booking_id and passenger_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if v_booking.loyalty_applied_at is not null then
    return pg_catalog.jsonb_build_object(
      'applied', true, 'duplicate', true,
      'couponDiscountCents', v_booking.loyalty_coupon_discount_cents,
      'couponPercent', v_booking.loyalty_coupon_percent,
      'bucksAppliedCents', v_booking.loyalty_bucks_applied_cents,
      'discountCents', v_booking.loyalty_discount_cents,
      'amountDueCents', v_booking.amount_due_cents
    );
  end if;
  v_code := nullif(upper(pg_catalog.btrim(coalesce(p_coupon_code, ''))), '');
  if p_bucks_cents = 0 and v_code is null then
    return pg_catalog.jsonb_build_object(
      'applied', false, 'couponDiscountCents', 0, 'couponPercent', 0,
      'bucksAppliedCents', 0, 'discountCents', 0,
      'amountDueCents', v_booking.amount_due_cents
    );
  end if;
  if v_booking.status <> 'pending' or v_booking.payment_method is not null then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
  end if;
  if v_booking.fare_total_cents < 100 then
    raise exception using errcode = 'P0001', message = 'Ride fare is too low to apply rewards';
  end if;

  if v_code is not null then
    select * into v_coupon from public.loyalty_coupons where code = v_code for update;
    if not found or (v_coupon.rider_id is not null and v_coupon.rider_id <> v_uid) then
      raise exception using errcode = 'P0001', message = 'Coupon not found';
    end if;
    if v_coupon.status <> 'active' then
      raise exception using errcode = 'P0001', message = 'Coupon not found';
    end if;
    if v_coupon.expires_at is not null and v_coupon.expires_at <= pg_catalog.clock_timestamp() then
      raise exception using errcode = 'P0001', message = 'Coupon has expired';
    end if;
    if exists (
      select 1 from public.loyalty_coupon_redemptions as redemption
      where redemption.coupon_id = v_coupon.id and redemption.user_id = v_uid
        and redemption.status = 'applied'
    ) then
      raise exception using errcode = 'P0001', message = 'Coupon was already used';
    end if;
    if v_booking.fare_total_cents < v_coupon.min_fare_cents then
      raise exception using errcode = 'P0001', message = 'Coupon requires a higher fare';
    end if;
    v_coupon_discount := floor(v_booking.fare_total_cents * v_coupon.percent_off / 100.0)::integer;
    if v_coupon.max_discount_cents is not null then
      v_coupon_discount := least(v_coupon_discount, v_coupon.max_discount_cents);
    end if;
    v_coupon_discount := least(v_coupon_discount, v_booking.fare_total_cents - 100);
    if v_coupon_discount < 1 then
      raise exception using errcode = 'P0001', message = 'Coupon requires a higher fare';
    end if;
    v_coupon_percent := v_coupon.percent_off;
    v_coupon_found := true;
  end if;

  v_remaining := v_booking.fare_total_cents - v_coupon_discount - 100;
  if p_bucks_cents > 0 then
    insert into public.loyalty_accounts (user_id) values (v_uid)
    on conflict (user_id) do nothing;
    select * into v_account from public.loyalty_accounts where user_id = v_uid for update;
    if v_account.bucks_balance_cents < p_bucks_cents then
      raise exception using errcode = 'P0001', message = 'Steadlane Bucks balance is too low';
    end if;
    v_bucks := least(p_bucks_cents, greatest(0, v_remaining));
    if v_bucks < 1 then v_bucks := 0; end if;
  end if;
  v_discount := v_coupon_discount + v_bucks;

  if v_bucks > 0 then
    update public.loyalty_accounts
    set bucks_balance_cents = bucks_balance_cents - v_bucks,
        lifetime_redeemed_cents = lifetime_redeemed_cents + v_bucks,
        updated_at = pg_catalog.clock_timestamp()
    where user_id = v_uid
    returning * into v_account;
    insert into public.loyalty_ledger
      (user_id, booking_id, kind, amount_cents, balance_after_cents, note)
    values
      (v_uid, v_booking.id, 'ride_redemption', -v_bucks,
       v_account.bucks_balance_cents, 'Steadlane Bucks applied to ride');
  end if;
  if v_coupon_found then
    insert into public.loyalty_coupon_redemptions
      (coupon_id, user_id, booking_id, discount_cents)
    values
      (v_coupon.id, v_uid, v_booking.id, v_coupon_discount);
  end if;

  update public.bookings
  set loyalty_coupon_id = case when v_coupon_found then v_coupon.id else null end,
      loyalty_coupon_percent = v_coupon_percent,
      loyalty_coupon_discount_cents = v_coupon_discount,
      loyalty_bucks_applied_cents = v_bucks,
      loyalty_discount_cents = v_discount,
      loyalty_applied_at = pg_catalog.clock_timestamp()
  where id = v_booking.id
  returning * into v_booking;

  return pg_catalog.jsonb_build_object(
    'applied', true, 'couponDiscountCents', v_coupon_discount,
    'couponPercent', v_coupon_percent, 'bucksAppliedCents', v_bucks,
    'discountCents', v_discount, 'amountDueCents', v_booking.amount_due_cents
  );
end
$$;
revoke all on function public.apply_booking_loyalty(uuid, integer, text) from public, anon, authenticated, service_role;

create or replace function private.restore_booking_loyalty(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings%rowtype;
  v_account public.loyalty_accounts%rowtype;
begin
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found or v_booking.loyalty_applied_at is null or v_booking.loyalty_released_at is not null then
    return pg_catalog.jsonb_build_object('restored', false);
  end if;
  if v_booking.loyalty_bucks_applied_cents > 0 and not exists (
    select 1 from public.loyalty_ledger as ledger
    where ledger.booking_id = v_booking.id and ledger.kind = 'redemption_refund'
  ) then
    select * into v_account from public.loyalty_accounts
    where user_id = v_booking.passenger_id for update;
    if found then
      update public.loyalty_accounts
      set bucks_balance_cents = bucks_balance_cents + v_booking.loyalty_bucks_applied_cents,
          lifetime_redeemed_cents = greatest(0, lifetime_redeemed_cents - v_booking.loyalty_bucks_applied_cents),
          updated_at = pg_catalog.clock_timestamp()
      where user_id = v_booking.passenger_id
      returning * into v_account;
      insert into public.loyalty_ledger
        (user_id, booking_id, kind, amount_cents, balance_after_cents, note)
      values
        (v_booking.passenger_id, v_booking.id, 'redemption_refund',
         v_booking.loyalty_bucks_applied_cents, v_account.bucks_balance_cents,
         'Rewards returned after cancellation');
    end if;
  end if;
  update public.loyalty_coupon_redemptions
  set status = 'released', released_at = pg_catalog.clock_timestamp()
  where booking_id = v_booking.id and status = 'applied';
  update public.bookings
  set loyalty_released_at = pg_catalog.clock_timestamp()
  where id = v_booking.id;
  return pg_catalog.jsonb_build_object(
    'restored', true, 'bookingId', v_booking.id,
    'bucksReturnedCents', v_booking.loyalty_bucks_applied_cents
  );
end
$$;
revoke all on function private.restore_booking_loyalty(uuid) from public, anon, authenticated, service_role;

create or replace function private.release_booking_loyalty_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.restore_booking_loyalty(new.id);
  return new;
end
$$;
revoke all on function private.release_booking_loyalty_on_cancel() from public, anon, authenticated, service_role;

-- 4. Owner loyalty RPCs (service role only) ---------------------------------

create or replace function public.admin_get_loyalty(p_user_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_accounts jsonb;
  v_coupons jsonb;
  v_rider jsonb := null;
  v_rate integer := 500;
  v_full_name text;
  v_email text;
  v_account public.loyalty_accounts%rowtype;
  v_display text;
begin
  select earn_rate_bps into v_rate from private.loyalty_settings where singleton;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'userId', list.user_id, 'displayName', list.display_name, 'email', list.email,
    'bucksBalanceCents', list.bucks_balance_cents,
    'lifetimeEarnedCents', list.lifetime_earned_cents,
    'lifetimeRedeemedCents', list.lifetime_redeemed_cents,
    'updatedAt', list.updated_at
  ) order by list.updated_at desc), '[]'::jsonb)
  into v_accounts
  from (
    select account.user_id, account.bucks_balance_cents, account.lifetime_earned_cents,
      account.lifetime_redeemed_cents, account.updated_at,
      coalesce(nullif(pg_catalog.btrim(profile.full_name), ''),
        split_part(coalesce(users.email::text, 'Rider'), '@', 1), 'Rider') as display_name,
      users.email::text as email
    from public.loyalty_accounts as account
    join public.profiles as profile on profile.id = account.user_id
    left join auth.users as users on users.id = account.user_id
    order by account.updated_at desc
    limit 25
  ) as list;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', coupon.id, 'code', coupon.code, 'title', coupon.title,
    'riderId', coupon.rider_id,
    'riderName', nullif(pg_catalog.btrim(profile.full_name), ''),
    'percentOff', coupon.percent_off, 'maxDiscountCents', coupon.max_discount_cents,
    'minFareCents', coupon.min_fare_cents, 'expiresAt', coupon.expires_at,
    'status', coupon.status, 'createdAt', coupon.created_at,
    'redemptionCount', (
      select pg_catalog.count(*)::integer from public.loyalty_coupon_redemptions as redemption
      where redemption.coupon_id = coupon.id and redemption.status = 'applied'
    )
  ) order by coupon.created_at desc), '[]'::jsonb)
  into v_coupons
  from (
    select * from public.loyalty_coupons order by created_at desc limit 50
  ) as coupon
  left join public.profiles as profile on profile.id = coupon.rider_id;

  if p_user_id is not null then
    select profile.full_name, users.email::text
    into v_full_name, v_email
    from public.profiles as profile
    left join auth.users as users on users.id = profile.id
    where profile.id = p_user_id;
    if not found then
      raise exception using errcode = 'P0002', message = 'Account not found';
    end if;
    select * into v_account from public.loyalty_accounts where user_id = p_user_id;
    v_display := coalesce(nullif(pg_catalog.btrim(v_full_name), ''),
      split_part(coalesce(v_email, 'Rider'), '@', 1), 'Rider');
    v_rider := pg_catalog.jsonb_build_object(
      'userId', p_user_id, 'displayName', v_display, 'email', v_email,
      'bucksBalanceCents', coalesce(v_account.bucks_balance_cents, 0),
      'lifetimeEarnedCents', coalesce(v_account.lifetime_earned_cents, 0),
      'lifetimeRedeemedCents', coalesce(v_account.lifetime_redeemed_cents, 0),
      'ledger', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', entry.id, 'kind', entry.kind, 'amountCents', entry.amount_cents,
          'balanceAfterCents', entry.balance_after_cents, 'note', entry.note,
          'bookingId', entry.booking_id, 'createdAt', entry.created_at
        ) order by entry.created_at desc, entry.id desc)
        from (
          select * from public.loyalty_ledger
          where user_id = p_user_id
          order by created_at desc, id desc
          limit 50
        ) as entry
      ), '[]'::jsonb)
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'earnRateBps', coalesce(v_rate, 500),
    'accounts', v_accounts,
    'coupons', v_coupons,
    'rider', v_rider
  );
end
$$;
revoke all on function public.admin_get_loyalty(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_get_loyalty(uuid) to service_role;

create or replace function public.admin_grant_loyalty_bucks(
  p_user_id uuid,
  p_amount_cents integer,
  p_note text,
  p_created_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_account public.loyalty_accounts%rowtype;
  v_ledger public.loyalty_ledger%rowtype;
  v_kind text;
begin
  if p_user_id is null or p_amount_cents is null or p_amount_cents = 0
    or p_amount_cents < -100000 or p_amount_cents > 100000
    or v_note is null or pg_catalog.length(v_note) < 2 or pg_catalog.length(v_note) > 140
    or not exists (select 1 from public.profiles where id = p_user_id)
    or (p_created_by is not null and not exists (select 1 from public.profiles where id = p_created_by))
  then
    raise exception using errcode = '22023', message = 'Loyalty grant details are invalid';
  end if;
  insert into public.loyalty_accounts (user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  select * into v_account from public.loyalty_accounts where user_id = p_user_id for update;
  if v_account.bucks_balance_cents + p_amount_cents < 0 then
    raise exception using errcode = 'P0001', message = 'Steadlane Bucks balance is too low';
  end if;
  update public.loyalty_accounts
  set bucks_balance_cents = bucks_balance_cents + p_amount_cents,
      lifetime_earned_cents = lifetime_earned_cents + greatest(p_amount_cents, 0),
      updated_at = pg_catalog.clock_timestamp()
  where user_id = p_user_id
  returning * into v_account;
  v_kind := case when p_amount_cents > 0 then 'owner_grant' else 'owner_adjustment' end;
  insert into public.loyalty_ledger
    (user_id, kind, amount_cents, balance_after_cents, note, created_by)
  values
    (p_user_id, v_kind, p_amount_cents, v_account.bucks_balance_cents, v_note, p_created_by)
  returning * into v_ledger;
  return pg_catalog.jsonb_build_object(
    'userId', p_user_id,
    'bucksBalanceCents', v_account.bucks_balance_cents,
    'lifetimeEarnedCents', v_account.lifetime_earned_cents,
    'lifetimeRedeemedCents', v_account.lifetime_redeemed_cents,
    'ledgerEntry', pg_catalog.jsonb_build_object(
      'id', v_ledger.id, 'kind', v_ledger.kind, 'amountCents', v_ledger.amount_cents,
      'balanceAfterCents', v_ledger.balance_after_cents, 'note', v_ledger.note,
      'bookingId', v_ledger.booking_id, 'createdAt', v_ledger.created_at
    )
  );
end
$$;
revoke all on function public.admin_grant_loyalty_bucks(uuid, integer, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_loyalty_bucks(uuid, integer, text, uuid) to service_role;

create or replace function public.admin_set_loyalty_earn_rate(
  p_earn_rate_bps integer,
  p_updated_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_earn_rate_bps is null or p_earn_rate_bps not between 0 and 2500
    or (p_updated_by is not null and not exists (select 1 from public.profiles where id = p_updated_by))
  then
    raise exception using errcode = '22023', message = 'Loyalty earn rate is invalid';
  end if;
  update private.loyalty_settings
  set earn_rate_bps = p_earn_rate_bps, updated_by = p_updated_by,
      updated_at = pg_catalog.clock_timestamp()
  where singleton;
  return pg_catalog.jsonb_build_object('earnRateBps', p_earn_rate_bps);
end
$$;
revoke all on function public.admin_set_loyalty_earn_rate(integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_loyalty_earn_rate(integer, uuid) to service_role;

create or replace function public.admin_create_loyalty_coupon(
  p_rider_id uuid,
  p_title text,
  p_percent_off integer,
  p_max_discount_cents integer,
  p_min_fare_cents integer,
  p_expires_at timestamptz,
  p_code text,
  p_created_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(pg_catalog.btrim(coalesce(p_title, '')), '');
  v_min_fare integer := coalesce(p_min_fare_cents, 0);
  v_code text;
  v_coupon public.loyalty_coupons%rowtype;
  v_rider_name text;
begin
  if p_percent_off is null or p_percent_off not between 1 and 100
    or v_title is null or pg_catalog.length(v_title) < 2 or pg_catalog.length(v_title) > 80
    or (p_max_discount_cents is not null and p_max_discount_cents not between 50 and 500000)
    or v_min_fare not between 0 and 500000
    or (p_rider_id is not null and not exists (select 1 from public.profiles where id = p_rider_id))
    or (p_created_by is not null and not exists (select 1 from public.profiles where id = p_created_by))
  then
    raise exception using errcode = '22023', message = 'Coupon details are invalid';
  end if;
  if p_expires_at is not null and p_expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'Coupon expiry must be in the future';
  end if;
  if p_code is null or pg_catalog.btrim(p_code) = '' then
    v_code := 'STEADY-' || upper(substr(md5(pg_catalog.gen_random_uuid()::text), 1, 6));
  else
    v_code := upper(pg_catalog.btrim(p_code));
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{3,23}$' then
    raise exception using errcode = '22023', message = 'Coupon code is invalid';
  end if;
  begin
    insert into public.loyalty_coupons
      (code, rider_id, title, percent_off, max_discount_cents, min_fare_cents, expires_at, created_by)
    values
      (v_code, p_rider_id, v_title, p_percent_off, p_max_discount_cents, v_min_fare, p_expires_at, p_created_by)
    returning * into v_coupon;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'Coupon code is already in use';
  end;
  select full_name into v_rider_name from public.profiles where id = v_coupon.rider_id;
  return pg_catalog.jsonb_build_object(
    'id', v_coupon.id, 'code', v_coupon.code, 'title', v_coupon.title,
    'riderId', v_coupon.rider_id, 'riderName', nullif(pg_catalog.btrim(v_rider_name), ''),
    'percentOff', v_coupon.percent_off, 'maxDiscountCents', v_coupon.max_discount_cents,
    'minFareCents', v_coupon.min_fare_cents, 'expiresAt', v_coupon.expires_at,
    'status', v_coupon.status, 'createdAt', v_coupon.created_at,
    'redemptionCount', 0
  );
end
$$;
revoke all on function public.admin_create_loyalty_coupon(uuid, text, integer, integer, integer, timestamptz, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_create_loyalty_coupon(uuid, text, integer, integer, integer, timestamptz, text, uuid) to service_role;

create or replace function public.admin_revoke_loyalty_coupon(
  p_coupon_id uuid,
  p_revoked_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revoked boolean := false;
begin
  if p_coupon_id is null
    or (p_revoked_by is not null and not exists (select 1 from public.profiles where id = p_revoked_by))
  then
    raise exception using errcode = '22023', message = 'Coupon details are invalid';
  end if;
  update public.loyalty_coupons
  set status = 'revoked', revoked_at = pg_catalog.clock_timestamp()
  where id = p_coupon_id and status = 'active';
  v_revoked := found;
  return pg_catalog.jsonb_build_object('revoked', v_revoked, 'couponId', p_coupon_id);
end
$$;
revoke all on function public.admin_revoke_loyalty_coupon(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_revoke_loyalty_coupon(uuid, uuid) to service_role;

-- 5. Booking payment paths charged at the discounted amount due --------------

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
  if v_booking.amount_due_cents not between 100 and 500000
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
    v_booking.id, v_user_id, v_attempt_number, v_booking.amount_due_cents,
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
    or v_attempt.amount_cents <> v_booking.amount_due_cents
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


create or replace function private.choose_ride_hold() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status='pending' and new.status='assigned' and new.extra_time_v1 and new.recurring_series_id is null
     and new.payment_method='card' and new.payment_status='authorized' then
    new.incremental_hold := coalesce((select a.status='authorized' and a.amount_cents=(new.fare_total_cents - new.loyalty_discount_cents)
      and least(a.incremental_until,a.authorization_expires_at) >
        greatest(new.pickup_at,clock_timestamp()) + interval '12 hours' + new.duration_minutes * interval '1 minute'
      and a.incremental_until is not null from private.booking_payment_attempts a
      where a.booking_id=new.id order by attempt_number desc limit 1),false);
  end if;
  return new;
end $$;

revoke all on function private.choose_ride_hold() from public, anon, authenticated, service_role;

create or replace function public.prepare_standard_booking_capture(p_booking_id uuid)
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
    or v_attempt.amount_cents <> v_booking.amount_due_cents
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

revoke all on function public.prepare_standard_booking_capture(uuid) from public, anon, authenticated, service_role;

create or replace function public.prepare_booking_capture(p_booking_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bookings%rowtype;
begin
  select * into b from public.bookings where id=p_booking_id for update;
  if b.incremental_hold then
    return jsonb_build_object('should_capture',false,'payment_status',b.payment_status);
  end if;
  return public.prepare_standard_booking_capture(p_booking_id);
end $$;

revoke all on function public.prepare_booking_capture(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_capture(uuid) to service_role;

create or replace function public.ride_hold(p_action text,p_booking uuid default null,p_intent text default null,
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
  if b.status='completed' then target:=b.amount_due_cents+b.extra_time_cents;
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

revoke all on function public.ride_hold(text, uuid, text, integer, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.ride_hold(text, uuid, text, integer, timestamptz) to service_role;

create or replace function private.reconcile_ride_refund() returns trigger language plpgsql security definer set search_path='' as $$
declare paid_back integer; expected integer;
begin
  select a.amount_refunded_cents,c.refund_cents into paid_back,expected
    from private.ride_cancellations c join private.booking_payment_attempts a on a.id=c.attempt_id
    where c.booking_id=new.id and a.status in ('partially_refunded','refunded');
  if found then
    update private.ride_cancellations set outcome=case when paid_back=expected then 'refunded' else 'review' end where booking_id=new.id;
    if paid_back=expected then
      new.payment_status:=case when paid_back=(new.fare_total_cents - new.loyalty_discount_cents) then 'refunded' else 'partially_refunded' end;
    end if;
  end if;
  return new;
end $$;

revoke all on function private.reconcile_ride_refund() from public, anon, authenticated, service_role;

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
    'amountCents', v_booking.amount_due_cents,
    'backupMethodId', v_booking.backup_payment_method_id,
    'stripeCustomerId', v_customer,
    'stripePaymentMethodId', v_method.stripe_payment_method_id,
    'brand', v_method.brand, 'last4', v_method.last4
  );
end
$$;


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
      if v_booking.amount_due_cents not between 100 and 500000 then
        raise exception using errcode = 'P0001', message = 'Stored fare is not payable';
      end if;
      insert into public.rider_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
      select * into v_wallet from public.rider_wallets where user_id = v_uid for update;
      v_available := v_wallet.balance_cents - v_wallet.held_cents;
      if v_available < v_booking.amount_due_cents then
        raise exception using errcode = 'P0001', message = 'Wallet balance is too low for this ride';
      end if;
      update public.rider_wallets
      set held_cents = held_cents + v_booking.amount_due_cents, updated_at = pg_catalog.clock_timestamp()
      where user_id = v_uid;
      insert into private.wallet_holds (booking_id, user_id, amount_cents, captured_cents, status)
      values (v_booking.id, v_uid, v_booking.amount_due_cents, 0, 'held')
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
  if v_booking.amount_due_cents not between 100 and 500000 then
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
  values (v_uid, 'ride', p_booking_id, p_provider, v_booking.amount_due_cents, v_code)
  returning * into v_direct;
  return pg_catalog.jsonb_build_object(
    'paymentId', v_direct.id, 'receiptCode', v_direct.receipt_code,
    'amountCents', v_direct.amount_cents, 'provider', v_direct.provider,
    'status', v_direct.status, 'providerOrderId', v_direct.provider_order_id,
    'paymentLink', v_direct.payment_link
  );
end
$$;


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
    or v_booking.amount_due_cents <> p_amount_cents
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
  v_account public.loyalty_accounts%rowtype;
  v_earn_rate integer;
  v_earn integer;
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
      v_cut := round(v_booking.amount_due_cents * coalesce(v_rate, 1500) / 10000.0)::integer;
      if v_cut > 0 and not exists (
        select 1 from public.driver_ledger dl
        where dl.booking_id = v_booking.id and dl.entry_type = 'cash_commission'
      ) then
        insert into public.driver_ledger
          (driver_id, booking_id, entry_type, amount_cents, fare_cents, commission_rate_bps, description)
        values
          (v_uid, v_booking.id, 'cash_commission', -v_cut, v_booking.amount_due_cents,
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
        values (v_booking.id, v_direct.id, 'capture', v_booking.amount_due_cents)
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
    -- Steadlane Bucks reward: a percentage of the fare paid with rewards applied.
    select earn_rate_bps into v_earn_rate from private.loyalty_settings where singleton;
    v_earn := (v_booking.amount_due_cents * coalesce(v_earn_rate, 500)) / 10000;
    if v_earn >= 1 and not exists (
      select 1 from public.loyalty_ledger as ledger
      where ledger.booking_id = v_booking.id and ledger.kind = 'ride_reward'
    ) then
      insert into public.loyalty_accounts (user_id) values (v_booking.passenger_id)
      on conflict (user_id) do nothing;
      select * into v_account from public.loyalty_accounts
      where user_id = v_booking.passenger_id for update;
      update public.loyalty_accounts
      set bucks_balance_cents = bucks_balance_cents + v_earn,
          lifetime_earned_cents = lifetime_earned_cents + v_earn,
          updated_at = pg_catalog.clock_timestamp()
      where user_id = v_booking.passenger_id
      returning * into v_account;
      insert into public.loyalty_ledger
        (user_id, booking_id, kind, amount_cents, balance_after_cents, note)
      values
        (v_booking.passenger_id, v_booking.id, 'ride_reward', v_earn,
         v_account.bucks_balance_cents, 'Steadlane Bucks earned on ride');
    end if;
    select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
  end if;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;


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
    when b.status = 'driver_en_route' then b.amount_due_cents / 2
    else b.amount_due_cents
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
      or a.amount_cents <> b.amount_due_cents or a.stripe_payment_intent_id is null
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
    if not found or v_hold.amount_cents <> b.amount_due_cents then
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


-- 5b. Cash backup card lifecycle. A rider cannot remove a backup card while
--     it backs an active cash ride. Driver acceptance re-checks that the
--     stored backup card still belongs to the rider and is not expired.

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
  if exists (
    select 1 from public.bookings as booking
    where booking.passenger_id = v_uid
      and booking.payment_method = 'cash'
      and booking.backup_payment_method_id = p_method_id
      and booking.status in ('pending', 'assigned', 'driver_en_route', 'arrived', 'in_progress')
  ) then
    raise exception using errcode = 'P0001', message = 'Backup card is in use by an active cash ride';
  end if;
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
      and exists (
        select 1 from public.rider_payment_methods as method
        where method.id = v_booking.backup_payment_method_id
          and method.user_id = v_booking.passenger_id
          and method.removed_at is null
          and (method.exp_year > extract(year from current_date)::integer
            or (method.exp_year = extract(year from current_date)::integer
              and method.exp_month >= extract(month from current_date)::integer))
      )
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
          and attempt.amount_cents = (new.fare_total_cents - new.loyalty_discount_cents)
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
      if new.payment_status <> 'due_on_arrival' or new.backup_payment_method_id is null or not exists (
        select 1 from public.rider_payment_methods as method
        where method.id = new.backup_payment_method_id
          and method.user_id = new.passenger_id
          and method.removed_at is null
          and (method.exp_year > extract(year from current_date)::integer
            or (method.exp_year = extract(year from current_date)::integer
              and method.exp_month >= extract(month from current_date)::integer))
      ) then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method = 'wallet' then
      if new.payment_status <> 'authorized' or not exists (
        select 1 from private.wallet_holds as hold
        where hold.booking_id = new.id and hold.status = 'held'
          and hold.amount_cents = (new.fare_total_cents - new.loyalty_discount_cents)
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


drop function if exists public.create_booking_with_dispatch(uuid, uuid, text, uuid);

create or replace function public.create_booking_with_dispatch(
  p_quote_id uuid,
  p_idempotency_key uuid,
  p_payment_method text,
  p_requested_driver_id uuid default null,
  p_loyalty_bucks_cents integer default 0,
  p_coupon_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_created jsonb;
  v_booking jsonb;
  v_payment jsonb;
  v_dispatch jsonb;
  v_booking_id uuid;
begin
  perform private.require_live_ride_feature('booking');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_requested_driver_id = v_user_id then
    raise exception using errcode = '22023', message = 'Drivers cannot request themselves';
  end if;
  if (p_loyalty_bucks_cents is not null
      and (p_loyalty_bucks_cents < 0 or p_loyalty_bucks_cents > 500000))
    or (p_coupon_code is not null
      and (pg_catalog.length(pg_catalog.btrim(p_coupon_code)) < 1
        or pg_catalog.length(p_coupon_code) > 32))
  then
    raise exception using errcode = '22023', message = 'Loyalty details are invalid';
  end if;
  v_created := public.create_booking_from_quote(p_quote_id, p_idempotency_key);
  if v_created is null or not (v_created ? 'id') then
    raise exception using errcode = 'P0001', message = 'Booking service returned an invalid request';
  end if;
  v_booking_id := (v_created ->> 'id')::uuid;
  if v_created ->> 'status' <> 'pending' then
    return pg_catalog.jsonb_build_object('booking', v_created);
  end if;

  -- Apply Steadlane Bucks and a coupon once, before the payment method holds funds.
  if (v_created ->> 'payment_method') is null
    and (coalesce(p_loyalty_bucks_cents, 0) > 0
      or nullif(pg_catalog.btrim(coalesce(p_coupon_code, '')), '') is not null)
  then
    perform public.apply_booking_loyalty(
      v_booking_id,
      coalesce(p_loyalty_bucks_cents, 0),
      nullif(pg_catalog.btrim(p_coupon_code), '')
    );
  end if;

  v_payment := public.set_booking_payment_method(array[v_booking_id], p_payment_method);
  if v_payment is null or pg_catalog.jsonb_typeof(v_payment -> 'bookings') <> 'array'
    or pg_catalog.jsonb_array_length(v_payment -> 'bookings') <> 1
  then
    raise exception using errcode = 'P0001', message = 'Payment method could not be saved';
  end if;
  v_booking := v_payment -> 'bookings' -> 0;
  v_dispatch := public.initialize_booking_dispatch(v_booking_id, p_requested_driver_id);
  return pg_catalog.jsonb_build_object('booking', v_dispatch -> 'booking');
end;
$function$;

revoke all on function public.create_booking_with_dispatch(uuid, uuid, text, uuid, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.create_booking_with_dispatch(uuid, uuid, text, uuid, integer, text) to authenticated;

-- 6. Restore rewards when a pending ride is cancelled (including auto-cancel
--    by dispatch when no drivers remain). Accepted-ride cancellations forfeit
--    applied rewards.

create trigger bookings_release_loyalty_on_cancel
  after update of status on public.bookings
  for each row
  when (old.status = 'pending' and new.status = 'cancelled')
  execute function private.release_booking_loyalty_on_cancel();

commit;
