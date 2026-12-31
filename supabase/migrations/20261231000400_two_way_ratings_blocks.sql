begin;

create table private.driver_rider_feedback (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  driver_id uuid not null references public.profiles(id) on delete cascade,
  passenger_id uuid not null references public.profiles(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (comment is null or pg_catalog.length(pg_catalog.btrim(comment)) between 1 and 1000),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (driver_id <> passenger_id)
);
alter table private.driver_rider_feedback enable row level security;
revoke all on private.driver_rider_feedback from public, anon, authenticated, service_role;

-- A pair is excluded from future matches if either participant requested a block.
-- The requester is retained privately for audit and is never returned to the other participant.
create table private.driver_rider_blocks (
  driver_id uuid not null references public.profiles(id) on delete cascade,
  passenger_id uuid not null references public.profiles(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  source_booking_id uuid references public.bookings(id) on delete set null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (driver_id, passenger_id, requested_by),
  check (driver_id <> passenger_id and requested_by in (driver_id, passenger_id))
);
alter table private.driver_rider_blocks enable row level security;
revoke all on private.driver_rider_blocks from public, anon, authenticated, service_role;

create function private.driver_rider_pair_key(p_driver_id uuid, p_passenger_id uuid)
returns bigint language sql immutable strict security definer set search_path = ''
as $$ select pg_catalog.hashtextextended(p_driver_id::text || ':' || p_passenger_id::text, 0); $$;
revoke all on function private.driver_rider_pair_key(uuid, uuid) from public, anon, authenticated, service_role;

create function private.driver_rider_blocked(p_driver_id uuid, p_passenger_id uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$ select exists (select 1 from private.driver_rider_blocks
  where driver_id = p_driver_id and passenger_id = p_passenger_id); $$;
revoke all on function private.driver_rider_blocked(uuid, uuid) from public, anon, authenticated, service_role;

alter function private.driver_available_for_booking(uuid, uuid) rename to driver_available_for_booking_presence;
create function private.driver_available_for_booking(p_booking_id uuid, p_driver_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.driver_available_for_booking_presence(p_booking_id, p_driver_id)
    and exists (select 1 from public.bookings as booking where booking.id = p_booking_id
      and not private.driver_rider_blocked(p_driver_id, booking.passenger_id));
$$;
revoke all on function private.driver_available_for_booking(uuid, uuid) from public, anon, authenticated, service_role;

-- Serialize blocking and assignment for the same pair, including direct assignment paths.
create function private.guard_driver_rider_block()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.assigned_driver_id is not null and
    (tg_op = 'INSERT' or old.assigned_driver_id is distinct from new.assigned_driver_id or
      old.passenger_id is distinct from new.passenger_id or
      (old.status = 'pending' and new.status = 'assigned')) then
    perform pg_catalog.pg_advisory_xact_lock(private.driver_rider_pair_key(new.assigned_driver_id, new.passenger_id));
    if private.driver_rider_blocked(new.assigned_driver_id, new.passenger_id) then
      raise exception using errcode = 'P0001', message = 'This ride is unavailable';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_driver_rider_block() from public, anon, authenticated, service_role;
create trigger bookings_require_unblocked_pair before insert or update of assigned_driver_id, status, passenger_id on public.bookings
  for each row execute function private.guard_driver_rider_block();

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
        and not private.driver_rider_blocked(driver.id, booking.passenger_id)
    );
$$;
revoke all on function public.is_current_booking_dispatch_candidate(uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_current_booking_dispatch_candidate(uuid) to authenticated;

create function public.submit_driver_rider_rating(p_booking_id uuid, p_stars smallint, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_passenger uuid;
  v_created timestamptz;
  v_comment text := nullif(pg_catalog.btrim(p_comment), '');
begin
  perform private.require_live_ride_feature('driver_feedback');
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid and role = 'driver') then
    raise exception using errcode = '42501', message = 'Driver access required';
  end if;
  if p_booking_id is null or p_stars is null or p_stars not between 1 and 5
    or (v_comment is not null and (pg_catalog.length(v_comment) > 1000 or
      pg_catalog.translate(v_comment, pg_catalog.chr(9) || pg_catalog.chr(10), '') ~ '[[:cntrl:]]')) then
    raise exception using errcode = '22023', message = 'Rating details are invalid';
  end if;
  select passenger_id into v_passenger from public.bookings
    where id = p_booking_id and assigned_driver_id = v_uid and status = 'completed' and passenger_id <> v_uid;
  if not found then raise exception using errcode = '42501', message = 'Completed ride not found'; end if;
  insert into private.driver_rider_feedback(booking_id, driver_id, passenger_id, stars, comment)
    values (p_booking_id, v_uid, v_passenger, p_stars, v_comment) returning created_at into v_created;
  return pg_catalog.jsonb_build_object('rating', pg_catalog.jsonb_build_object('stars', p_stars, 'createdAt', v_created));
exception when unique_violation then
  raise exception using errcode = 'P0001', message = 'This completed ride already has a rating';
end;
$$;
revoke all on function public.submit_driver_rider_rating(uuid, smallint, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_driver_rider_rating(uuid, smallint, text) to authenticated;

create function public.get_driver_rider_rating(p_booking_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_rating jsonb;
begin
  perform private.require_live_ride_feature('driver_feedback');
  if v_uid is null or not exists (select 1 from public.profiles where id = v_uid and role = 'driver')
    or not exists (select 1 from public.bookings where id = p_booking_id and assigned_driver_id = v_uid and status = 'completed') then
    raise exception using errcode = '42501', message = 'Completed ride not found';
  end if;
  select pg_catalog.jsonb_build_object('stars', stars, 'createdAt', created_at) into v_rating
    from private.driver_rider_feedback where booking_id = p_booking_id and driver_id = v_uid;
  return pg_catalog.jsonb_build_object('rating', v_rating);
end;
$$;
revoke all on function public.get_driver_rider_rating(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_driver_rider_rating(uuid) to authenticated;

create function public.block_ride_participant(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_driver uuid; v_passenger uuid;
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select assigned_driver_id, passenger_id into v_driver, v_passenger from public.bookings
    where id = p_booking_id and status = 'completed' and (passenger_id = v_uid or assigned_driver_id = v_uid);
  if not found or v_driver is null or v_driver = v_passenger then
    raise exception using errcode = '42501', message = 'Completed ride not found';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(private.driver_rider_pair_key(v_driver, v_passenger));
  insert into private.driver_rider_blocks(driver_id, passenger_id, requested_by, source_booking_id)
    values (v_driver, v_passenger, v_uid, p_booking_id) on conflict do nothing;
  return pg_catalog.jsonb_build_object('blocked', true);
end;
$$;
revoke all on function public.block_ride_participant(uuid) from public, anon, authenticated, service_role;
grant execute on function public.block_ride_participant(uuid) to authenticated;

commit;
