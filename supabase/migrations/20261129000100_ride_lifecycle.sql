-- Driver-controlled ride progress, separate from the booking request and payment states.
-- Apply only after reviewing the live schema and resolving migration prerequisites.

alter table public.bookings
  add column ride_status text not null default 'requested';

update public.bookings
set ride_status = case status
  when 'assigned' then 'accepted'
  when 'cancelled' then 'cancelled_by_customer'
  else 'requested'
end;

alter table public.bookings
  add constraint bookings_ride_status_check check (ride_status in (
    'requested',
    'accepted',
    'driver_en_route',
    'driver_arrived',
    'passenger_picked_up',
    'trip_in_progress',
    'completed',
    'cancelled_by_customer',
    'cancelled_by_driver',
    'no_show'
  ));

create table public.booking_ride_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  previous_status text,
  ride_status text not null check (ride_status in (
    'requested',
    'accepted',
    'driver_en_route',
    'driver_arrived',
    'passenger_picked_up',
    'trip_in_progress',
    'completed',
    'cancelled_by_customer',
    'cancelled_by_driver',
    'no_show'
  )),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  constraint booking_ride_events_previous_status_check check (
    previous_status is null or previous_status in (
      'requested',
      'accepted',
      'driver_en_route',
      'driver_arrived',
      'passenger_picked_up',
      'trip_in_progress',
      'completed',
      'cancelled_by_customer',
      'cancelled_by_driver',
      'no_show'
    )
  )
);

create index booking_ride_events_booking_created_idx
  on public.booking_ride_events (booking_id, created_at);
alter table public.booking_ride_events enable row level security;
revoke all on table public.booking_ride_events from public, anon, authenticated, service_role;
grant select on table public.booking_ride_events to authenticated;

create policy booking_ride_events_select_participant
  on public.booking_ride_events
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.bookings as booking
      where booking.id = booking_ride_events.booking_id
    )
  );

create or replace function private.sync_booking_ride_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if old.status = 'pending' and new.status = 'assigned' then
      new.ride_status := 'accepted';
    elsif new.status = 'cancelled' then
      new.ride_status := 'cancelled_by_customer';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.sync_booking_ride_status() from public, anon, authenticated, service_role;
create trigger sync_booking_ride_status
  before update of status on public.bookings
  for each row execute function private.sync_booking_ride_status();

create or replace function private.record_booking_ride_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    insert into public.booking_ride_events (booking_id, actor_id, previous_status, ride_status)
    values (new.id, auth.uid(), null, new.ride_status);
  elsif new.ride_status is distinct from old.ride_status then
    insert into public.booking_ride_events (booking_id, actor_id, previous_status, ride_status)
    values (new.id, auth.uid(), old.ride_status, new.ride_status);
  end if;
  return new;
end;
$function$;

revoke all on function private.record_booking_ride_status() from public, anon, authenticated, service_role;
create trigger record_booking_ride_status
  after insert or update on public.bookings
  for each row execute function private.record_booking_ride_status();

insert into public.booking_ride_events (booking_id, previous_status, ride_status, created_at)
select booking.id, null, booking.ride_status, booking.created_at
from public.bookings as booking;

create or replace function public.advance_booking_ride_status(
  p_booking_id uuid,
  p_next_status text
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
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_next_status is null then
    raise exception using errcode = '22023', message = 'Ride request and next status are required';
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
    and booking.status = 'assigned'
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;

  -- A retry after the client lost the success response returns the saved state.
  if v_booking.ride_status = p_next_status then
    return pg_catalog.to_jsonb(v_booking);
  end if;

  v_allowed := case v_booking.ride_status
    when 'accepted' then p_next_status = 'driver_en_route'
    when 'driver_en_route' then p_next_status = 'driver_arrived'
    when 'driver_arrived' then p_next_status in ('passenger_picked_up', 'no_show')
    when 'passenger_picked_up' then p_next_status = 'trip_in_progress'
    when 'trip_in_progress' then p_next_status = 'completed'
    else false
  end;
  if not v_allowed then
    raise exception using errcode = 'P0001', message = 'Invalid ride status transition';
  end if;

  update public.bookings
  set ride_status = p_next_status
  where id = p_booking_id
  returning * into v_booking;

  return pg_catalog.to_jsonb(v_booking);
end;
$function$;

revoke all on function public.advance_booking_ride_status(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.advance_booking_ride_status(uuid, text) to authenticated;

