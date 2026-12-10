-- Private driver details, assigned-ride identity, and passenger feedback.
-- Apply after the December live-ride, admin-role, and driver-access migrations.

begin;

alter table private.live_ride_feature_flags
  add column if not exists driver_profiles_enabled boolean not null default false,
  add column if not exists driver_route_estimates_enabled boolean not null default false,
  add column if not exists driver_feedback_enabled boolean not null default false,
  add column if not exists tips_enabled boolean not null default false,
  add column if not exists weekly_bookings_enabled boolean not null default false;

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
      else false
    end
    from private.live_ride_feature_flags as flags
    where flags.singleton
  ), false);
$function$;
revoke all on function private.live_ride_feature_enabled(text) from public, anon, authenticated, service_role;

create table private.driver_directory_profiles (
  driver_id uuid primary key references public.profiles (id) on delete cascade,
  hometown text check (hometown is null or pg_catalog.length(pg_catalog.btrim(hometown)) between 2 and 100),
  languages text[] not null default '{}'::text[] check (pg_catalog.cardinality(languages) <= 10),
  vehicle_make text check (vehicle_make is null or pg_catalog.length(pg_catalog.btrim(vehicle_make)) between 1 and 80),
  vehicle_model text check (vehicle_model is null or pg_catalog.length(pg_catalog.btrim(vehicle_model)) between 1 and 80),
  vehicle_color text check (vehicle_color is null or pg_catalog.length(pg_catalog.btrim(vehicle_color)) between 1 and 40),
  driving_story text check (driving_story is null or pg_catalog.length(pg_catalog.btrim(driving_story)) <= 500),
  license_plate text check (license_plate is null or license_plate ~ '^[A-Za-z0-9 -]{1,20}$'),
  photo_object_path text check (
    photo_object_path is null or photo_object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$'
  ),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.driver_directory_profiles enable row level security;
revoke all on table private.driver_directory_profiles from public, anon, authenticated, service_role;

create table private.driver_profile_photo_uploads (
  id uuid primary key,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  object_path text not null unique check (object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$'),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_length integer not null check (byte_length between 1 and 2097152),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (expires_at > created_at and expires_at <= created_at + interval '2 hours')
);
alter table private.driver_profile_photo_uploads enable row level security;
revoke all on table private.driver_profile_photo_uploads from public, anon, authenticated, service_role;
create index driver_profile_photo_uploads_driver_expiry_idx
  on private.driver_profile_photo_uploads (driver_id, expires_at desc);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'driver-profile-private',
  'driver-profile-private',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy driver_profile_private_select_self
  on storage.objects for select to authenticated
  using (
    bucket_id = 'driver-profile-private'
    and pg_catalog.split_part(name, '/', 1) = (select auth.uid())::text
    and exists (
      select 1 from public.profiles as profile
      where profile.id = (select auth.uid()) and profile.role = 'driver'
    )
  );
create table private.ride_feedback (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  driver_id uuid not null references public.profiles (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (comment is null or pg_catalog.length(pg_catalog.btrim(comment)) between 1 and 1000),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  check (passenger_id <> driver_id)
);
alter table private.ride_feedback enable row level security;
revoke all on table private.ride_feedback from public, anon, authenticated, service_role;
create index ride_feedback_driver_created_idx on private.ride_feedback (driver_id, created_at desc);

create or replace function public.get_driver_directory_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_details private.driver_directory_profiles%rowtype;
begin
  perform private.require_live_ride_feature('driver_profiles');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.* into v_profile from public.profiles as profile where profile.id = v_user_id;
  if not found or v_profile.role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select details.* into v_details
  from private.driver_directory_profiles as details where details.driver_id = v_user_id;
  return pg_catalog.jsonb_build_object('profile', pg_catalog.jsonb_build_object(
    'visible', v_profile.driver_directory_visible,
    'displayName', v_profile.driver_directory_display_name,
    'hometown', v_details.hometown,
    'languages', coalesce(pg_catalog.to_jsonb(v_details.languages), '[]'::jsonb),
    'vehicle', pg_catalog.jsonb_build_object(
      'make', v_details.vehicle_make, 'model', v_details.vehicle_model, 'color', v_details.vehicle_color
    ),
    'drivingStory', v_details.driving_story,
    'licensePlate', v_details.license_plate,
    'photoAvailable', v_details.photo_object_path is not null
  ));
end;
$function$;
revoke all on function public.get_driver_directory_profile() from public, anon, authenticated, service_role;
grant execute on function public.get_driver_directory_profile() to authenticated;

alter function public.update_driver_directory_profile(boolean, text) set schema private;
revoke all on function private.update_driver_directory_profile(boolean, text) from public, anon, authenticated, service_role;

create or replace function public.update_driver_directory_profile(
  p_visible boolean,
  p_display_name text,
  p_hometown text,
  p_languages text[],
  p_vehicle_make text,
  p_vehicle_model text,
  p_vehicle_color text,
  p_driving_story text,
  p_license_plate text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_name text := nullif(pg_catalog.btrim(p_display_name), '');
  v_hometown text := nullif(pg_catalog.btrim(p_hometown), '');
  v_make text := nullif(pg_catalog.btrim(p_vehicle_make), '');
  v_model text := nullif(pg_catalog.btrim(p_vehicle_model), '');
  v_color text := nullif(pg_catalog.btrim(p_vehicle_color), '');
  v_story text := nullif(pg_catalog.btrim(p_driving_story), '');
  v_plate text := nullif(pg_catalog.upper(pg_catalog.btrim(p_license_plate)), '');
  v_languages text[];
begin
  perform private.require_live_ride_feature('driver_profiles');
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if not exists (select 1 from public.profiles as profile where profile.id = v_user_id and profile.role = 'driver') then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  if p_visible is null
    or (v_name is not null and pg_catalog.length(v_name) not between 2 and 120)
    or (p_visible and v_name is null)
    or (v_hometown is not null and pg_catalog.length(v_hometown) not between 2 and 100)
    or (v_make is not null and pg_catalog.length(v_make) not between 1 and 80)
    or (v_model is not null and pg_catalog.length(v_model) not between 1 and 80)
    or (v_color is not null and pg_catalog.length(v_color) not between 1 and 40)
    or (v_story is not null and pg_catalog.length(v_story) > 500)
    or (v_plate is not null and v_plate !~ '^[A-Z0-9 -]{1,20}$')
    or p_languages is null or pg_catalog.cardinality(p_languages) > 10
  then
    raise exception using errcode = '22023', message = 'Driver profile details are invalid';
  end if;
  select coalesce(pg_catalog.array_agg(pg_catalog.btrim(language) order by pg_catalog.lower(pg_catalog.btrim(language))), '{}'::text[])
  into v_languages
  from pg_catalog.unnest(p_languages) as item(language)
  where pg_catalog.length(pg_catalog.btrim(language)) between 1 and 40;
  if pg_catalog.cardinality(v_languages) <> pg_catalog.cardinality(p_languages)
    or pg_catalog.cardinality(v_languages) <> (
      select pg_catalog.count(distinct pg_catalog.lower(language)) from pg_catalog.unnest(v_languages) as item(language)
    )
    or (p_visible and (
      v_hometown is null or v_make is null or v_model is null or v_color is null or v_plate is null
      or pg_catalog.cardinality(v_languages) < 1
    ))
  then
    raise exception using errcode = '22023', message = 'Complete the hometown, language, vehicle, and plate details before listing your profile';
  end if;
  update public.profiles as profile
  set driver_directory_visible = p_visible,
      driver_directory_display_name = v_name
  where profile.id = v_user_id;
  insert into private.driver_directory_profiles (
    driver_id, hometown, languages, vehicle_make, vehicle_model, vehicle_color, driving_story, license_plate, updated_at
  ) values (
    v_user_id, v_hometown, v_languages, v_make, v_model, v_color, v_story, v_plate, pg_catalog.clock_timestamp()
  ) on conflict (driver_id) do update
  set hometown = excluded.hometown,
      languages = excluded.languages,
      vehicle_make = excluded.vehicle_make,
      vehicle_model = excluded.vehicle_model,
      vehicle_color = excluded.vehicle_color,
      driving_story = excluded.driving_story,
      license_plate = excluded.license_plate,
      updated_at = excluded.updated_at;
  return public.get_driver_directory_profile();
end;
$function$;
revoke all on function public.update_driver_directory_profile(boolean, text, text, text[], text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.update_driver_directory_profile(boolean, text, text, text[], text, text, text, text, text) to authenticated;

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
  perform private.require_live_ride_feature('driver_profiles');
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
        select 1 from public.driver_weekly_availability as availability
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
      'favoritePosition', favorite.favorite_position,
      'hometown', details.hometown,
      'languages', pg_catalog.to_jsonb(details.languages),
      'vehicle', pg_catalog.jsonb_build_object('make', details.vehicle_make, 'model', details.vehicle_model, 'color', details.vehicle_color),
      'drivingStory', details.driving_story,
      'rating', pg_catalog.jsonb_build_object('average', coalesce(rating.average, 0), 'count', rating.rating_count),
      'hasPhoto', details.photo_object_path is not null
    ) order by favorite.favorite_position nulls last,
      pg_catalog.lower(driver.driver_directory_display_name), driver.id
  ), '[]'::jsonb) into v_drivers
  from public.profiles as driver
  join private.driver_directory_profiles as details on details.driver_id = driver.id
  left join private.customer_driver_favorites as favorite
    on favorite.customer_id = v_user_id and favorite.driver_id = driver.id
  left join lateral (
    select round(pg_catalog.avg(feedback.stars)::numeric, 2) as average,
      pg_catalog.count(*)::integer as rating_count
    from private.ride_feedback as feedback where feedback.driver_id = driver.id
  ) as rating on true
  where driver.role = 'driver'
    and driver.driver_directory_visible
    and driver.driver_directory_display_name is not null
    and details.hometown is not null
    and details.vehicle_make is not null and details.vehicle_model is not null and details.vehicle_color is not null
    and details.license_plate is not null
    and pg_catalog.cardinality(details.languages) > 0
    and driver.id <> v_user_id;
  return pg_catalog.jsonb_build_object('drivers', v_drivers);
end;
$function$;
revoke all on function public.list_customer_drivers(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.list_customer_drivers(timestamptz) to authenticated;

create or replace function public.submit_ride_feedback(p_booking_id uuid, p_stars smallint, p_comment text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_driver_id uuid;
  v_created_at timestamptz;
  v_comment text := nullif(pg_catalog.btrim(p_comment), '');
begin
  perform private.require_live_ride_feature('driver_feedback');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_booking_id is null or p_stars not between 1 and 5 or p_stars is null
    or (v_comment is not null and (pg_catalog.length(v_comment) > 1000
      or pg_catalog.translate(v_comment, pg_catalog.chr(9) || pg_catalog.chr(10), '') ~ '[[:cntrl:]]'))
  then raise exception using errcode = '22023', message = 'Rating details are invalid'; end if;
  select booking.assigned_driver_id into v_driver_id
  from public.bookings as booking
  where booking.id = p_booking_id and booking.passenger_id = v_user_id and booking.status = 'completed';
  if not found or v_driver_id is null then
    raise exception using errcode = '42501', message = 'Completed ride not found';
  end if;
  insert into private.ride_feedback (booking_id, passenger_id, driver_id, stars, comment)
  values (p_booking_id, v_user_id, v_driver_id, p_stars, v_comment)
  returning created_at into v_created_at;
  return pg_catalog.jsonb_build_object('rating', pg_catalog.jsonb_build_object('stars', p_stars, 'createdAt', v_created_at));
exception when unique_violation then
  raise exception using errcode = 'P0001', message = 'This completed ride already has a rating';
end;
$function$;
revoke all on function public.submit_ride_feedback(uuid, smallint, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_ride_feedback(uuid, smallint, text) to authenticated;

create or replace function public.get_my_ride_feedback_status(p_booking_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_statuses jsonb;
begin
  perform private.require_live_ride_feature('driver_feedback');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_booking_ids is null or pg_catalog.cardinality(p_booking_ids) > 100
    or exists (select 1 from pg_catalog.unnest(p_booking_ids) as item(id) where item.id is null)
    or (select pg_catalog.count(distinct item.id) from pg_catalog.unnest(p_booking_ids) as item(id)) <> pg_catalog.cardinality(p_booking_ids)
  then raise exception using errcode = '22023', message = 'Ride feedback status request is invalid'; end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'bookingId', booking.id,
    'hasRated', feedback.booking_id is not null,
    'myRatingStars', feedback.stars
  ) order by booking.id), '[]'::jsonb) into v_statuses
  from public.bookings as booking
  left join private.ride_feedback as feedback on feedback.booking_id = booking.id and feedback.passenger_id = v_user_id
  where booking.id = any(p_booking_ids) and booking.passenger_id = v_user_id;
  return pg_catalog.jsonb_build_object('ratings', v_statuses);
end;
$function$;
revoke all on function public.get_my_ride_feedback_status(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_my_ride_feedback_status(uuid[]) to authenticated;

create or replace function public.get_driver_feedback(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_booking_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_feedback jsonb;
  v_next_cursor jsonb;
begin
  perform private.require_live_ride_feature('driver_feedback');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception using errcode = '22023', message = 'Feedback page size is invalid';
  end if;
  if (p_before_created_at is null) <> (p_before_booking_id is null) then
    raise exception using errcode = '22023', message = 'Feedback cursor is invalid';
  end if;
  if not exists (select 1 from public.profiles as profile where profile.id = v_user_id and profile.role = 'driver') then
    raise exception using errcode = '42501', message = 'Driver feedback not found';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'bookingId', feedback.booking_id,
    'stars', feedback.stars,
    'comment', feedback.comment,
    'createdAt', feedback.created_at
  ) order by feedback.created_at desc, feedback.booking_id desc), '[]'::jsonb)
  into v_feedback
  from (
    select * from private.ride_feedback as item
    where item.driver_id = v_user_id and (
      p_before_created_at is null or (item.created_at, item.booking_id) < (p_before_created_at, p_before_booking_id)
    )
    order by item.created_at desc, item.booking_id desc limit p_limit + 1
  ) as feedback;
  if pg_catalog.jsonb_array_length(v_feedback) > p_limit then
    v_next_cursor := pg_catalog.jsonb_build_object(
      'createdAt', v_feedback -> (p_limit - 1) -> 'createdAt',
      'bookingId', v_feedback -> (p_limit - 1) -> 'bookingId'
    );
    v_feedback := v_feedback - p_limit;
  end if;
  return pg_catalog.jsonb_build_object('feedback', v_feedback, 'nextCursor', v_next_cursor);
end;
$function$;
revoke all on function public.get_driver_feedback(integer, timestamptz, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_driver_feedback(integer, timestamptz, uuid) to authenticated;

create or replace function public.get_driver_route_estimate_target(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_eligible boolean := false;
begin
  perform private.require_live_ride_feature('driver_route_estimates');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if not exists (select 1 from public.profiles as profile where profile.id = v_user_id and profile.role = 'driver') then
    raise exception using errcode = '42501', message = 'Driver access required';
  end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
  if not found then raise exception using errcode = '42501', message = 'Ride request not found'; end if;
  v_eligible := (
    v_booking.status = 'pending'
    and exists (
      select 1 from private.booking_dispatch_candidates as candidate
      where candidate.booking_id = v_booking.id and candidate.driver_id = v_user_id and candidate.state = 'offered'
    )
    and v_booking.payment_method = 'card'
    and v_booking.payment_status = 'authorized'
    and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
  ) or (
    v_booking.assigned_driver_id = v_user_id
    and v_booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
  );
  if not v_eligible then raise exception using errcode = '42501', message = 'Ride request is not available for route estimates'; end if;
  return pg_catalog.jsonb_build_object('pickup', pg_catalog.jsonb_build_object(
    'latitude', v_booking.pickup_latitude, 'longitude', v_booking.pickup_longitude
  ));
end;
$function$;
revoke all on function public.get_driver_route_estimate_target(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_driver_route_estimate_target(uuid) to authenticated;

create or replace function public.get_assigned_booking_driver_profile(p_booking_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_booking public.bookings%rowtype;
  v_profile public.profiles%rowtype;
  v_details private.driver_directory_profiles%rowtype;
begin
  perform private.require_live_ride_feature('driver_profiles');
  if p_user_id is null or p_booking_id is null then raise exception using errcode = '22023', message = 'Ride profile request is invalid'; end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
  if not found or v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed')
    or (p_user_id <> v_booking.passenger_id and p_user_id <> v_booking.assigned_driver_id)
  then raise exception using errcode = '42501', message = 'Assigned ride profile not found'; end if;
  select profile.* into v_profile from public.profiles as profile where profile.id = v_booking.assigned_driver_id;
  select details.* into v_details from private.driver_directory_profiles as details where details.driver_id = v_profile.id;
  return pg_catalog.jsonb_build_object('profile', pg_catalog.jsonb_build_object(
    'driverId', v_profile.id,
    'displayName', v_profile.driver_directory_display_name,
    'hometown', v_details.hometown,
    'languages', coalesce(pg_catalog.to_jsonb(v_details.languages), '[]'::jsonb),
    'vehicle', pg_catalog.jsonb_build_object('make', v_details.vehicle_make, 'model', v_details.vehicle_model, 'color', v_details.vehicle_color),
    'drivingStory', v_details.driving_story,
    'licensePlate', v_details.license_plate,
    'photoObjectPath', v_details.photo_object_path,
    'rating', (select pg_catalog.jsonb_build_object('average', round(pg_catalog.avg(feedback.stars)::numeric, 2), 'count', pg_catalog.count(*)::integer)
      from private.ride_feedback as feedback where feedback.driver_id = v_profile.id)
  ));
end;
$function$;
revoke all on function public.get_assigned_booking_driver_profile(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_assigned_booking_driver_profile(uuid, uuid) to service_role;

create or replace function public.record_driver_profile_photo_upload(
  p_driver_id uuid, p_photo_id uuid, p_object_path text, p_content_type text, p_byte_length integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_expires_at timestamptz := pg_catalog.clock_timestamp() + interval '2 hours';
begin
  perform private.require_live_ride_feature('driver_profiles');
  if p_driver_id is null or p_photo_id is null or p_object_path is null or p_content_type not in ('image/jpeg', 'image/png', 'image/webp')
    or p_byte_length not between 1 and 2097152
    or not exists (select 1 from public.profiles as profile where profile.id = p_driver_id and profile.role = 'driver')
    or p_object_path !~ ('^' || p_driver_id::text || '/' || p_photo_id::text || '[.](jpg|png|webp)$')
    or (p_content_type = 'image/jpeg' and p_object_path !~ '[.]jpg$')
    or (p_content_type = 'image/png' and p_object_path !~ '[.]png$')
    or (p_content_type = 'image/webp' and p_object_path !~ '[.]webp$')
  then raise exception using errcode = '22023', message = 'Driver photo upload details are invalid'; end if;
  insert into private.driver_profile_photo_uploads (id, driver_id, object_path, content_type, byte_length, expires_at)
  values (p_photo_id, p_driver_id, p_object_path, p_content_type, p_byte_length, v_expires_at);
  return pg_catalog.jsonb_build_object('photoId', p_photo_id, 'objectPath', p_object_path, 'contentType', p_content_type, 'byteLength', p_byte_length, 'expiresAt', v_expires_at);
end;
$function$;
revoke all on function public.record_driver_profile_photo_upload(uuid, uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_driver_profile_photo_upload(uuid, uuid, text, text, integer) to service_role;

create or replace function public.get_driver_profile_photo_upload(p_driver_id uuid, p_photo_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_upload private.driver_profile_photo_uploads%rowtype;
begin
  select upload.* into v_upload from private.driver_profile_photo_uploads as upload
  where upload.id = p_photo_id and upload.driver_id = p_driver_id
    and upload.consumed_at is null and upload.expires_at > pg_catalog.clock_timestamp();
  if not found then raise exception using errcode = 'P0002', message = 'Photo upload not found or expired'; end if;
  return pg_catalog.jsonb_build_object(
    'photoId', v_upload.id, 'objectPath', v_upload.object_path,
    'contentType', v_upload.content_type, 'byteLength', v_upload.byte_length, 'expiresAt', v_upload.expires_at
  );
end;
$function$;
revoke all on function public.get_driver_profile_photo_upload(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_driver_profile_photo_upload(uuid, uuid) to service_role;

create or replace function public.finalize_driver_profile_photo_upload(p_driver_id uuid, p_photo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_upload private.driver_profile_photo_uploads%rowtype;
  v_old_path text;
begin
  perform private.require_live_ride_feature('driver_profiles');
  select upload.* into v_upload from private.driver_profile_photo_uploads as upload
  where upload.id = p_photo_id and upload.driver_id = p_driver_id
    and upload.consumed_at is null and upload.expires_at > pg_catalog.clock_timestamp()
  for update;
  if not found then raise exception using errcode = 'P0002', message = 'Photo upload not found or expired'; end if;
  select details.photo_object_path into v_old_path from private.driver_directory_profiles as details
  where details.driver_id = p_driver_id for update;
  insert into private.driver_directory_profiles (driver_id, photo_object_path, updated_at)
  values (p_driver_id, v_upload.object_path, pg_catalog.clock_timestamp())
  on conflict (driver_id) do update set photo_object_path = excluded.photo_object_path, updated_at = excluded.updated_at;
  update private.driver_profile_photo_uploads set consumed_at = pg_catalog.clock_timestamp() where id = p_photo_id;
  return pg_catalog.jsonb_build_object('photoId', p_photo_id, 'oldObjectPath', v_old_path, 'photoAvailable', true);
end;
$function$;
revoke all on function public.finalize_driver_profile_photo_upload(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.finalize_driver_profile_photo_upload(uuid, uuid) to service_role;

create or replace function public.clear_driver_profile_photo(p_driver_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_old_path text;
begin
  if auth.uid() is null or auth.uid() <> p_driver_id then raise exception using errcode = '42501', message = 'Driver access required'; end if;
  perform private.require_live_ride_feature('driver_profiles');
  select details.photo_object_path into v_old_path
  from private.driver_directory_profiles as details where details.driver_id = p_driver_id for update;
  update private.driver_directory_profiles set photo_object_path = null, updated_at = pg_catalog.clock_timestamp()
  where driver_id = p_driver_id;
  return pg_catalog.jsonb_build_object('photoAvailable', false, 'oldObjectPath', v_old_path);
end;
$function$;
revoke all on function public.clear_driver_profile_photo(uuid) from public, anon, authenticated, service_role;
grant execute on function public.clear_driver_profile_photo(uuid) to authenticated;

commit;
