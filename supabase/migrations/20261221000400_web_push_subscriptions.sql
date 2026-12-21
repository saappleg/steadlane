begin;

-- Store Web Push (and future Android FCM) device subscriptions in a private table.
create table if not exists private.push_subscriptions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 12 and 2048),
  p256dh text not null default '' check (length(p256dh) <= 512),
  auth text not null default '' check (length(auth) <= 256),
  platform text not null default 'web_push' check (platform in ('web_push', 'android_fcm')),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index if not exists push_subscriptions_user_idx
  on private.push_subscriptions (user_id);

alter table private.push_subscriptions enable row level security;
revoke all on table private.push_subscriptions from public, anon, authenticated, service_role;

create or replace function public.upsert_push_subscription(
  p_endpoint text,
  p_p256dh text default '',
  p_auth text default '',
  p_platform text default 'web_push'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_endpoint is null or length(trim(p_endpoint)) < 12 or length(p_endpoint) > 2048
     or p_platform not in ('web_push', 'android_fcm')
     or (p_platform = 'web_push' and (coalesce(length(trim(p_p256dh)), 0) < 16 or coalesce(length(trim(p_auth)), 0) < 8))
  then
    raise exception using errcode = '22023', message = 'Push subscription is invalid';
  end if;

  insert into private.push_subscriptions (user_id, endpoint, p256dh, auth, platform, updated_at)
  values (v_user_id, trim(p_endpoint), trim(coalesce(p_p256dh, '')), trim(coalesce(p_auth, '')), p_platform, pg_catalog.clock_timestamp())
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        platform = excluded.platform,
        updated_at = pg_catalog.clock_timestamp();

  return true;
end;
$function$;
revoke all on function public.upsert_push_subscription(text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.upsert_push_subscription(text, text, text, text) to authenticated;

create or replace function public.delete_push_subscription(p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  delete from private.push_subscriptions
  where user_id = v_user_id and endpoint = trim(p_endpoint);
  return found;
end;
$function$;
revoke all on function public.delete_push_subscription(text) from public, anon, authenticated, service_role;
grant execute on function public.delete_push_subscription(text) to authenticated;

create or replace function public.list_push_subscriptions_for_user(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'endpoint', s.endpoint,
        'p256dh', s.p256dh,
        'auth', s.auth,
        'platform', s.platform
      )
    ),
    '[]'::jsonb
  )
  from private.push_subscriptions s
  where s.user_id = p_user_id;
$function$;
revoke all on function public.list_push_subscriptions_for_user(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_push_subscriptions_for_user(uuid) to service_role;

create or replace function public.delete_stale_push_subscription(p_endpoint text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from private.push_subscriptions where endpoint = p_endpoint;
  return found;
end;
$function$;
revoke all on function public.delete_stale_push_subscription(text) from public, anon, authenticated, service_role;
grant execute on function public.delete_stale_push_subscription(text) to service_role;

create or replace function public.get_booking_push_recipients(p_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'bookingId', b.id,
    'passengerId', b.passenger_id,
    'driverId', coalesce(b.assigned_driver_id, (select m.driver_id from private.solo_payment_mode m where m.singleton)),
    'status', b.status,
    'pickupLabel', b.pickup_label,
    'driverOnOtherRideAt', b.driver_on_other_ride_at,
    'pickupDistanceMiles', b.pickup_distance_miles,
    'pickupRatePerMile', b.pickup_rate_per_mile,
    'pickupFeeApprovedAt', b.pickup_fee_approved_at
  )
  from public.bookings b
  where b.id = p_booking_id;
$function$;
revoke all on function public.get_booking_push_recipients(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_booking_push_recipients(uuid) to service_role;

commit;
