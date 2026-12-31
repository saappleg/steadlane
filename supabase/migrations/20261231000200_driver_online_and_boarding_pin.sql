begin;

-- Rider choice is immutable after booking creation. Existing bookings remain opt-out.
alter table public.bookings add column boarding_pin_required boolean not null default false;
grant select (boarding_pin_required) on public.bookings to authenticated;

alter function public.create_booking_with_dispatch(uuid, uuid, text, uuid, integer, text) set schema private;
alter function private.create_booking_with_dispatch(uuid, uuid, text, uuid, integer, text)
  rename to create_booking_with_dispatch_internal;
revoke all on function private.create_booking_with_dispatch_internal(uuid, uuid, text, uuid, integer, text)
  from public, anon, authenticated, service_role;

create function public.create_booking_with_dispatch(
  p_quote_id uuid, p_idempotency_key uuid, p_payment_method text,
  p_requested_driver_id uuid default null, p_loyalty_bucks_cents integer default 0,
  p_coupon_code text default null, p_boarding_pin_required boolean default false,
  p_boarding_pin_token text default null, p_boarding_pin_sealed text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.bookings%rowtype;
  v_result jsonb;
  v_booking_id uuid;
  v_pin record;
begin
  if v_uid is null or p_boarding_pin_required is null or p_idempotency_key is null then
    raise exception using errcode = '22023', message = 'Booking options are invalid';
  end if;
  if (p_boarding_pin_required and (p_boarding_pin_token is null or p_boarding_pin_token !~ '^[A-Za-z0-9_-]{43}$'
      or p_boarding_pin_sealed is null or p_boarding_pin_sealed !~ '^[A-Za-z0-9_-]{46}$'))
    or (not p_boarding_pin_required and (p_boarding_pin_token is not null or p_boarding_pin_sealed is not null)) then
    raise exception using errcode = '22023', message = 'Boarding code options are invalid';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || p_idempotency_key::text, 0));
  select * into v_existing from public.bookings
    where passenger_id = v_uid and idempotency_key = p_idempotency_key for update;
  if found and v_existing.boarding_pin_required is distinct from p_boarding_pin_required then
    raise exception using errcode = '23505', message = 'Idempotency key was used with different boarding options';
  end if;
  if v_existing.id is not null and p_boarding_pin_required then
    select * into v_pin from private.booking_boarding_pins where booking_id = v_existing.id;
    if not found or v_pin.pin_digest is distinct from private.boarding_pin_digest(v_pin.pin_salt, p_boarding_pin_token) then
      raise exception using errcode = '23505', message = 'Idempotency key was used with different boarding options';
    end if;
  end if;
  v_result := private.create_booking_with_dispatch_internal(p_quote_id, p_idempotency_key,
    p_payment_method, p_requested_driver_id, p_loyalty_bucks_cents, p_coupon_code);
  v_booking_id := (v_result -> 'booking' ->> 'id')::uuid;
  if v_existing.id is null then
    update public.bookings set boarding_pin_required = p_boarding_pin_required where id = v_booking_id;
    if p_boarding_pin_required then
      insert into private.booking_boarding_pins(booking_id, pin_salt, pin_digest, sealed_pin)
        select v_booking_id, salt, private.boarding_pin_digest(salt, p_boarding_pin_token), p_boarding_pin_sealed
        from (select pg_catalog.gen_random_uuid() as salt) as generated;
    end if;
  end if;
  return pg_catalog.jsonb_set(v_result, '{booking,boarding_pin_required}',
    pg_catalog.to_jsonb(p_boarding_pin_required));
end;
$$;
revoke all on function public.create_booking_with_dispatch(uuid, uuid, text, uuid, integer, text, boolean, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.create_booking_with_dispatch(uuid, uuid, text, uuid, integer, text, boolean, text, text)
  to authenticated;

-- Presence is an explicit, expiring opt-in. Existing drivers start offline.
create table private.driver_presence (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  online_until timestamptz not null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.driver_presence enable row level security;
revoke all on private.driver_presence from public, anon, authenticated, service_role;

create function private.driver_is_online(p_driver_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.driver_presence
    where driver_id = p_driver_id and online_until > pg_catalog.now());
$$;
revoke all on function private.driver_is_online(uuid) from public, anon, authenticated, service_role;

create function public.get_driver_online()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid and role = 'driver') then
    raise exception using errcode = '42501', message = 'Driver role required';
  end if;
  return pg_catalog.jsonb_build_object('online', private.driver_is_online(v_uid));
end;
$$;

create function public.set_driver_online(p_online boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid and role = 'driver' for share) then
    raise exception using errcode = '42501', message = 'Driver role required';
  end if;
  if p_online is null then
    raise exception using errcode = '22023', message = 'Online state is required';
  end if;
  if p_online and exists (select 1 from private.solo_payment_mode where singleton and live and driver_id is distinct from v_uid) then
    raise exception using errcode = '42501', message = 'Only the solo driver may go online';
  end if;
  insert into private.driver_presence(driver_id, online_until, updated_at)
  values (v_uid, case when p_online then pg_catalog.clock_timestamp() + interval '5 minutes'
    else pg_catalog.clock_timestamp() end, pg_catalog.clock_timestamp())
  on conflict (driver_id) do update
    set online_until = excluded.online_until, updated_at = excluded.updated_at;
  return pg_catalog.jsonb_build_object('online', p_online);
end;
$$;
revoke all on function public.get_driver_online(), public.set_driver_online(boolean) from public, anon, authenticated, service_role;
grant execute on function public.get_driver_online(), public.set_driver_online(boolean) to authenticated;

-- Preserve all existing schedule and overlap checks.
alter function private.driver_available_for_booking(uuid, uuid) rename to driver_available_for_booking_schedule;
create function private.driver_available_for_booking(p_booking_id uuid, p_driver_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.driver_is_online(p_driver_id)
    and private.driver_available_for_booking_schedule(p_booking_id, p_driver_id);
$$;
revoke all on function private.driver_available_for_booking(uuid, uuid) from public, anon, authenticated, service_role;

-- Hide an outstanding offer from the queue while the driver is offline.
create or replace function public.is_current_booking_dispatch_candidate(p_booking_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
    and private.live_ride_feature_enabled('booking')
    and private.driver_is_online(auth.uid())
    and exists (
      select 1 from public.bookings as booking
      join public.profiles as driver on driver.id = auth.uid() and driver.role = 'driver'
      join private.booking_dispatch_candidates as candidate
        on candidate.booking_id = booking.id and candidate.driver_id = driver.id and candidate.state = 'offered'
      where booking.id = p_booking_id and booking.status = 'pending'
    );
$$;
revoke all on function public.is_current_booking_dispatch_candidate(uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_current_booking_dispatch_candidate(uuid) to authenticated;

-- Serialize assignment with opt-out, including assignments outside the normal RPC.
create function private.guard_driver_online_assignment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_until timestamptz;
begin
  if old.status = 'pending' and new.status = 'assigned' then
    select online_until into v_until from private.driver_presence
      where driver_id = new.assigned_driver_id for share;
    if v_until is null or v_until <= pg_catalog.clock_timestamp() then
      raise exception using errcode = 'P0001', message = 'Driver is offline';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_driver_online_assignment() from public, anon, authenticated, service_role;
create trigger bookings_require_online_driver
  before update of status on public.bookings
  for each row execute function private.guard_driver_online_assignment();

-- The PIN never lives on bookings, whose rows can be read by the assigned driver.
create table private.booking_boarding_pins (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  pin_salt uuid not null,
  pin_digest bytea not null check (pg_catalog.octet_length(pin_digest) = 32),
  sealed_pin text not null check (sealed_pin ~ '^[A-Za-z0-9_-]{46}$'),
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  locked_until timestamptz,
  verified_at timestamptz,
  verified_driver_id uuid references public.profiles(id),
  check ((verified_at is null) = (verified_driver_id is null))
);
alter table private.booking_boarding_pins enable row level security;
revoke all on private.booking_boarding_pins from public, anon, authenticated, service_role;

create function private.boarding_pin_digest(p_salt uuid, p_token text)
returns bytea language sql immutable strict security definer set search_path = ''
as $$
  select pg_catalog.sha256(pg_catalog.convert_to(p_salt::text || p_token, 'UTF8'));
$$;
revoke all on function private.boarding_pin_digest(uuid, text) from public, anon, authenticated, service_role;

create function public.get_rider_boarding_pin(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_pin text;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select pins.sealed_pin into v_pin from private.booking_boarding_pins pins
    join public.bookings booking on booking.id = pins.booking_id
    where booking.id = p_booking_id and booking.passenger_id = auth.uid()
      and booking.boarding_pin_required
      and booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress');
  if not found then
    raise exception using errcode = '42501', message = 'Rider boarding code unavailable';
  end if;
  return pg_catalog.jsonb_build_object('sealedPin', v_pin);
end;
$$;
revoke all on function public.get_rider_boarding_pin(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_rider_boarding_pin(uuid) to authenticated;

-- Retain the complete payment-aware lifecycle implementation as an internal function.
alter function public.update_booking_lifecycle(uuid, text) set schema private;
alter function private.update_booking_lifecycle(uuid, text) rename to update_booking_lifecycle_internal;
revoke all on function private.update_booking_lifecycle_internal(uuid, text) from public, anon, authenticated, service_role;

create function public.update_booking_lifecycle(p_booking_id uuid, p_status text, p_pin_token text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_pin private.booking_boarding_pins%rowtype;
  v_attempts integer;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select * into v_booking from public.bookings
    where id = p_booking_id and assigned_driver_id = v_uid for update;
  if not found or not exists (select 1 from public.profiles where id = v_uid and role = 'driver') then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;
  if p_status = 'in_progress' and v_booking.status = 'arrived' and v_booking.boarding_pin_required then
    select * into v_pin from private.booking_boarding_pins where booking_id = p_booking_id for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'Boarding code unavailable';
    end if;
    if v_pin.locked_until is not null and v_pin.locked_until > v_now then
      return pg_catalog.jsonb_build_object('pinVerified', false, 'attemptsRemaining', 0,
        'retryAfterSeconds', greatest(1, ceil(extract(epoch from v_pin.locked_until - v_now))::integer));
    end if;
    if p_pin_token is null or p_pin_token !~ '^[A-Za-z0-9_-]{43}$'
      or private.boarding_pin_digest(v_pin.pin_salt, p_pin_token) is distinct from v_pin.pin_digest then
      v_attempts := case when v_pin.locked_until is not null and v_pin.locked_until <= v_now
        then 1 else least(5, v_pin.failed_attempts + 1) end;
      update private.booking_boarding_pins set failed_attempts = v_attempts,
        locked_until = case when v_attempts >= 5 then v_now + interval '15 minutes' else null end
        where booking_id = p_booking_id;
      -- Return instead of raising so failed attempts commit.
      return pg_catalog.jsonb_build_object('pinVerified', false, 'attemptsRemaining', 5 - v_attempts,
        'retryAfterSeconds', case when v_attempts >= 5 then 900 else 0 end);
    end if;
    update private.booking_boarding_pins set verified_at = v_now, verified_driver_id = v_uid,
      failed_attempts = 0, locked_until = null where booking_id = p_booking_id;
  end if;
  return private.update_booking_lifecycle_internal(p_booking_id, p_status);
end;
$$;
revoke all on function public.update_booking_lifecycle(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_lifecycle(uuid, text, text) to authenticated;

-- Prevent a second status-changing RPC from bypassing the verified start.
create function private.guard_boarding_pin_transition()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.status = 'arrived' and new.status = 'in_progress' and new.boarding_pin_required and not exists (
    select 1 from private.booking_boarding_pins
    where booking_id = new.id and verified_at is not null and verified_driver_id = new.assigned_driver_id
  ) then
    raise exception using errcode = 'P0001', message = 'Boarding code verification required';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_boarding_pin_transition() from public, anon, authenticated, service_role;
create trigger bookings_require_boarding_pin before update of status on public.bookings
  for each row execute function private.guard_boarding_pin_transition();

commit;
