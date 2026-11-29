-- Serialize assignments per driver and reject overlapping accepted ride windows.
-- Apply this only to the PR #2 Supabase beta database after reviewing its current
-- state. It does not modify the unused D1 database created during initial setup.

do $migration$
begin
  if exists (
    select 1
    from public.bookings as first_booking
    join public.bookings as second_booking
      on first_booking.id < second_booking.id
     and first_booking.assigned_driver_id = second_booking.assigned_driver_id
    where first_booking.status = 'assigned'
      and second_booking.status = 'assigned'
      and first_booking.assigned_driver_id is not null
      and pg_catalog.tstzrange(
        first_booking.pickup_at,
        first_booking.pickup_at + pg_catalog.make_interval(secs => first_booking.duration_seconds::double precision),
        '[)'
      ) && pg_catalog.tstzrange(
        second_booking.pickup_at,
        second_booking.pickup_at + pg_catalog.make_interval(secs => second_booking.duration_seconds::double precision),
        '[)'
      )
  ) then
    raise exception 'Existing assigned rides overlap for a driver; resolve them before installing the overlap guard.';
  end if;
end;
$migration$;

create or replace function public.prevent_driver_booking_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status <> 'assigned' or new.assigned_driver_id is null then
    return new;
  end if;

  -- The lock makes the check-and-assign sequence serial for each driver even
  -- when two different booking rows are accepted concurrently.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('steadlane-driver:' || new.assigned_driver_id::text, 0)
  );

  if exists (
    select 1
    from public.bookings as existing
    where existing.id <> new.id
      and existing.assigned_driver_id = new.assigned_driver_id
      and existing.status = 'assigned'
      and pg_catalog.tstzrange(
        existing.pickup_at,
        existing.pickup_at + pg_catalog.make_interval(secs => existing.duration_seconds::double precision),
        '[)'
      ) && pg_catalog.tstzrange(
        new.pickup_at,
        new.pickup_at + pg_catalog.make_interval(secs => new.duration_seconds::double precision),
        '[)'
      )
  ) then
    raise exception using
      errcode = '23P01',
      message = 'Driver already has an overlapping scheduled ride';
  end if;

  return new;
end;
$function$;

revoke all on function public.prevent_driver_booking_overlap() from public, anon, authenticated, service_role;

drop trigger if exists prevent_driver_booking_overlap on public.bookings;
create trigger prevent_driver_booking_overlap
before insert or update on public.bookings
for each row execute function public.prevent_driver_booking_overlap();
