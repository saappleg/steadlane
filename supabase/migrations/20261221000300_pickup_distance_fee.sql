begin;

-- Track optional driver pickup distance so accepted rides add $0.25/mile
-- ONLY once the ride is completed (mirrors wait_fee_cents handling without
-- changing the upfront Stripe card authorization amount).
alter table public.bookings
  add column if not exists pickup_distance_miles numeric(8, 2)
    check (pickup_distance_miles is null or (pickup_distance_miles >= 0 and pickup_distance_miles <= 500)),
  add column if not exists pickup_rate_per_mile numeric(10, 2) not null default 0.25
    check (pickup_rate_per_mile >= 0 and pickup_rate_per_mile <= 100),
  add column if not exists pickup_fee_cents integer not null default 0
    check (pickup_fee_cents between 0 and 100000),
  add column if not exists pickup_fee_approved_at timestamptz;

grant select (pickup_distance_miles, pickup_rate_per_mile, pickup_fee_cents, pickup_fee_approved_at)
  on table public.bookings to authenticated;

create or replace function public.record_pickup_distance(
  p_booking_id uuid,
  p_distance_miles numeric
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
begin
  perform private.require_live_ride_feature('lifecycle');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_distance_miles is null or p_distance_miles < 0 or p_distance_miles > 500 then
    raise exception using errcode = '22023', message = 'Pickup distance is invalid';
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

  if v_booking.status not in ('assigned', 'driver_en_route', 'arrived') then
    raise exception using errcode = 'P0001', message = 'Invalid lifecycle transition';
  end if;

  update public.bookings as booking
  set pickup_distance_miles = round(p_distance_miles, 2),
      pickup_fee_approved_at = case
        when booking.pickup_distance_miles is distinct from round(p_distance_miles, 2) then null
        else booking.pickup_fee_approved_at
      end
  where booking.id = p_booking_id
  returning * into v_booking;

  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;
revoke all on function public.record_pickup_distance(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.record_pickup_distance(uuid, numeric) to authenticated;

create or replace function public.approve_pickup_fee(
  p_booking_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null then
    raise exception using errcode = '22023', message = 'Booking ID is invalid';
  end if;

  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
    and booking.passenger_id = v_user_id
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;

  if v_booking.pickup_distance_miles is null or v_booking.status not in ('assigned', 'driver_en_route', 'arrived') then
    raise exception using errcode = 'P0001', message = 'Pickup fee cannot be approved in this ride state';
  end if;

  update public.bookings as booking
  set pickup_fee_approved_at = coalesce(booking.pickup_fee_approved_at, pg_catalog.clock_timestamp())
  where booking.id = p_booking_id
  returning * into v_booking;

  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;
revoke all on function public.approve_pickup_fee(uuid) from public, anon, authenticated, service_role;
grant execute on function public.approve_pickup_fee(uuid) to authenticated;

create or replace function public.update_booking_lifecycle(p_booking_id uuid, p_status text)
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

  if v_booking.status = 'arrived' and p_status = 'in_progress'
     and v_booking.pickup_distance_miles is not null
     and v_booking.pickup_distance_miles > 0
     and v_booking.pickup_fee_approved_at is null
  then
    raise exception using errcode = 'P0001', message = 'Passenger must approve the pickup distance fee before starting the ride';
  end if;

  update public.bookings as booking
  set status = p_status,
      driver_on_other_ride_at = case
        when p_status = 'driver_en_route' then null
        else booking.driver_on_other_ride_at
      end,
      pickup_fee_cents = case
        when p_status = 'completed'
          and booking.pickup_distance_miles is not null
          and booking.pickup_fee_approved_at is not null
          then least(100000, greatest(0, round(booking.pickup_distance_miles * booking.pickup_rate_per_mile * 100)::integer))
        else booking.pickup_fee_cents
      end
  where booking.id = p_booking_id
  returning * into v_booking;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end;
$function$;
revoke all on function public.update_booking_lifecycle(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_lifecycle(uuid, text) to authenticated;

commit;
