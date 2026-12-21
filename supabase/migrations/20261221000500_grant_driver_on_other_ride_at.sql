begin;

grant select (driver_on_other_ride_at) on table public.bookings to authenticated;

commit;
