begin;

alter table private.pricing_rate_schedule
  add column if not exists stop_wait_per_minute numeric(10, 2) not null default 0.30
    check (stop_wait_per_minute between 0 and 5000);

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
      'stopFeePerStop', schedule.stop_fee_per_stop,
      'stopWaitPerMinute', schedule.stop_wait_per_minute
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
  v_stop_wait_per_minute numeric;
  v_rate_key_count integer;
  v_has_wait boolean;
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
  v_has_wait := p_rates ? 'stopWaitPerMinute';
  if (v_rate_key_count <> 6 and v_rate_key_count <> 7)
    or (v_rate_key_count = 7 and not v_has_wait)
    or not (p_rates ?& array[
      'baseFare', 'perMile', 'perMinute', 'minimumFare', 'bookingFee', 'stopFeePerStop'
    ])
    or pg_catalog.jsonb_typeof(p_rates -> 'baseFare') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'perMile') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'perMinute') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'minimumFare') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'bookingFee') <> 'number'
    or pg_catalog.jsonb_typeof(p_rates -> 'stopFeePerStop') not in ('number', 'null')
    or (v_has_wait and pg_catalog.jsonb_typeof(p_rates -> 'stopWaitPerMinute') <> 'number')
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
  if v_has_wait then
    v_stop_wait_per_minute := (p_rates ->> 'stopWaitPerMinute')::numeric;
  else
    select coalesce(stop_wait_per_minute, 0.30) into v_stop_wait_per_minute
    from private.pricing_rate_schedule where singleton;
    v_stop_wait_per_minute := coalesce(v_stop_wait_per_minute, 0.30);
  end if;

  if v_base_fare not between 0 and 5000
    or v_per_mile not between 0 and 5000
    or v_per_minute not between 0 and 5000
    or v_minimum_fare not between 0 and 5000
    or v_booking_fee not between 0 and 5000
    or v_stop_wait_per_minute not between 0 and 5000
    or v_stop_fee_per_stop is not null and v_stop_fee_per_stop not between 0.01 and 5000
    or v_base_fare * 100 <> pg_catalog.trunc(v_base_fare * 100)
    or v_per_mile * 100 <> pg_catalog.trunc(v_per_mile * 100)
    or v_per_minute * 100 <> pg_catalog.trunc(v_per_minute * 100)
    or v_minimum_fare * 100 <> pg_catalog.trunc(v_minimum_fare * 100)
    or v_booking_fee * 100 <> pg_catalog.trunc(v_booking_fee * 100)
    or v_stop_wait_per_minute * 100 <> pg_catalog.trunc(v_stop_wait_per_minute * 100)
    or v_stop_fee_per_stop * 100 <> pg_catalog.trunc(v_stop_fee_per_stop * 100)
  then
    raise exception using errcode = '22023', message = 'Pricing schedule is outside the supported range';
  end if;

  insert into private.pricing_rate_schedule (
    singleton, base_fare, per_mile, per_minute, minimum_fare, booking_fee,
    stop_fee_per_stop, stop_wait_per_minute, changed_by, updated_at
  ) values (
    true, v_base_fare, v_per_mile, v_per_minute, v_minimum_fare, v_booking_fee,
    v_stop_fee_per_stop, v_stop_wait_per_minute, v_user_id, pg_catalog.clock_timestamp()
  ) on conflict (singleton) do update
    set base_fare = excluded.base_fare,
        per_mile = excluded.per_mile,
        per_minute = excluded.per_minute,
        minimum_fare = excluded.minimum_fare,
        booking_fee = excluded.booking_fee,
        stop_fee_per_stop = excluded.stop_fee_per_stop,
        stop_wait_per_minute = excluded.stop_wait_per_minute,
        schedule_version = private.pricing_rate_schedule.schedule_version + 1,
        changed_by = excluded.changed_by,
        updated_at = excluded.updated_at;
  return public.get_pricing_schedule();
end;
$function$;
revoke all on function public.update_pricing_schedule(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.update_pricing_schedule(jsonb) to authenticated;

alter table public.bookings
  add column if not exists wait_started_at timestamptz,
  add column if not exists wait_seconds integer not null default 0
    check (wait_seconds between 0 and 86400),
  add column if not exists wait_rate_per_minute numeric(10, 2)
    check (wait_rate_per_minute is null or wait_rate_per_minute between 0 and 5000),
  add column if not exists wait_fee_cents integer not null default 0
    check (wait_fee_cents between 0 and 100000);

grant select (wait_started_at, wait_seconds, wait_rate_per_minute, wait_fee_cents)
  on public.bookings to authenticated;

create or replace function public.update_booking_wait_timer(
  p_booking_id uuid,
  p_action text,
  p_seconds integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_rate numeric(10, 2);
  v_elapsed integer;
  v_new_seconds integer;
  v_new_started_at timestamptz;
  v_new_fee_cents integer;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_action not in ('start', 'stop', 'adjust') then
    raise exception using errcode = '22023', message = 'Invalid wait timer action';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Ride not found';
  end if;
  if v_booking.assigned_driver_id is distinct from v_user_id then
    raise exception using errcode = '42501', message = 'Only the assigned driver can update wait time';
  end if;
  if p_action in ('start', 'stop') and v_booking.status not in ('arrived', 'in_progress') then
    raise exception using errcode = '22023', message = 'Wait timer is available only after arrival or during the ride';
  end if;
  if p_action = 'adjust' and v_booking.status not in ('arrived', 'in_progress', 'completed') then
    raise exception using errcode = '22023', message = 'Wait time can only be adjusted after arrival, during the ride, or after completion';
  end if;

  select stop_wait_per_minute into v_rate
  from private.pricing_rate_schedule
  where singleton;
  v_rate := coalesce(v_booking.wait_rate_per_minute, v_rate, 0.30);

  if p_action = 'start' then
    v_new_seconds := v_booking.wait_seconds;
    v_new_started_at := coalesce(v_booking.wait_started_at, pg_catalog.clock_timestamp());
  elsif p_action = 'stop' then
    if v_booking.wait_started_at is not null then
      v_elapsed := greatest(0, floor(extract(epoch from (pg_catalog.clock_timestamp() - v_booking.wait_started_at)))::integer);
      v_new_seconds := least(86400, v_booking.wait_seconds + v_elapsed);
    else
      v_new_seconds := v_booking.wait_seconds;
    end if;
    v_new_started_at := null;
  else
    if p_seconds is null or p_seconds < 0 or p_seconds > 86400 then
      raise exception using errcode = '22023', message = 'Wait seconds must be between 0 and 86400';
    end if;
    v_new_seconds := p_seconds;
    v_new_started_at := null;
  end if;

  v_new_fee_cents := least(100000, greatest(0, round((v_new_seconds::numeric / 60.0) * v_rate * 100)::integer));

  update public.bookings
  set wait_started_at = v_new_started_at,
      wait_seconds = v_new_seconds,
      wait_rate_per_minute = v_rate,
      wait_fee_cents = v_new_fee_cents
  where id = p_booking_id;

  return pg_catalog.jsonb_build_object(
    'bookingId', p_booking_id,
    'waitStartedAt', v_new_started_at,
    'waitSeconds', v_new_seconds,
    'waitRatePerMinute', v_rate,
    'waitFeeCents', v_new_fee_cents
  );
end;
$function$;
revoke all on function public.update_booking_wait_timer(uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.update_booking_wait_timer(uuid, text, integer) to authenticated;

commit;
