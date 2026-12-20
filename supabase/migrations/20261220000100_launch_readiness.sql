begin;
-- These three RPCs were individually revoked during the closed beta.
-- Restore only the reviewed replacements. Legacy checkout/status paths stay closed.
revoke all on function public.respond_to_booking(uuid,text), public.cancel_booking(uuid),
  public.cancel_recurring_booking_series(uuid) from public,anon,service_role;
grant execute on function public.respond_to_booking(uuid,text), public.cancel_booking(uuid),
  public.cancel_recurring_booking_series(uuid) to authenticated;

update private.pricing_rate_schedule
set per_mile=1.00, schedule_version=schedule_version+1, updated_at=clock_timestamp(), changed_by=null
where singleton and schedule_version=1 and per_mile=1.80;

-- PostgreSQL accepts 24:00 as an exclusive end bound, never a pickup start.
create or replace function public.set_driver_availability(p_availability jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_window jsonb;
  v_day smallint;
  v_start time without time zone;
  v_end time without time zone;
  v_day_text text;
  v_start_text text;
  v_end_text text;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  select profile.role into v_role
  from public.profiles as profile
  where profile.id = v_user_id;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;

  if p_availability is null then
    raise exception using errcode = '22023', message = 'Availability must have at most seven windows';
  end if;
  if pg_catalog.jsonb_typeof(p_availability) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Availability must have at most seven windows';
  end if;
  if pg_catalog.jsonb_array_length(p_availability) > 7 then
    raise exception using errcode = '22023', message = 'Availability must have at most seven windows';
  end if;

  delete from public.driver_weekly_availability as availability
  where availability.driver_id = v_user_id;

  for v_window in
    select item.value
    from pg_catalog.jsonb_array_elements(p_availability) as item(value)
  loop
    if pg_catalog.jsonb_typeof(v_window) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'Availability windows must be objects';
    end if;
    v_day_text := v_window ->> 'day_of_week';
    v_start_text := v_window ->> 'start_time';
    v_end_text := v_window ->> 'end_time';
    if v_day_text !~ '^[1-7]$'
      or v_start_text !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
      or v_end_text <> '24:00' and v_end_text !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
    then
      raise exception using errcode = '22023', message = 'Availability fields are invalid';
    end if;
    v_day := v_day_text::smallint;
    v_start := v_start_text::time;
    v_end := v_end_text::time;
    if v_start >= v_end then
      raise exception using errcode = '22023', message = 'Availability windows cannot cross midnight';
    end if;
    insert into public.driver_weekly_availability (driver_id, day_of_week, start_time, end_time)
    values (v_user_id, v_day, v_start, v_end);
  end loop;
end;
$function$;

revoke all on function public.set_driver_availability(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_driver_availability(jsonb) to authenticated;
commit;
