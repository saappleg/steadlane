-- Preset in-ride quick messages between a passenger and the assigned driver.
-- Messages store only an allowlisted template key, never free text.

begin;

create table private.booking_quick_messages (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  sender_role text not null check (sender_role in ('passenger', 'driver')),
  template_key text not null check (template_key in (
    'at_pickup', 'coming_out', 'two_minutes', 'on_my_way',
    'rideshare_zone', 'at_door', 'running_late', 'waiting'
  )),
  client_message_id uuid not null,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (booking_id, sender_id, client_message_id)
);
alter table private.booking_quick_messages enable row level security;
revoke all on table private.booking_quick_messages from public, anon, authenticated, service_role;
create index booking_quick_messages_booking_created_idx
  on private.booking_quick_messages (booking_id, created_at, id);

create or replace function public.send_booking_quick_message(
  p_booking_id uuid, p_template_key text, p_client_message_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_message private.booking_quick_messages%rowtype;
  v_sender_role text;
  v_template_key text := pg_catalog.btrim(coalesce(p_template_key, ''));
  v_recent_count integer;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_booking_id is null or p_client_message_id is null then
    raise exception using errcode = '22023', message = 'Quick message details are invalid';
  end if;
  if v_template_key not in (
    'at_pickup', 'coming_out', 'two_minutes', 'on_my_way',
    'rideshare_zone', 'at_door', 'running_late', 'waiting'
  ) then
    raise exception using errcode = '22023', message = 'Quick message template is invalid';
  end if;
  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Quick message booking not found';
  end if;
  if v_booking.passenger_id = v_user_id then
    v_sender_role := 'passenger';
  elsif v_booking.assigned_driver_id = v_user_id then
    v_sender_role := 'driver';
  else
    raise exception using errcode = '42501', message = 'Quick message access denied';
  end if;
  if v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress') then
    raise exception using errcode = 'P0001', message = 'Quick messages are available only for an active ride.';
  end if;
  select message.* into v_message
  from private.booking_quick_messages as message
  where message.booking_id = p_booking_id
    and message.sender_id = v_user_id
    and message.client_message_id = p_client_message_id;
  if found then
    if v_message.template_key <> v_template_key then
      raise exception using errcode = '22023', message = 'Quick message ID was already used for a different message';
    end if;
    return pg_catalog.jsonb_build_object(
      'id', v_message.id,
      'bookingId', v_message.booking_id,
      'templateKey', v_message.template_key,
      'senderRole', v_message.sender_role,
      'createdAt', v_message.created_at
    );
  end if;
  select pg_catalog.count(*) into v_recent_count
  from private.booking_quick_messages as message
  where message.booking_id = p_booking_id
    and message.sender_id = v_user_id
    and message.created_at > pg_catalog.clock_timestamp() - interval '60 seconds';
  if v_recent_count >= 6 then
    raise exception using errcode = 'P0001', message = 'Too many quick messages. Wait a moment and try again.';
  end if;
  insert into private.booking_quick_messages (
    booking_id, sender_id, sender_role, template_key, client_message_id
  )
  values (p_booking_id, v_user_id, v_sender_role, v_template_key, p_client_message_id)
  on conflict (booking_id, sender_id, client_message_id) do nothing
  returning * into v_message;
  if not found then
    select message.* into v_message
    from private.booking_quick_messages as message
    where message.booking_id = p_booking_id
      and message.sender_id = v_user_id
      and message.client_message_id = p_client_message_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'Quick message could not be saved';
    end if;
    if v_message.template_key <> v_template_key then
      raise exception using errcode = '22023', message = 'Quick message ID was already used for a different message';
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'id', v_message.id,
    'bookingId', v_message.booking_id,
    'templateKey', v_message.template_key,
    'senderRole', v_message.sender_role,
    'createdAt', v_message.created_at
  );
end;
$function$;
revoke all on function public.send_booking_quick_message(uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.send_booking_quick_message(uuid, text, uuid) to authenticated;

create or replace function public.get_booking_quick_messages(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
begin
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_booking_id is null then
    raise exception using errcode = '22023', message = 'Quick message details are invalid';
  end if;
  select booking.* into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Quick message booking not found';
  end if;
  if v_booking.passenger_id <> v_user_id
    and (v_booking.assigned_driver_id is null or v_booking.assigned_driver_id <> v_user_id)
  then
    raise exception using errcode = '42501', message = 'Quick message access denied';
  end if;
  if v_booking.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress', 'completed', 'cancelled') then
    return '[]'::jsonb;
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', recent.id,
          'templateKey', recent.template_key,
          'senderRole', recent.sender_role,
          'createdAt', recent.created_at
        )
        order by recent.created_at, recent.id
      ),
      '[]'::jsonb
    )
    from (
      select message.id, message.template_key, message.sender_role, message.created_at
      from private.booking_quick_messages as message
      where message.booking_id = p_booking_id
      order by message.created_at desc, message.id desc
      limit 50
    ) as recent
  );
end;
$function$;
revoke all on function public.get_booking_quick_messages(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_booking_quick_messages(uuid) to authenticated;

commit;
