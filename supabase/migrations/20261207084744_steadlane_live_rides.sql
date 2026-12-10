-- Steadlane live ride backend foundation.
-- Every feature remains database-disabled until an owner explicitly changes
-- the private feature row and the matching Worker environment switch.

begin;

-- Production has a legacy authenticated lifecycle RPC that updates ride_status,
-- outside the status triggers below. The current app uses update_booking_lifecycle.
-- Revoke the unused API path when it exists; clean local databases may not have it.
do $revoke_legacy_lifecycle$
begin
  if pg_catalog.to_regprocedure('public.advance_booking_ride_status(uuid,text)') is not null then
    execute 'revoke all on function public.advance_booking_ride_status(uuid, text) from public, anon, authenticated, service_role';
  end if;
end;
$revoke_legacy_lifecycle$;

create table private.live_ride_feature_flags (
  singleton boolean primary key default true check (singleton),
  booking_enabled boolean not null default false,
  payments_enabled boolean not null default false,
  lifecycle_enabled boolean not null default false,
  tracking_enabled boolean not null default false,
  earnings_enabled boolean not null default false,
  support_enabled boolean not null default false
);

revoke all on table private.live_ride_feature_flags from public, anon, authenticated, service_role;
alter table private.live_ride_feature_flags enable row level security;
insert into private.live_ride_feature_flags (singleton)
values (true)
on conflict (singleton) do nothing;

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
      else false
    end
    from private.live_ride_feature_flags as flags
    where flags.singleton
  ), false);
$function$;

create or replace function private.require_live_ride_feature(p_feature text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not private.live_ride_feature_enabled(p_feature) then
    raise exception using errcode = 'P0001', message = 'Feature is disabled';
  end if;
end;
$function$;

revoke all on function private.live_ride_feature_enabled(text) from public, anon, authenticated, service_role;
revoke all on function private.require_live_ride_feature(text) from public, anon, authenticated, service_role;

-- Keep authenticated clients from calling the original card RPCs while the
-- Worker payment switch is off. The private implementations retain their
-- existing ownership and validation; signed webhooks use separate RPCs.
alter function public.set_booking_payment_method(uuid[], text) set schema private;
revoke all on function private.set_booking_payment_method(uuid[], text) from public, anon, authenticated, service_role;
create or replace function public.set_booking_payment_method(
  p_booking_ids uuid[],
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_payment_method = 'card' then
    perform private.require_live_ride_feature('payments');
  end if;
  return private.set_booking_payment_method(p_booking_ids, p_payment_method);
end;
$function$;
revoke all on function public.set_booking_payment_method(uuid[], text) from public, anon, authenticated, service_role;
grant execute on function public.set_booking_payment_method(uuid[], text) to authenticated;

alter function public.prepare_booking_checkout(uuid) set schema private;
revoke all on function private.prepare_booking_checkout(uuid) from public, anon, authenticated, service_role;
create or replace function public.prepare_booking_checkout(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.require_live_ride_feature('payments');
  return private.prepare_booking_checkout(p_booking_id);
end;
$function$;
revoke all on function public.prepare_booking_checkout(uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_checkout(uuid) to authenticated;

alter table public.bookings
  add column driver_en_route_at timestamptz,
  add column arrived_at timestamptz,
  add column in_progress_at timestamptz,
  add column completed_at timestamptz;

alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings
  add constraint bookings_status_check check (
    status in (
      'pending',
      'assigned',
      'driver_en_route',
      'arrived',
      'in_progress',
      'completed',
      'cancelled'
    )
  );

alter table public.bookings drop constraint if exists bookings_driver_status_check;
alter table public.bookings
  add constraint bookings_driver_status_check check (
    (status in ('assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed')
      and assigned_driver_id is not null and assigned_at is not null)
    or (status in ('pending', 'cancelled')
      and assigned_driver_id is null and assigned_at is null)
  );

alter table public.bookings drop constraint if exists bookings_cancelled_at_check;
alter table public.bookings
  add constraint bookings_cancelled_at_check check (
    (status = 'cancelled' and cancelled_at is not null)
    or (status <> 'cancelled' and cancelled_at is null)
  );

alter table public.bookings
  add constraint bookings_lifecycle_timestamps_check check (
    (status in ('pending', 'cancelled')
      and driver_en_route_at is null and arrived_at is null
      and in_progress_at is null and completed_at is null)
    or (status = 'assigned'
      and driver_en_route_at is null and arrived_at is null
      and in_progress_at is null and completed_at is null)
    or (status = 'driver_en_route'
      and driver_en_route_at is not null and arrived_at is null
      and in_progress_at is null and completed_at is null)
    or (status = 'arrived'
      and driver_en_route_at is not null and arrived_at is not null
      and in_progress_at is null and completed_at is null)
    or (status = 'in_progress'
      and driver_en_route_at is not null and arrived_at is not null
      and in_progress_at is not null and completed_at is null)
    or (status = 'completed'
      and driver_en_route_at is not null and arrived_at is not null
      and in_progress_at is not null and completed_at is not null)
  ),
  add constraint bookings_lifecycle_timestamp_order_check check (
    (driver_en_route_at is null or driver_en_route_at >= assigned_at)
    and (arrived_at is null or arrived_at >= driver_en_route_at)
    and (in_progress_at is null or in_progress_at >= arrived_at)
    and (completed_at is null or completed_at >= in_progress_at)
  );

create table public.booking_activity (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type = 'status_changed'),
  status text not null check (status in (
    'pending', 'assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed', 'cancelled'
  )),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index booking_activity_booking_created_idx
  on public.booking_activity (booking_id, created_at desc);
alter table public.booking_activity enable row level security;
revoke all on table public.booking_activity from public, anon, authenticated, service_role;
grant select on table public.booking_activity to authenticated;

create policy booking_activity_select_participants
  on public.booking_activity
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.bookings as booking
      where booking.id = booking_activity.booking_id
        and ((select auth.uid()) = booking.passenger_id
          or (select auth.uid()) = booking.assigned_driver_id)
    )
  );

create table public.booking_live_locations (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  recorded_at timestamptz not null,
  received_at timestamptz not null default pg_catalog.clock_timestamp(),
  eta_distance_meters double precision,
  eta_duration_seconds integer,
  eta_updated_at timestamptz,
  eta_refresh_claimed_at timestamptz,
  constraint booking_live_location_eta_check check (
    (eta_distance_meters is null and eta_duration_seconds is null and eta_updated_at is null)
    or (eta_distance_meters > 0 and eta_distance_meters <= 4023360
      and eta_duration_seconds between 1 and 86400 and eta_updated_at is not null)
  )
);

alter table public.booking_live_locations enable row level security;
revoke all on table public.booking_live_locations from public, anon, authenticated, service_role;

create policy booking_live_locations_select_participants
  on public.booking_live_locations
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.bookings as booking
      where booking.id = booking_live_locations.booking_id
        and booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
        and ((select auth.uid()) = booking.passenger_id
          or (select auth.uid()) = booking.assigned_driver_id)
    )
  );

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'steadlane-expired-live-location-cleanup',
  '* * * * *',
  $cleanup$
    delete from public.booking_live_locations
    where recorded_at < pg_catalog.clock_timestamp() - interval '30 seconds';
  $cleanup$
);

create table public.booking_support_tickets (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  category text not null check (category in ('safety', 'ride', 'payment', 'account', 'other')),
  message text not null check (pg_catalog.length(pg_catalog.btrim(message)) between 1 and 2000),
  status text not null default 'new' check (status in ('new', 'in_review', 'resolved')),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index booking_support_tickets_user_created_idx
  on public.booking_support_tickets (user_id, created_at desc);
create index booking_support_tickets_booking_created_idx
  on public.booking_support_tickets (booking_id, created_at desc);
alter table public.booking_support_tickets enable row level security;
revoke all on table public.booking_support_tickets from public, anon, authenticated, service_role;
grant select on table public.booking_support_tickets to authenticated;

create policy booking_support_tickets_select_reporter
  on public.booking_support_tickets
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function private.guard_booking_feature_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    perform private.require_live_ride_feature('booking');
    return new;
  end if;

  if old.payment_method is distinct from new.payment_method then
    perform private.require_live_ride_feature('booking');
  end if;

  if old.status is distinct from new.status then
    if old.status = 'pending' and new.status = 'assigned' then
      perform private.require_live_ride_feature('booking');
    elsif old.status = 'pending' and new.status = 'cancelled' then
      -- Preserve the existing passenger-owned, pending-only cancellation path.
      null;
    else
      perform private.require_live_ride_feature('lifecycle');
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_booking_feature_gate() from public, anon, authenticated, service_role;
create trigger bookings_gate_new_rows
  before insert on public.bookings
  for each row execute function private.guard_booking_feature_gate();
create trigger bookings_gate_status_changes
  before update of status on public.bookings
  for each row execute function private.guard_booking_feature_gate();
create trigger bookings_gate_payment_method_changes
  before update of payment_method on public.bookings
  for each row execute function private.guard_booking_feature_gate();

create or replace function private.guard_driver_response_feature_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.require_live_ride_feature('booking');
  if new.decision = 'accept' and exists (
    select 1
    from public.bookings as booking
    where booking.id = new.booking_id
      and booking.passenger_id = new.driver_id
  ) then
    raise exception using errcode = 'P0001', message = 'Drivers cannot accept their own ride requests';
  end if;
  return new;
end;
$function$;

revoke all on function private.guard_driver_response_feature_gate() from public, anon, authenticated, service_role;
create trigger driver_responses_gate_insert
  before insert on public.driver_responses
  for each row execute function private.guard_driver_response_feature_gate();

create or replace function private.prevent_driver_overlapping_rides()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.status = 'pending' and new.status = 'assigned' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.assigned_driver_id::text, 0)
    );

    if exists (
      select 1
      from public.bookings as assigned
      where assigned.id <> new.id
        and assigned.assigned_driver_id = new.assigned_driver_id
        and assigned.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
        and assigned.pickup_at < new.pickup_at + pg_catalog.make_interval(secs => new.duration_seconds)
        and assigned.pickup_at + pg_catalog.make_interval(secs => assigned.duration_seconds) > new.pickup_at
    ) then
      raise exception using errcode = 'P0001', message = 'Driver has an overlapping active ride';
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function private.prevent_driver_overlapping_rides() from public, anon, authenticated, service_role;
create trigger bookings_prevent_driver_overlap
  before update of status on public.bookings
  for each row execute function private.prevent_driver_overlapping_rides();

create or replace function private.apply_booking_lifecycle_timestamps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if old.status is distinct from new.status then
    if new.status = 'driver_en_route' then new.driver_en_route_at := v_now; end if;
    if new.status = 'arrived' then new.arrived_at := v_now; end if;
    if new.status = 'in_progress' then new.in_progress_at := v_now; end if;
    if new.status = 'completed' then new.completed_at := v_now; end if;
  end if;
  return new;
end;
$function$;

revoke all on function private.apply_booking_lifecycle_timestamps() from public, anon, authenticated, service_role;
create trigger bookings_apply_lifecycle_timestamps
  before update of status on public.bookings
  for each row execute function private.apply_booking_lifecycle_timestamps();

create or replace function private.record_booking_activity_and_clear_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    insert into public.booking_activity (booking_id, actor_id, event_type, status)
    values (new.id, auth.uid(), 'status_changed', new.status);
    return new;
  end if;

  if old.status is distinct from new.status then
    insert into public.booking_activity (booking_id, actor_id, event_type, status)
    values (new.id, auth.uid(), 'status_changed', new.status);

    if new.status in ('completed', 'cancelled') then
      delete from public.booking_live_locations as location
      where location.booking_id = new.id;
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function private.record_booking_activity_and_clear_location() from public, anon, authenticated, service_role;
create trigger bookings_record_activity_and_clear_location
  after update of status on public.bookings
  for each row execute function private.record_booking_activity_and_clear_location();
create trigger bookings_record_initial_activity
  after insert on public.bookings
  for each row execute function private.record_booking_activity_and_clear_location();

create or replace function public.update_booking_lifecycle(
  p_booking_id uuid,
  p_status text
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
  set status = p_status
  where booking.id = p_booking_id
  returning * into v_booking;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;

revoke all on function public.update_booking_lifecycle(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_lifecycle(uuid, text) to authenticated;

create or replace function public.update_booking_location(
  p_booking_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_recorded_at timestamptz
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
  v_existing public.booking_live_locations%rowtype;
  v_location public.booking_live_locations%rowtype;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  perform private.require_live_ride_feature('tracking');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_recorded_at is null
    or p_latitude is null or p_latitude not between -90 and 90
    or p_longitude is null or p_longitude not between -180 and 180
  then
    raise exception using errcode = '22023', message = 'Driver location is invalid';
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
  if not found or v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress') then
    raise exception using errcode = '42501', message = 'Active assigned ride not found';
  end if;

  select location.* into v_existing
  from public.booking_live_locations as location
  where location.booking_id = p_booking_id
  for update;
  v_now := pg_catalog.clock_timestamp();
  if p_recorded_at < v_now - interval '30 seconds'
    or p_recorded_at > v_now + interval '5 seconds'
  then
    raise exception using errcode = 'P0001', message = 'Driver location point is stale';
  end if;
  if found then
    if p_recorded_at <= v_existing.recorded_at then
      raise exception using errcode = 'P0001', message = 'Driver location point is stale';
    end if;
    if v_existing.received_at > v_now - interval '5 seconds' then
      raise exception using errcode = 'P0001', message = 'Driver location updates are limited to one every five seconds';
    end if;

    update public.booking_live_locations as location
    set driver_id = v_user_id,
        latitude = p_latitude,
        longitude = p_longitude,
        recorded_at = p_recorded_at,
        received_at = v_now
    where location.booking_id = p_booking_id
    returning * into v_location;
  else
    insert into public.booking_live_locations (
      booking_id, driver_id, latitude, longitude, recorded_at, received_at
    ) values (
      p_booking_id, v_user_id, p_latitude, p_longitude, p_recorded_at, v_now
    ) returning * into v_location;
  end if;

  return pg_catalog.jsonb_build_object(
    'location', pg_catalog.jsonb_build_object(
      'latitude', v_location.latitude,
      'longitude', v_location.longitude,
      'recordedAt', v_location.recorded_at
    )
  );
end;
$function$;

revoke all on function public.update_booking_location(uuid, double precision, double precision, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_location(uuid, double precision, double precision, timestamptz) to authenticated;

create or replace function public.get_booking_tracking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_location public.booking_live_locations%rowtype;
  v_refresh_due boolean := false;
  v_claimed_at timestamptz;
  v_driver_name text;
  v_activity jsonb := '[]'::jsonb;
  v_waypoints jsonb := '[]'::jsonb;
begin
  perform private.require_live_ride_feature('tracking');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null then
    raise exception using errcode = '22023', message = 'Ride request ID is invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
    and ((booking.passenger_id = v_user_id) or (booking.assigned_driver_id = v_user_id))
  limit 1;
  if not found then
    raise exception using errcode = '42501', message = 'Ride request not found';
  end if;

  if v_booking.assigned_driver_id is not null
    and v_booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
  then
    select profile.driver_directory_display_name into v_driver_name
    from public.profiles as profile
    where profile.id = v_booking.assigned_driver_id
      and profile.role = 'driver'
      and profile.driver_directory_visible
      and profile.driver_directory_display_name is not null;
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', activity.id,
        'type', activity.event_type,
        'status', activity.status,
        'createdAt', activity.created_at
      ) order by activity.created_at desc
    ), '[]'::jsonb
  ) into v_activity
  from (
    select event.*
    from public.booking_activity as event
    where event.booking_id = p_booking_id
      and event.event_type = 'status_changed'
    order by event.created_at desc
    limit 50
  ) as activity;

  if v_booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress') then
    delete from public.booking_live_locations as location
    where location.booking_id = p_booking_id
      and location.recorded_at < pg_catalog.clock_timestamp() - interval '30 seconds';

    update public.booking_live_locations as location
    set eta_refresh_claimed_at = pg_catalog.clock_timestamp()
    where location.booking_id = p_booking_id
      and location.recorded_at >= pg_catalog.clock_timestamp() - interval '30 seconds'
      and (location.eta_refresh_claimed_at is null
        or location.eta_refresh_claimed_at <= pg_catalog.clock_timestamp() - interval '30 seconds')
    returning location.eta_refresh_claimed_at into v_claimed_at;
    v_refresh_due := found;

    select location.* into v_location
    from public.booking_live_locations as location
    where location.booking_id = p_booking_id;

    if found then
      v_waypoints := pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('latitude', v_location.latitude, 'longitude', v_location.longitude)
      ) || coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'latitude', (stop.value ->> 'latitude')::double precision,
            'longitude', (stop.value ->> 'longitude')::double precision
          ) order by stop.ordinality
        )
        from pg_catalog.jsonb_array_elements(v_booking.stops) with ordinality as stop(value, ordinality)
      ), '[]'::jsonb) || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'latitude', v_booking.destination_latitude,
          'longitude', v_booking.destination_longitude
        )
      );
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'tracking', pg_catalog.jsonb_build_object(
      'bookingId', v_booking.id,
      'status', v_booking.status,
      'pickupAt', v_booking.pickup_at,
      'driverName', v_driver_name,
      'location', case when v_location.booking_id is null then null else pg_catalog.jsonb_build_object(
        'latitude', v_location.latitude,
        'longitude', v_location.longitude,
        'recordedAt', v_location.recorded_at
      ) end,
      'distanceMeters', v_location.eta_distance_meters,
      'etaSeconds', v_location.eta_duration_seconds,
      'etaUpdatedAt', v_location.eta_updated_at,
      'activity', v_activity
    ),
    'etaRefreshDue', v_refresh_due,
    'etaClaimedAt', v_claimed_at,
    'routePoints', v_waypoints
  );
end;
$function$;

revoke all on function public.get_booking_tracking(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_booking_tracking(uuid) to authenticated;

create or replace function public.clear_booking_location(p_booking_id uuid)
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
  perform private.require_live_ride_feature('tracking');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null then
    raise exception using errcode = '22023', message = 'Ride request ID is invalid';
  end if;
  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id and booking.assigned_driver_id = v_user_id
  for update;
  if not found or v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed') then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;

  delete from public.booking_live_locations as location
  where location.booking_id = p_booking_id and location.driver_id = v_user_id;
  return pg_catalog.jsonb_build_object('location', null);
end;
$function$;

revoke all on function public.clear_booking_location(uuid) from public, anon, authenticated, service_role;
grant execute on function public.clear_booking_location(uuid) to authenticated;

create or replace function public.record_booking_eta(
  p_booking_id uuid,
  p_recorded_at timestamptz,
  p_claimed_at timestamptz,
  p_distance_meters double precision,
  p_eta_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_recorded boolean := false;
begin
  perform private.require_live_ride_feature('tracking');
  if p_booking_id is null or p_recorded_at is null or p_claimed_at is null
    or p_distance_meters is null or p_distance_meters <= 0 or p_distance_meters > 4023360
    or p_eta_seconds is null or p_eta_seconds < 1 or p_eta_seconds > 86400
  then
    raise exception using errcode = '22023', message = 'Route estimate is invalid';
  end if;

  update public.booking_live_locations as location
  set eta_distance_meters = p_distance_meters,
      eta_duration_seconds = p_eta_seconds,
      eta_updated_at = pg_catalog.clock_timestamp()
  from public.bookings as booking
  where location.booking_id = p_booking_id
    and booking.id = location.booking_id
    and booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
    and location.recorded_at = p_recorded_at
    and location.eta_refresh_claimed_at = p_claimed_at;
  v_recorded := found;
  return pg_catalog.jsonb_build_object('recorded', v_recorded);
end;
$function$;

revoke all on function public.record_booking_eta(uuid, timestamptz, timestamptz, double precision, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_booking_eta(uuid, timestamptz, timestamptz, double precision, integer) to service_role;

create or replace function public.create_booking_support_ticket(
  p_booking_id uuid,
  p_category text,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_ticket public.booking_support_tickets%rowtype;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if (p_booking_id is not null and not exists (
      select 1 from public.bookings as booking
      where booking.id = p_booking_id
        and (booking.passenger_id = v_user_id or booking.assigned_driver_id = v_user_id)
    )) then
    raise exception using errcode = '42501', message = 'Ride request not found';
  end if;
  if p_category not in ('safety', 'ride', 'payment', 'account', 'other')
    or p_category is null
    or p_message is null
    or pg_catalog.length(pg_catalog.btrim(p_message)) not between 1 and 2000
  then
    raise exception using errcode = '22023', message = 'Support request details are invalid';
  end if;

  insert into public.booking_support_tickets (booking_id, user_id, category, message)
  values (p_booking_id, v_user_id, p_category, pg_catalog.btrim(p_message))
  returning * into v_ticket;
  return pg_catalog.jsonb_build_object(
    'id', v_ticket.id,
    'bookingId', v_ticket.booking_id,
    'category', v_ticket.category,
    'message', v_ticket.message,
    'status', v_ticket.status,
    'createdAt', v_ticket.created_at
  );
end;
$function$;

revoke all on function public.create_booking_support_ticket(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_booking_support_ticket(uuid, text, text) to authenticated;

create or replace function public.list_booking_support_tickets(p_booking_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_tickets jsonb;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is not null and not exists (
    select 1 from public.bookings as booking
    where booking.id = p_booking_id
      and (booking.passenger_id = v_user_id or booking.assigned_driver_id = v_user_id)
  ) then
    raise exception using errcode = '42501', message = 'Ride request not found';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', ticket.id,
        'bookingId', ticket.booking_id,
        'category', ticket.category,
        'message', ticket.message,
        'status', ticket.status,
        'createdAt', ticket.created_at
      ) order by ticket.created_at desc
    ), '[]'::jsonb
  ) into v_tickets
  from (
    select support_ticket.*
    from public.booking_support_tickets as support_ticket
    where support_ticket.user_id = v_user_id
      and (p_booking_id is null or support_ticket.booking_id = p_booking_id)
    order by support_ticket.created_at desc
    limit 50
  ) as ticket;
  return pg_catalog.jsonb_build_object('tickets', v_tickets);
end;
$function$;

revoke all on function public.list_booking_support_tickets(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_booking_support_tickets(uuid) to authenticated;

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

  select pg_catalog.count(*)::bigint,
         coalesce(pg_catalog.sum(booking.fare_total_cents), 0)::bigint
  into v_count, v_gross_cents
  from public.bookings as booking
  where booking.assigned_driver_id = v_user_id
    and booking.status = 'completed';

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'bookingId', completed.id,
        'completedAt', completed.completed_at,
        'grossFareCents', completed.fare_total_cents,
        'pickupLabel', completed.pickup_label,
        'destinationLabel', completed.destination_label,
        'currency', completed.currency,
        'paymentStatus', completed.payment_status,
        'provisional', completed.provisional
      ) order by completed.completed_at desc
    ), '[]'::jsonb
  ) into v_activity
  from (
    select booking.id, booking.completed_at, booking.fare_total_cents,
           booking.pickup_label, booking.destination_label,
           booking.currency, booking.payment_status, booking.provisional
    from public.bookings as booking
    where booking.assigned_driver_id = v_user_id
      and booking.status = 'completed'
    order by booking.completed_at desc
    limit 100
  ) as completed;

  return pg_catalog.jsonb_build_object(
    'summary', pg_catalog.jsonb_build_object(
      'currency', 'USD',
      'completedRideCount', v_count,
      'grossCompletedFareCents', v_gross_cents,
      'provisional', true,
      'description', 'Gross completed provisional fares; not net earnings or a payout.'
    ),
    'activity', v_activity
  );
end;
$function$;

revoke all on function public.get_driver_earnings() from public, anon, authenticated, service_role;
grant execute on function public.get_driver_earnings() to authenticated;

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
  perform private.require_live_ride_feature('booking');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role <> 'driver' then raise exception using errcode = 'P0001', message = 'Driver role required'; end if;

  select booking.* into v_booking
  from public.bookings as booking where booking.id = p_booking_id for update;
  if not found or v_booking.assigned_driver_id <> v_user_id
    or v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed')
  then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;
  if v_booking.payment_method not in ('cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other') then
    raise exception using errcode = 'P0001', message = 'Ride is not paid on arrival';
  end if;
  if v_booking.payment_status = 'received' then
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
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
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;

revoke all on function public.mark_booking_payment_received(uuid) from public, anon, authenticated, service_role;
grant execute on function public.mark_booking_payment_received(uuid) to authenticated;

-- Customer-mode RPC definitions retain the original ownership checks.
-- Driver profiles may use customer booking and payment flows without gaining access to another user's rows.

create or replace function public.create_booking_from_quote(
  p_quote_id uuid,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_full_name text;
  v_phone text;
  v_quote public.ride_quotes%rowtype;
  v_booking public.bookings%rowtype;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  select profile.role, profile.full_name, profile.phone
  into v_role, v_full_name, v_phone
  from public.profiles as profile
  where profile.id = v_user_id;

  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;

  if p_quote_id is null or p_idempotency_key is null then
    raise exception using errcode = '22023', message = 'Quote and idempotency key are required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key::text, 0)
  );

  select booking.*
  into v_booking
  from public.bookings as booking
  where booking.passenger_id = v_user_id
    and booking.idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_booking.source_quote_id <> p_quote_id then
      raise exception using errcode = '23505', message = 'Idempotency key was used for a different quote';
    end if;
    return pg_catalog.to_jsonb(v_booking);
  end if;

  select quote.*
  into v_quote
  from public.ride_quotes as quote
  where quote.id = p_quote_id
    and quote.passenger_id = v_user_id
  for update;

  if not found then
    raise exception using errcode = '42501', message = 'Quote not found';
  end if;

  -- Recheck the idempotency key after acquiring the quote row lock before
  -- creating the booking.
  select booking.*
  into v_booking
  from public.bookings as booking
  where booking.passenger_id = v_user_id
    and booking.idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_booking.source_quote_id <> p_quote_id then
      raise exception using errcode = '23505', message = 'Idempotency key was used for a different quote';
    end if;
    return pg_catalog.to_jsonb(v_booking);
  end if;

  if v_quote.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'Quote has expired';
  end if;
  if v_quote.consumed_at is not null then
    raise exception using errcode = 'P0001', message = 'Quote has already been used';
  end if;
  if not v_quote.bookable
    or v_quote.fare_total_cents is null
    or v_quote.fare_stop_cents is null
    or (v_quote.stop_count > 0 and v_quote.fare_stop_cents = 0)
  then
    raise exception using errcode = 'P0001', message = 'Stop pricing is required before booking';
  end if;
  if v_quote.pickup_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = '22023', message = 'Pickup time has passed';
  end if;
  if v_full_name is null or v_phone is null then
    raise exception using errcode = 'P0001', message = 'Passenger contact details are required';
  end if;

  insert into public.bookings (
    passenger_id,
    source_quote_id,
    idempotency_key,
    pickup_label,
    pickup_latitude,
    pickup_longitude,
    destination_label,
    destination_latitude,
    destination_longitude,
    stops,
    stop_count,
    pickup_at,
    passenger_count,
    distance_meters,
    duration_seconds,
    distance_miles,
    duration_minutes,
    route_geometry,
    fare_base_cents,
    fare_distance_cents,
    fare_duration_cents,
    fare_minimum_adjustment_cents,
    fare_booking_fee_cents,
    fare_stop_cents,
    fare_known_subtotal_cents,
    fare_total_cents,
    currency,
    pricing_version,
    provisional
  ) values (
    v_user_id,
    v_quote.id,
    p_idempotency_key,
    v_quote.pickup_label,
    v_quote.pickup_latitude,
    v_quote.pickup_longitude,
    v_quote.destination_label,
    v_quote.destination_latitude,
    v_quote.destination_longitude,
    v_quote.stops,
    v_quote.stop_count,
    v_quote.pickup_at,
    v_quote.passenger_count,
    v_quote.distance_meters,
    v_quote.duration_seconds,
    v_quote.distance_miles,
    v_quote.duration_minutes,
    v_quote.route_geometry,
    v_quote.fare_base_cents,
    v_quote.fare_distance_cents,
    v_quote.fare_duration_cents,
    v_quote.fare_minimum_adjustment_cents,
    v_quote.fare_booking_fee_cents,
    v_quote.fare_stop_cents,
    v_quote.fare_known_subtotal_cents,
    v_quote.fare_total_cents,
    v_quote.currency,
    v_quote.pricing_version,
    v_quote.provisional
  ) returning * into v_booking;

  insert into public.booking_contacts (
    booking_id,
    passenger_id,
    passenger_name,
    passenger_phone
  ) values (
    v_booking.id,
    v_user_id,
    v_full_name,
    v_phone
  );

  update public.ride_quotes
  set consumed_at = pg_catalog.clock_timestamp()
  where id = v_quote.id;

  return pg_catalog.to_jsonb(v_booking);
end;
$function$;

create or replace function public.create_recurring_bookings_from_quote(
  p_quote_id uuid,
  p_idempotency_key uuid,
  p_weekdays smallint[],
  p_start_date date,
  p_end_date date,
  p_pickup_time time without time zone
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_full_name text;
  v_phone text;
  v_today date;
  v_weekday_count integer;
  v_date date;
  v_local_pickup timestamp without time zone;
  v_pickup_at timestamptz;
  v_occurrence_count integer := 0;
  v_quote public.ride_quotes%rowtype;
  v_series public.booking_series%rowtype;
  v_booking public.bookings%rowtype;
  v_booking_list jsonb;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  select profile.role, profile.full_name, profile.phone
  into v_role, v_full_name, v_phone
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_quote_id is null or p_idempotency_key is null then
    raise exception using errcode = '22023', message = 'Quote and idempotency key are required';
  end if;
  if p_weekdays is null
    or pg_catalog.cardinality(p_weekdays) not between 1 and 7
    or not (p_weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[])
    or p_start_date is null
    or p_end_date is null
    or p_pickup_time is null
  then
    raise exception using errcode = '22023', message = 'Weekly schedule fields are invalid';
  end if;
  select pg_catalog.count(distinct selected.day_number)::integer
  into v_weekday_count
  from pg_catalog.unnest(p_weekdays) as selected(day_number);
  if v_weekday_count <> pg_catalog.cardinality(p_weekdays) then
    raise exception using errcode = '22023', message = 'Weekdays must not be repeated';
  end if;
  select pg_catalog.array_agg(selected.day_number order by selected.day_number)
  into p_weekdays
  from pg_catalog.unnest(p_weekdays) as selected(day_number);
  if p_end_date < p_start_date or p_end_date - p_start_date >= 90 then
    raise exception using errcode = '22023', message = 'Weekly schedule cannot cover more than 90 inclusive calendar days';
  end if;

  v_today := (pg_catalog.now() at time zone 'America/New_York')::date;
  if p_start_date < v_today or p_end_date > v_today + 89 then
    raise exception using errcode = '22023', message = 'Weekly schedule dates must be within the next 90 days';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key::text, 0)
  );

  select series.* into v_series
  from public.booking_series as series
  where series.passenger_id = v_user_id
    and series.idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_series.source_quote_id <> p_quote_id
      or v_series.weekdays <> p_weekdays
      or v_series.start_date <> p_start_date
      or v_series.end_date <> p_end_date
      or v_series.pickup_time <> p_pickup_time
    then
      raise exception using errcode = '23505', message = 'Idempotency key was used for a different recurring schedule';
    end if;
    select coalesce(
      pg_catalog.jsonb_agg(pg_catalog.to_jsonb(booking) order by booking.pickup_at),
      '[]'::jsonb
    ) into v_booking_list
    from public.bookings as booking
    where booking.recurring_series_id = v_series.id
      and booking.passenger_id = v_user_id;
    return pg_catalog.jsonb_build_object(
      'series', pg_catalog.to_jsonb(v_series),
      'bookings', v_booking_list
    );
  end if;

  select quote.* into v_quote
  from public.ride_quotes as quote
  where quote.id = p_quote_id
    and quote.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Quote not found';
  end if;
  if v_quote.expires_at <= pg_catalog.clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'Quote has expired';
  end if;
  if v_quote.consumed_at is not null then
    raise exception using errcode = 'P0001', message = 'Quote has already been used';
  end if;
  if not v_quote.bookable
    or v_quote.fare_total_cents is null
    or v_quote.fare_stop_cents is null
    or (v_quote.stop_count > 0 and v_quote.fare_stop_cents = 0)
  then
    raise exception using errcode = 'P0001', message = 'Stop pricing is required before booking';
  end if;
  if v_full_name is null or v_phone is null then
    raise exception using errcode = 'P0001', message = 'Passenger contact details are required';
  end if;

  insert into public.booking_series (
    passenger_id,
    source_quote_id,
    idempotency_key,
    weekdays,
    start_date,
    end_date,
    pickup_time,
    time_zone
  ) values (
    v_user_id,
    v_quote.id,
    p_idempotency_key,
    p_weekdays,
    p_start_date,
    p_end_date,
    p_pickup_time,
    'America/New_York'
  ) returning * into v_series;

  for v_date in
    select days.local_date::date
    from pg_catalog.generate_series(
      p_start_date::timestamp without time zone,
      p_end_date::timestamp without time zone,
      interval '1 day'
    ) as days(local_date)
    where extract(isodow from days.local_date)::smallint = any(p_weekdays)
    order by days.local_date
  loop
    v_local_pickup := v_date + p_pickup_time;
    v_pickup_at := v_local_pickup at time zone 'America/New_York';
    if (v_pickup_at at time zone 'America/New_York') <> v_local_pickup then
      raise exception using errcode = '22023', message = 'Pickup time does not exist in America/New_York on a selected date';
    end if;
    if (v_pickup_at - interval '1 hour') at time zone 'America/New_York' = v_local_pickup
      or (v_pickup_at + interval '1 hour') at time zone 'America/New_York' = v_local_pickup
    then
      raise exception using errcode = '22023', message = 'Pickup time is ambiguous in America/New_York on a selected date';
    end if;
    if v_pickup_at <= pg_catalog.clock_timestamp() then
      raise exception using errcode = '22023', message = 'Every recurring pickup must be in the future';
    end if;

    insert into public.bookings (
      passenger_id,
      source_quote_id,
      recurring_series_id,
      idempotency_key,
      pickup_label,
      pickup_latitude,
      pickup_longitude,
      destination_label,
      destination_latitude,
      destination_longitude,
      stops,
      stop_count,
      pickup_at,
      passenger_count,
      distance_meters,
      duration_seconds,
      distance_miles,
      duration_minutes,
      route_geometry,
      fare_base_cents,
      fare_distance_cents,
      fare_duration_cents,
      fare_minimum_adjustment_cents,
      fare_booking_fee_cents,
      fare_stop_cents,
      fare_known_subtotal_cents,
      fare_total_cents,
      currency,
      pricing_version,
      provisional
    ) values (
      v_user_id,
      v_quote.id,
      v_series.id,
      pg_catalog.gen_random_uuid(),
      v_quote.pickup_label,
      v_quote.pickup_latitude,
      v_quote.pickup_longitude,
      v_quote.destination_label,
      v_quote.destination_latitude,
      v_quote.destination_longitude,
      v_quote.stops,
      v_quote.stop_count,
      v_pickup_at,
      v_quote.passenger_count,
      v_quote.distance_meters,
      v_quote.duration_seconds,
      v_quote.distance_miles,
      v_quote.duration_minutes,
      v_quote.route_geometry,
      v_quote.fare_base_cents,
      v_quote.fare_distance_cents,
      v_quote.fare_duration_cents,
      v_quote.fare_minimum_adjustment_cents,
      v_quote.fare_booking_fee_cents,
      v_quote.fare_stop_cents,
      v_quote.fare_known_subtotal_cents,
      v_quote.fare_total_cents,
      v_quote.currency,
      v_quote.pricing_version,
      v_quote.provisional
    ) returning * into v_booking;

    insert into public.booking_contacts (
      booking_id,
      passenger_id,
      passenger_name,
      passenger_phone
    ) values (
      v_booking.id,
      v_user_id,
      v_full_name,
      v_phone
    );
    v_occurrence_count := v_occurrence_count + 1;
  end loop;

  if v_occurrence_count = 0 then
    raise exception using errcode = '22023', message = 'The date range contains none of the selected weekdays';
  end if;

  update public.ride_quotes
  set consumed_at = pg_catalog.clock_timestamp()
  where id = v_quote.id;

  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(booking) order by booking.pickup_at),
    '[]'::jsonb
  ) into v_booking_list
  from public.bookings as booking
  where booking.recurring_series_id = v_series.id
    and booking.passenger_id = v_user_id;

  return pg_catalog.jsonb_build_object(
    'series', pg_catalog.to_jsonb(v_series),
    'bookings', v_booking_list
  );
end;
$function$;

create or replace function public.cancel_booking(p_booking_id uuid)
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
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
    and booking.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;

  if v_booking.status = 'cancelled' then
    return pg_catalog.to_jsonb(v_booking);
  end if;
  if v_booking.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
  end if;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = pg_catalog.clock_timestamp()
  where id = p_booking_id
  returning * into v_booking;

  return pg_catalog.to_jsonb(v_booking);
end;
$function$;

create or replace function public.cancel_recurring_booking_series(p_series_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_series public.booking_series%rowtype;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_series_id is null then
    raise exception using errcode = '22023', message = 'Recurring series ID is required';
  end if;

  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;

  select series.* into v_series
  from public.booking_series as series
  where series.id = p_series_id
    and series.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Recurring series not found';
  end if;
  if v_series.status = 'cancelled' then
    return pg_catalog.to_jsonb(v_series);
  end if;

  update public.booking_series
  set status = 'cancelled',
      cancelled_at = pg_catalog.clock_timestamp()
  where id = p_series_id
  returning * into v_series;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = pg_catalog.clock_timestamp()
  where recurring_series_id = p_series_id
    and passenger_id = v_user_id
    and status = 'pending';

  return pg_catalog.to_jsonb(v_series);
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


alter table public.booking_activity
  drop constraint if exists booking_activity_event_type_check,
  add constraint booking_activity_event_type_check
    check (event_type in ('status_changed', 'dispatch_updated')),
  add column detail text check (detail is null or pg_catalog.length(detail) <= 240);

create or replace function public.create_booking_with_dispatch(
  p_quote_id uuid,
  p_idempotency_key uuid,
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
  v_created := public.create_booking_from_quote(p_quote_id, p_idempotency_key);
  if v_created is null or not (v_created ? 'id') then
    raise exception using errcode = 'P0001', message = 'Booking service returned an invalid request';
  end if;
  v_booking_id := (v_created ->> 'id')::uuid;
  if v_created ->> 'status' <> 'pending' then
    return pg_catalog.jsonb_build_object('booking', v_created);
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
revoke all on function public.create_booking_with_dispatch(uuid, uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.create_booking_with_dispatch(uuid, uuid, text, uuid) to authenticated;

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
revoke all on function public.create_recurring_bookings_with_dispatch(uuid, uuid, smallint[], date, date, time without time zone, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.create_recurring_bookings_with_dispatch(uuid, uuid, smallint[], date, date, time without time zone, text, uuid) to authenticated;

revoke execute on function public.create_booking_from_quote(uuid, uuid) from authenticated;
revoke execute on function public.create_recurring_bookings_from_quote(uuid, uuid, smallint[], date, date, time without time zone) from authenticated;
revoke execute on function public.set_booking_payment_method(uuid[], text) from authenticated;


create table private.booking_payment_releases (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'released', 'needs_review')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default pg_catalog.clock_timestamp(),
  claim_token uuid,
  locked_until timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  released_at timestamptz,
  check ((status = 'processing' and claim_token is not null and locked_until is not null)
    or (status <> 'processing' and claim_token is null and locked_until is null)),
  check ((status = 'released' and released_at is not null)
    or (status <> 'released' and released_at is null))
);
create index booking_payment_releases_retry_idx
  on private.booking_payment_releases (next_attempt_at, created_at)
  where status = 'pending';
alter table private.booking_payment_releases enable row level security;
revoke all on table private.booking_payment_releases from public, anon, authenticated, service_role;

create or replace function private.queue_booking_card_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.status = 'pending' and new.status = 'cancelled'
    and new.payment_method = 'card'
    and new.payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required')
  then
    insert into private.booking_payment_releases (booking_id)
    values (new.id)
    on conflict (booking_id) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function private.queue_booking_card_release() from public, anon, authenticated, service_role;
create trigger bookings_queue_card_release
  after update of status on public.bookings
  for each row execute function private.queue_booking_card_release();

create or replace function public.claim_pending_booking_payment_releases(
  p_booking_ids uuid[] default null,
  p_limit integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_release record;
  v_token uuid;
  v_payments jsonb;
  v_releases jsonb := '[]'::jsonb;
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 25));
begin
  if p_booking_ids is not null and (pg_catalog.cardinality(p_booking_ids) > 100
    or exists (select 1 from pg_catalog.unnest(p_booking_ids) as item(id) where item.id is null))
  then
    raise exception using errcode = '22023', message = 'Payment release booking list is invalid';
  end if;
  for v_release in
    select release.id, release.booking_id
    from private.booking_payment_releases as release
    join public.bookings as booking on booking.id = release.booking_id and booking.status = 'cancelled'
    where (p_booking_ids is null or release.booking_id = any(p_booking_ids))
      and (release.status = 'pending' and release.next_attempt_at <= pg_catalog.clock_timestamp()
        or release.status = 'processing' and release.locked_until <= pg_catalog.clock_timestamp())
    order by release.next_attempt_at, release.created_at
    limit v_limit
    for update of release skip locked
  loop
    v_token := pg_catalog.gen_random_uuid();
    update private.booking_payment_releases as release
    set status = 'processing',
        attempt_count = release.attempt_count + 1,
        claim_token = v_token,
        locked_until = pg_catalog.clock_timestamp() + interval '3 minutes'
    where release.id = v_release.id;
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'paymentAttemptId', attempt.id,
      'checkoutSessionId', attempt.stripe_checkout_session_id,
      'paymentIntentId', attempt.stripe_payment_intent_id
    ) order by attempt.attempt_number desc), '[]'::jsonb)
    into v_payments
    from private.booking_payment_attempts as attempt
    where attempt.booking_id = v_release.booking_id
      and attempt.status in (
        'pending', 'authorized', 'capture_pending', 'capture_failed',
        'authorization_failed', 'authorization_expired', 'cancelled'
      )
      and (attempt.stripe_checkout_session_id is not null or attempt.stripe_payment_intent_id is not null);
    v_releases := v_releases || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
      'id', v_release.id,
      'bookingId', v_release.booking_id,
      'claimToken', v_token,
      'payments', v_payments
    ));
  end loop;
  return pg_catalog.jsonb_build_object('releases', v_releases);
end;
$function$;
revoke all on function public.claim_pending_booking_payment_releases(uuid[], integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_pending_booking_payment_releases(uuid[], integer) to service_role;

create or replace function public.complete_booking_payment_release(p_release_id uuid, p_claim_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_recorded boolean := false;
begin
  update private.booking_payment_releases as release
  set status = 'released', claim_token = null, locked_until = null,
      released_at = pg_catalog.clock_timestamp()
  where release.id = p_release_id and release.status = 'processing'
    and release.claim_token = p_claim_token;
  v_recorded := found;
  return pg_catalog.jsonb_build_object('recorded', v_recorded);
end;
$function$;
revoke all on function public.complete_booking_payment_release(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.complete_booking_payment_release(uuid, uuid) to service_role;

create or replace function public.retry_booking_payment_release(p_release_id uuid, p_claim_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_recorded boolean := false;
begin
  update private.booking_payment_releases as release
  set status = 'pending',
      claim_token = null,
      locked_until = null,
      next_attempt_at = pg_catalog.clock_timestamp() + pg_catalog.make_interval(
        secs => least(3600, (30 * pg_catalog.power(2, least(release.attempt_count, 7)))::integer)
      )
  where release.id = p_release_id and release.status = 'processing'
    and release.claim_token = p_claim_token;
  v_recorded := found;
  return pg_catalog.jsonb_build_object('recorded', v_recorded);
end;
$function$;
revoke all on function public.retry_booking_payment_release(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.retry_booking_payment_release(uuid, uuid) to service_role;

create or replace function public.review_booking_payment_release(p_release_id uuid, p_claim_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking_id uuid;
  v_recorded boolean := false;
begin
  update private.booking_payment_releases as release
  set status = 'needs_review', claim_token = null, locked_until = null
  where release.id = p_release_id and release.status = 'processing'
    and release.claim_token = p_claim_token
  returning release.booking_id into v_booking_id;
  if found then
    update public.bookings as booking
    set payment_status = 'reconciliation_required'
    where booking.id = v_booking_id and booking.status = 'cancelled'
      and booking.payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required');
    v_recorded := true;
  end if;
  return pg_catalog.jsonb_build_object('recorded', v_recorded);
end;
$function$;
revoke all on function public.review_booking_payment_release(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.review_booking_payment_release(uuid, uuid) to service_role;


lock table public.bookings in share row exclusive mode;
do $dispatch_preflight$
begin
  if exists (select 1 from public.bookings where status = 'pending') then
    raise exception using message = 'Resolve pending ride requests before applying the candidate-dispatch migration.';
  end if;
end;
$dispatch_preflight$;

alter table public.bookings
  add column dispatch_status text not null default 'waiting'
    check (dispatch_status in ('waiting', 'fallback', 'cancelled_no_drivers')),
  add column cancellation_reason text
    check (cancellation_reason is null or pg_catalog.length(cancellation_reason) <= 240);

revoke select on table public.bookings from authenticated;
grant select (
  id,
  assigned_driver_id,
  pickup_label,
  destination_label,
  stops,
  stop_count,
  pickup_at,
  passenger_count,
  distance_miles,
  duration_minutes,
  route_geometry,
  fare_stop_cents,
  fare_known_subtotal_cents,
  fare_total_cents,
  currency,
  status,
  recurring_series_id,
  created_at,
  assigned_at,
  cancelled_at,
  payment_method,
  payment_status,
  payment_authorized_at,
  payment_received_at,
  payment_received_by,
  driver_en_route_at,
  arrived_at,
  in_progress_at,
  completed_at,
  dispatch_status,
  cancellation_reason
) on table public.bookings to authenticated;

revoke select on table public.booking_contacts from authenticated;
grant select (booking_id, passenger_name, passenger_phone)
  on table public.booking_contacts to authenticated;

revoke select on table public.booking_activity from authenticated;
grant select (id, booking_id, event_type, status, created_at, detail)
  on table public.booking_activity to authenticated;

create table private.booking_dispatch_candidates (
  booking_id uuid not null references public.bookings (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  candidate_order smallint not null check (candidate_order between 1 and 221),
  candidate_source text not null check (candidate_source in ('requested', 'favorite', 'fallback')),
  state text not null default 'queued' check (state in ('queued', 'offered', 'accepted', 'declined', 'unavailable')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  responded_at timestamptz,
  primary key (booking_id, driver_id),
  unique (booking_id, candidate_order),
  check ((state in ('accepted', 'declined') and responded_at is not null)
    or (state not in ('accepted', 'declined') and responded_at is null))
);
create unique index booking_dispatch_one_offered_candidate_idx
  on private.booking_dispatch_candidates (booking_id) where state = 'offered';
create index booking_dispatch_candidate_queue_idx
  on private.booking_dispatch_candidates (booking_id, candidate_order) where state = 'queued';
alter table private.booking_dispatch_candidates enable row level security;
revoke all on table private.booking_dispatch_candidates from public, anon, authenticated, service_role;

create or replace function private.driver_available_for_booking(p_booking_id uuid, p_driver_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.bookings as booking
    join public.profiles as driver on driver.id = p_driver_id and driver.role = 'driver'
    join public.driver_weekly_availability as availability
      on availability.driver_id = driver.id
     and availability.day_of_week = extract(
       isodow from (booking.pickup_at at time zone 'America/New_York')
     )::smallint
     and (booking.pickup_at at time zone 'America/New_York')::time >= availability.start_time
     and (booking.pickup_at at time zone 'America/New_York')::time < availability.end_time
    where booking.id = p_booking_id
      and not exists (
        select 1
        from public.bookings as assigned
        where assigned.id <> booking.id
          and assigned.assigned_driver_id = p_driver_id
          and assigned.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
          and assigned.pickup_at < booking.pickup_at + pg_catalog.make_interval(secs => booking.duration_seconds)
          and assigned.pickup_at + pg_catalog.make_interval(secs => assigned.duration_seconds) > booking.pickup_at
      )
  );
$function$;
revoke all on function private.driver_available_for_booking(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function private.advance_booking_dispatch(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_candidate private.booking_dispatch_candidates%rowtype;
  v_has_fallback boolean;
  v_driver_role text;
begin
  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
  for update;
  if not found or v_booking.status <> 'pending' then
    return pg_catalog.jsonb_build_object('advanced', false);
  end if;
  if exists (
    select 1 from private.booking_dispatch_candidates as candidate
    where candidate.booking_id = p_booking_id and candidate.state = 'offered'
  ) then
    return pg_catalog.jsonb_build_object('advanced', false, 'dispatchStatus', v_booking.dispatch_status);
  end if;

  loop
    select candidate.* into v_candidate
    from private.booking_dispatch_candidates as candidate
    where candidate.booking_id = p_booking_id and candidate.state = 'queued'
    order by candidate.candidate_order
    limit 1
    for update;
    if not found then exit; end if;

    select driver.role into v_driver_role
    from public.profiles as driver
    where driver.id = v_candidate.driver_id
      and driver.driver_directory_visible
      and driver.driver_directory_display_name is not null
    for share;
    if found
      and v_driver_role = 'driver'
      and private.driver_available_for_booking(p_booking_id, v_candidate.driver_id)
    then
      select exists (
        select 1 from private.booking_dispatch_candidates as prior
        where prior.booking_id = p_booking_id
          and prior.candidate_order < v_candidate.candidate_order
          and prior.state in ('declined', 'unavailable')
      ) into v_has_fallback;
      update private.booking_dispatch_candidates
      set state = 'offered'
      where booking_id = p_booking_id and driver_id = v_candidate.driver_id;
      update public.bookings
      set dispatch_status = case when v_has_fallback then 'fallback' else 'waiting' end,
          cancellation_reason = null
      where id = p_booking_id
      returning * into v_booking;
      return pg_catalog.jsonb_build_object(
        'advanced', true,
        'dispatchStatus', v_booking.dispatch_status,
        'booking', pg_catalog.to_jsonb(v_booking)
      );
    end if;

    update private.booking_dispatch_candidates
    set state = 'unavailable'
    where booking_id = p_booking_id and driver_id = v_candidate.driver_id;
  end loop;

  update public.bookings
  set status = 'cancelled',
      cancelled_at = pg_catalog.clock_timestamp(),
      dispatch_status = 'cancelled_no_drivers',
      cancellation_reason = 'No directory-listed drivers are available for this pickup time.'
  where id = p_booking_id
  returning * into v_booking;
  return pg_catalog.jsonb_build_object(
    'advanced', true,
    'dispatchStatus', 'cancelled_no_drivers',
    'booking', pg_catalog.to_jsonb(v_booking)
  );
end;
$function$;
revoke all on function private.advance_booking_dispatch(uuid) from public, anon, authenticated, service_role;

create or replace function public.initialize_booking_dispatch(
  p_booking_id uuid,
  p_requested_driver_id uuid default null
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
  v_driver_id uuid;
  v_candidate_order integer := 0;
  v_existing_requested uuid;
begin
  perform private.require_live_ride_feature('booking');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_booking_id is null or p_requested_driver_id = v_user_id then
    raise exception using errcode = '22023', message = 'Ride dispatch request is invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id and booking.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Ride request not found';
  end if;
  if v_booking.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
  end if;
  if v_booking.payment_method is null or v_booking.payment_status = 'method_required' then
    raise exception using errcode = 'P0001', message = 'Payment method is required before dispatch';
  end if;
  select candidate.driver_id into v_existing_requested
  from private.booking_dispatch_candidates as candidate
  where candidate.booking_id = p_booking_id and candidate.candidate_source = 'requested';
  if exists (select 1 from private.booking_dispatch_candidates where booking_id = p_booking_id) then
    if v_existing_requested is distinct from p_requested_driver_id then
      raise exception using errcode = 'P0001', message = 'Ride dispatch was already initialized';
    end if;
    return pg_catalog.jsonb_build_object('booking', pg_catalog.to_jsonb(v_booking));
  end if;

  if p_requested_driver_id is not null then
    if not exists (
      select 1 from public.profiles as driver
      where driver.id = p_requested_driver_id and driver.role = 'driver'
        and driver.driver_directory_visible and driver.driver_directory_display_name is not null
    ) then
      raise exception using errcode = 'P0001', message = 'Requested driver is not listed in the directory';
    end if;
    v_candidate_order := v_candidate_order + 1;
    insert into private.booking_dispatch_candidates (
      booking_id, driver_id, candidate_order, candidate_source
    ) values (p_booking_id, p_requested_driver_id, v_candidate_order, 'requested');
  end if;

  for v_driver_id in
    select favorite.driver_id
    from private.customer_driver_favorites as favorite
    join public.profiles as driver on driver.id = favorite.driver_id
    where favorite.customer_id = v_booking.passenger_id
      and driver.role = 'driver'
      and driver.driver_directory_visible
      and driver.driver_directory_display_name is not null
      and not exists (
        select 1 from private.booking_dispatch_candidates as candidate
        where candidate.booking_id = p_booking_id and candidate.driver_id = favorite.driver_id
      )
    order by favorite.favorite_position
  loop
    v_candidate_order := v_candidate_order + 1;
    insert into private.booking_dispatch_candidates (
      booking_id, driver_id, candidate_order, candidate_source
    ) values (p_booking_id, v_driver_id, v_candidate_order, 'favorite');
  end loop;

  for v_driver_id in
    select driver.id
    from public.profiles as driver
    where driver.role = 'driver'
      and driver.driver_directory_visible
      and driver.driver_directory_display_name is not null
      and driver.id <> v_booking.passenger_id
      and private.driver_available_for_booking(p_booking_id, driver.id)
      and not exists (
        select 1 from private.booking_dispatch_candidates as candidate
        where candidate.booking_id = p_booking_id and candidate.driver_id = driver.id
      )
    order by pg_catalog.lower(driver.driver_directory_display_name), driver.id
    limit 200
  loop
    v_candidate_order := v_candidate_order + 1;
    insert into private.booking_dispatch_candidates (
      booking_id, driver_id, candidate_order, candidate_source
    ) values (p_booking_id, v_driver_id, v_candidate_order, 'fallback');
  end loop;

  perform private.advance_booking_dispatch(p_booking_id);
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
  if v_booking.dispatch_status = 'cancelled_no_drivers' then
    insert into public.booking_activity (booking_id, actor_id, event_type, status, detail)
    values (
      p_booking_id,
      v_user_id,
      'dispatch_updated',
      v_booking.status,
      v_booking.cancellation_reason
    );
  end if;
  return pg_catalog.jsonb_build_object('booking', pg_catalog.to_jsonb(v_booking));
end;
$function$;
revoke all on function public.initialize_booking_dispatch(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.initialize_booking_dispatch(uuid, uuid) to authenticated;

create or replace function public.is_current_booking_dispatch_candidate(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
    and private.live_ride_feature_enabled('booking')
    and exists (
      select 1
      from public.bookings as booking
      join public.profiles as driver on driver.id = auth.uid() and driver.role = 'driver'
      join private.booking_dispatch_candidates as candidate
        on candidate.booking_id = booking.id
       and candidate.driver_id = driver.id
       and candidate.state = 'offered'
      where booking.id = p_booking_id
        and booking.status = 'pending'
    );
$function$;
revoke all on function public.is_current_booking_dispatch_candidate(uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_current_booking_dispatch_candidate(uuid) to authenticated;

drop policy if exists bookings_select_open_driver_queue on public.bookings;
create policy bookings_select_open_driver_queue
  on public.bookings
  for select
  to authenticated
  using (public.is_current_booking_dispatch_candidate(id));

create or replace function public.get_booking_dispatch_metadata(p_booking_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_metadata jsonb;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_ids is null or pg_catalog.cardinality(p_booking_ids) > 100
    or exists (select 1 from pg_catalog.unnest(p_booking_ids) as item(id) where item.id is null)
  then
    raise exception using errcode = '22023', message = 'Ride request list is invalid';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'bookingId', booking.id,
    'isOwnRequest', booking.passenger_id = v_user_id,
    'requestedDriverName', requested.driver_directory_display_name,
    'driverName', assigned.driver_directory_display_name,
    'dispatchEvents', case when booking.passenger_id = v_user_id then coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', event.id,
        'type', event.event_type,
        'message', event.detail,
        'createdAt', event.created_at
      ) order by event.created_at desc)
      from (
        select activity.* from public.booking_activity as activity
        where activity.booking_id = booking.id and activity.event_type = 'dispatch_updated'
        order by activity.created_at desc limit 20
      ) as event
    ), '[]'::jsonb) else '[]'::jsonb end
  ) order by booking.created_at desc), '[]'::jsonb)
  into v_metadata
  from public.bookings as booking
  left join private.booking_dispatch_candidates as requested_candidate
    on requested_candidate.booking_id = booking.id and requested_candidate.candidate_source = 'requested'
  left join public.profiles as requested
    on requested.id = requested_candidate.driver_id
   and requested.role = 'driver' and requested.driver_directory_visible
  left join public.profiles as assigned
    on assigned.id = booking.assigned_driver_id
   and assigned.role = 'driver' and assigned.driver_directory_visible
  where booking.id = any(p_booking_ids)
    and (
      booking.passenger_id = v_user_id
      or booking.assigned_driver_id = v_user_id
      or public.is_current_booking_dispatch_candidate(booking.id)
    );
  return pg_catalog.jsonb_build_object('metadata', v_metadata);
end;
$function$;
revoke all on function public.get_booking_dispatch_metadata(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_booking_dispatch_metadata(uuid[]) to authenticated;

create or replace function public.respond_to_booking(p_booking_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_existing_decision text;
  v_booking public.bookings%rowtype;
  v_local_pickup timestamp without time zone;
begin
  perform private.require_live_ride_feature('booking');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_decision is null or p_decision not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Decision must be accept or decline';
  end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id
  for share;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select response.decision into v_existing_decision
  from public.driver_responses as response
  where response.booking_id = p_booking_id and response.driver_id = v_user_id;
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
        and candidate.driver_id = v_user_id and candidate.state = 'offered'
    )
  then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer offered to this driver';
  end if;
  if p_decision = 'accept'
    and (
      (
        v_booking.payment_method in ('cash', 'cash_app', 'venmo', 'zelle', 'tap_to_pay', 'other')
        and v_booking.payment_status <> 'due_on_arrival'
      )
      or (
        v_booking.payment_method = 'card'
        and (
          v_booking.payment_status <> 'authorized'
          or v_booking.payment_authorized_at is null
          or v_booking.payment_authorized_at <= pg_catalog.clock_timestamp() - interval '6 days 23 hours'
          or v_booking.payment_authorized_at >= pg_catalog.clock_timestamp() + interval '2 minutes'
        )
      )
    )
  then
    raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
  end if;

  if p_decision = 'accept' then
    v_local_pickup := v_booking.pickup_at at time zone 'America/New_York';
    perform 1 from public.driver_weekly_availability as availability
    where availability.driver_id = v_user_id
      and availability.day_of_week = extract(isodow from v_local_pickup)::smallint
      and v_local_pickup::time >= availability.start_time
      and v_local_pickup::time < availability.end_time
    for share;
    if not found or not private.driver_available_for_booking(p_booking_id, v_user_id) then
      raise exception using errcode = 'P0001', message = 'Driver is not available for this pickup';
    end if;
  end if;

  insert into public.driver_responses (booking_id, driver_id, decision)
  values (p_booking_id, v_user_id, p_decision);
  if p_decision = 'accept' then
    update private.booking_dispatch_candidates
    set state = 'accepted', responded_at = pg_catalog.clock_timestamp()
    where booking_id = p_booking_id and driver_id = v_user_id and state = 'offered';
    update public.bookings
    set status = 'assigned',
        assigned_driver_id = v_user_id,
        assigned_at = pg_catalog.clock_timestamp()
    where id = p_booking_id
    returning * into v_booking;
  else
    update private.booking_dispatch_candidates
    set state = 'declined', responded_at = pg_catalog.clock_timestamp()
    where booking_id = p_booking_id and driver_id = v_user_id and state = 'offered';
    perform private.advance_booking_dispatch(p_booking_id);
    select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
    insert into public.booking_activity (booking_id, actor_id, event_type, status, detail)
    values (
      p_booking_id,
      v_user_id,
      'dispatch_updated',
      v_booking.status,
      case when v_booking.dispatch_status = 'cancelled_no_drivers'
        then 'No directory-listed drivers are available for this pickup time.'
        else 'A driver declined this request. Steadlane is checking the next listed driver.'
      end
    );
  end if;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;
revoke all on function public.respond_to_booking(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.respond_to_booking(uuid, text) to authenticated;


alter table public.profiles
  add column driver_directory_visible boolean not null default false,
  add column driver_directory_display_name text,
  add column pricing_admin boolean not null default false,
  add constraint profiles_driver_directory_name_check check (
    driver_directory_display_name is null
    or pg_catalog.length(pg_catalog.btrim(driver_directory_display_name)) between 2 and 120
  ),
  add constraint profiles_driver_directory_visibility_check check (
    not driver_directory_visible or driver_directory_display_name is not null
  );

create or replace function private.is_valid_profile_phone(p_phone text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_phone text := nullif(pg_catalog.btrim(p_phone), '');
  v_digits text;
  v_plus_count integer;
  v_open_count integer;
  v_close_count integer;
  v_open_position integer;
  v_close_position integer;
begin
  if v_phone is null then
    return true;
  end if;

  if v_phone ~ '[^0123456789+(). -]' then
    return false;
  end if;

  v_plus_count := pg_catalog.length(v_phone)
    - pg_catalog.length(pg_catalog.replace(v_phone, '+', ''));
  if v_plus_count > 1
    or (v_plus_count = 1 and pg_catalog.substr(v_phone, 1, 2) !~ '^[+][0123456789]$')
  then
    return false;
  end if;

  v_open_count := pg_catalog.length(v_phone)
    - pg_catalog.length(pg_catalog.replace(v_phone, '(', ''));
  v_close_count := pg_catalog.length(v_phone)
    - pg_catalog.length(pg_catalog.replace(v_phone, ')', ''));
  if v_open_count > 1 or v_close_count > 1 or v_open_count <> v_close_count then
    return false;
  end if;
  if v_open_count = 1 then
    v_open_position := pg_catalog.strpos(v_phone, '(');
    v_close_position := pg_catalog.strpos(v_phone, ')');
    if v_open_position >= v_close_position
      or pg_catalog.substr(
        v_phone,
        v_open_position + 1,
        v_close_position - v_open_position - 1
      ) !~ '^[0123456789]+$'
    then
      return false;
    end if;
  end if;

  v_digits := pg_catalog.regexp_replace(v_phone, '[^0123456789]', '', 'g');
  return pg_catalog.length(v_digits) between 7 and 15
    and v_digits ~ '[123456789]';
end;
$function$;
revoke all on function private.is_valid_profile_phone(text)
  from public, anon, authenticated, service_role;

create or replace function private.validate_profile_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    new.phone := nullif(pg_catalog.btrim(new.phone), '');
    if not private.is_valid_profile_phone(new.phone) then
      new.phone := null;
    end if;
  elsif new.phone is distinct from old.phone then
    new.phone := nullif(pg_catalog.btrim(new.phone), '');
    if not private.is_valid_profile_phone(new.phone) then
      raise exception using errcode = '22023', message = 'Phone number is invalid';
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function private.validate_profile_phone()
  from public, anon, authenticated, service_role;

create trigger profiles_validate_phone
  before insert or update of phone on public.profiles
  for each row execute function private.validate_profile_phone();

create table private.customer_driver_favorites (
  customer_id uuid not null references public.profiles (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  favorite_position smallint not null check (favorite_position between 1 and 20),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (customer_id, driver_id),
  unique (customer_id, favorite_position),
  check (customer_id <> driver_id)
);
alter table private.customer_driver_favorites enable row level security;
revoke all on table private.customer_driver_favorites from public, anon, authenticated, service_role;

create table private.pricing_rate_schedule (
  singleton boolean primary key default true check (singleton),
  schedule_version integer not null default 1 check (schedule_version >= 1),
  base_fare numeric(10, 2) not null check (base_fare between 0 and 5000),
  per_mile numeric(10, 2) not null check (per_mile between 0 and 5000),
  per_minute numeric(10, 2) not null check (per_minute between 0 and 5000),
  minimum_fare numeric(10, 2) not null check (minimum_fare between 0 and 5000),
  booking_fee numeric(10, 2) not null check (booking_fee between 0 and 5000),
  stop_fee_per_stop numeric(10, 2) check (stop_fee_per_stop is null or stop_fee_per_stop between 0.01 and 5000),
  changed_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.pricing_rate_schedule enable row level security;
revoke all on table private.pricing_rate_schedule from public, anon, authenticated, service_role;
insert into private.pricing_rate_schedule (
  singleton, base_fare, per_mile, per_minute, minimum_fare, booking_fee, stop_fee_per_stop
) values (true, 3.00, 1.80, 0.30, 8.00, 1.00, null)
on conflict (singleton) do nothing;

create or replace function public.get_pricing_schedule()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'currency', 'USD',
    'provisional', true,
    'pricingVersion', 'sample-v' || schedule.schedule_version::text,
    'rates', pg_catalog.jsonb_build_object(
      'baseFare', schedule.base_fare,
      'perMile', schedule.per_mile,
      'perMinute', schedule.per_minute,
      'minimumFare', schedule.minimum_fare,
      'bookingFee', schedule.booking_fee,
      'stopFeePerStop', schedule.stop_fee_per_stop
    )
  )
  from private.pricing_rate_schedule as schedule
  where schedule.singleton;
$function$;
revoke all on function public.get_pricing_schedule() from public, anon, authenticated, service_role;
grant execute on function public.get_pricing_schedule() to anon, authenticated;

create or replace function public.update_pricing_schedule(p_rates jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_is_admin boolean;
  v_base_fare numeric;
  v_per_mile numeric;
  v_per_minute numeric;
  v_minimum_fare numeric;
  v_booking_fee numeric;
  v_stop_fee_per_stop numeric;
  v_rate_key_count integer;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.pricing_admin into v_is_admin
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_is_admin is distinct from true then
    raise exception using errcode = 'P0001', message = 'Pricing administrator role required';
  end if;
  if p_rates is null or pg_catalog.jsonb_typeof(p_rates) <> 'object' then
    raise exception using errcode = '22023', message = 'Pricing schedule is invalid';
  end if;
  select pg_catalog.count(*) into v_rate_key_count
  from pg_catalog.jsonb_object_keys(p_rates);
  if v_rate_key_count <> 6
    or not (p_rates ?& array[
      'baseFare', 'perMile', 'perMinute', 'minimumFare', 'bookingFee', 'stopFeePerStop'
    ])
    or pg_catalog.jsonb_typeof(p_rates -> 'baseFare') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'perMile') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'perMinute') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'minimumFare') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'bookingFee') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'stopFeePerStop') not in ('number', 'null')
  then
    raise exception using errcode = '22023', message = 'Pricing schedule is invalid';
  end if;

  v_base_fare := (p_rates ->> 'baseFare')::numeric;
  v_per_mile := (p_rates ->> 'perMile')::numeric;
  v_per_minute := (p_rates ->> 'perMinute')::numeric;
  v_minimum_fare := (p_rates ->> 'minimumFare')::numeric;
  v_booking_fee := (p_rates ->> 'bookingFee')::numeric;
  v_stop_fee_per_stop := case
    when pg_catalog.jsonb_typeof(p_rates -> 'stopFeePerStop') = 'null' then null
    else (p_rates ->> 'stopFeePerStop')::numeric
  end;
  if v_base_fare not between 0 and 5000
    or v_per_mile not between 0 and 5000
    or v_per_minute not between 0 and 5000
    or v_minimum_fare not between 0 and 5000
    or v_booking_fee not between 0 and 5000
    or v_stop_fee_per_stop is not null and v_stop_fee_per_stop not between 0.01 and 5000
    or v_base_fare * 100 <> pg_catalog.trunc(v_base_fare * 100)
    or v_per_mile * 100 <> pg_catalog.trunc(v_per_mile * 100)
    or v_per_minute * 100 <> pg_catalog.trunc(v_per_minute * 100)
    or v_minimum_fare * 100 <> pg_catalog.trunc(v_minimum_fare * 100)
    or v_booking_fee * 100 <> pg_catalog.trunc(v_booking_fee * 100)
    or v_stop_fee_per_stop * 100 <> pg_catalog.trunc(v_stop_fee_per_stop * 100)
  then
    raise exception using errcode = '22023', message = 'Pricing schedule is outside the supported range';
  end if;

  insert into private.pricing_rate_schedule (
    singleton, base_fare, per_mile, per_minute, minimum_fare, booking_fee,
    stop_fee_per_stop, changed_by, updated_at
  ) values (
    true, v_base_fare, v_per_mile, v_per_minute, v_minimum_fare, v_booking_fee,
    v_stop_fee_per_stop, v_user_id, pg_catalog.clock_timestamp()
  ) on conflict (singleton) do update
    set base_fare = excluded.base_fare,
        per_mile = excluded.per_mile,
        per_minute = excluded.per_minute,
        minimum_fare = excluded.minimum_fare,
        booking_fee = excluded.booking_fee,
        stop_fee_per_stop = excluded.stop_fee_per_stop,
        schedule_version = private.pricing_rate_schedule.schedule_version + 1,
        changed_by = excluded.changed_by,
        updated_at = excluded.updated_at;
  return public.get_pricing_schedule();
end;
$function$;
revoke all on function public.update_pricing_schedule(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.update_pricing_schedule(jsonb) to authenticated;

create or replace function public.list_customer_drivers(p_pickup_at timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_drivers jsonb;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_pickup_at is not null and (p_pickup_at <= pg_catalog.clock_timestamp()
    or p_pickup_at > pg_catalog.clock_timestamp() + interval '1 year') then
    raise exception using errcode = '22023', message = 'Pickup time is outside the supported range';
  end if;

  select coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', driver.id,
      'displayName', driver.driver_directory_display_name,
      'available', case when p_pickup_at is null then null else exists (
        select 1
        from public.driver_weekly_availability as availability
        where availability.driver_id = driver.id
          and availability.day_of_week = extract(isodow from (p_pickup_at at time zone 'America/New_York'))::smallint
          and (p_pickup_at at time zone 'America/New_York')::time >= availability.start_time
          and (p_pickup_at at time zone 'America/New_York')::time < availability.end_time
      ) and not exists (
        select 1 from public.bookings as assigned
        where assigned.assigned_driver_id = driver.id
          and assigned.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
          and assigned.pickup_at <= p_pickup_at
          and assigned.pickup_at + pg_catalog.make_interval(secs => assigned.duration_seconds) > p_pickup_at
      ) end,
      'isFavorite', favorite.favorite_position is not null,
      'favoritePosition', favorite.favorite_position
    ) order by favorite.favorite_position nulls last,
      pg_catalog.lower(driver.driver_directory_display_name), driver.id
  ), '[]'::jsonb) into v_drivers
  from public.profiles as driver
  left join private.customer_driver_favorites as favorite
    on favorite.customer_id = v_user_id and favorite.driver_id = driver.id
  where driver.role = 'driver'
    and driver.driver_directory_visible
    and driver.driver_directory_display_name is not null
    and driver.id <> v_user_id;
  return pg_catalog.jsonb_build_object('drivers', v_drivers);
end;
$function$;
revoke all on function public.list_customer_drivers(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.list_customer_drivers(timestamptz) to authenticated;

create or replace function public.get_customer_favorites()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_driver_ids jsonb;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  select coalesce(pg_catalog.jsonb_agg(favorite.driver_id order by favorite.favorite_position), '[]'::jsonb)
  into v_driver_ids
  from private.customer_driver_favorites as favorite
  where favorite.customer_id = v_user_id;
  return pg_catalog.jsonb_build_object('driverIds', v_driver_ids);
end;
$function$;
revoke all on function public.get_customer_favorites() from public, anon, authenticated, service_role;
grant execute on function public.get_customer_favorites() to authenticated;

create or replace function public.set_customer_favorites(p_driver_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_position integer := 0;
  v_driver_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_driver_ids is null or pg_catalog.cardinality(p_driver_ids) > 20
    or exists (select 1 from pg_catalog.unnest(p_driver_ids) as item(driver_id) where item.driver_id is null)
    or (select pg_catalog.count(distinct item.driver_id) from pg_catalog.unnest(p_driver_ids) as item(driver_id))
      <> pg_catalog.cardinality(p_driver_ids)
    or v_user_id = any(p_driver_ids)
  then
    raise exception using errcode = '22023', message = 'Favorite drivers must be a unique list of up to 20 other accounts';
  end if;
  if exists (
    select 1 from pg_catalog.unnest(p_driver_ids) as item(driver_id)
    where not exists (
      select 1 from public.profiles as driver
      where driver.id = item.driver_id and driver.role = 'driver'
        and driver.driver_directory_visible and driver.driver_directory_display_name is not null
    )
  ) then
    raise exception using errcode = 'P0001', message = 'A favorite driver is not listed in the directory';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 17));
  delete from private.customer_driver_favorites as favorite where favorite.customer_id = v_user_id;
  foreach v_driver_id in array p_driver_ids loop
    v_position := v_position + 1;
    insert into private.customer_driver_favorites (customer_id, driver_id, favorite_position)
    values (v_user_id, v_driver_id, v_position);
  end loop;
  return public.get_customer_favorites();
end;
$function$;
revoke all on function public.set_customer_favorites(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.set_customer_favorites(uuid[]) to authenticated;

create or replace function public.get_driver_directory_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_visible boolean;
  v_display_name text;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role, profile.driver_directory_visible, profile.driver_directory_display_name
  into v_role, v_visible, v_display_name
  from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  return pg_catalog.jsonb_build_object(
    'profile', pg_catalog.jsonb_build_object('visible', v_visible, 'displayName', v_display_name)
  );
end;
$function$;
revoke all on function public.get_driver_directory_profile() from public, anon, authenticated, service_role;
grant execute on function public.get_driver_directory_profile() to authenticated;

create or replace function public.update_driver_directory_profile(p_visible boolean, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_name text := nullif(pg_catalog.btrim(p_display_name), '');
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  if p_visible is null or (p_visible and (v_name is null or pg_catalog.length(v_name) not between 2 and 120))
    or (v_name is not null and pg_catalog.length(v_name) not between 2 and 120)
  then
    raise exception using errcode = '22023', message = 'Directory display name is invalid';
  end if;
  update public.profiles as profile
  set driver_directory_visible = p_visible,
      driver_directory_display_name = v_name
  where profile.id = v_user_id;
  return public.get_driver_directory_profile();
end;
$function$;
revoke all on function public.update_driver_directory_profile(boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.update_driver_directory_profile(boolean, text) to authenticated;

create or replace function public.get_my_pricing_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select profile.pricing_admin
    from public.profiles as profile
    where profile.id = auth.uid()
  ), false);
$function$;
revoke all on function public.get_my_pricing_admin() from public, anon, authenticated, service_role;
grant execute on function public.get_my_pricing_admin() to authenticated;

commit;
