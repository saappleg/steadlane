-- Persistent, user-scoped 24/7 support conversations and owner escalation queue.
-- AI remains Worker-gated and can be disabled without losing the human reply path.

begin;

create table private.support_conversations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'escalated', 'resolved')),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.support_conversations enable row level security;
revoke all on table private.support_conversations from public, anon, authenticated, service_role;
create index support_conversations_user_updated_idx on private.support_conversations (user_id, updated_at desc);
create index support_conversations_queue_idx on private.support_conversations (status, updated_at desc);

create table private.support_messages (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  conversation_id uuid not null references private.support_conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'owner')),
  content text not null check (
    pg_catalog.length(pg_catalog.btrim(content)) between 1 and 4000
    and pg_catalog.translate(content, pg_catalog.chr(9) || pg_catalog.chr(10) || pg_catalog.chr(13), '') !~ '[[:cntrl:]]'
  ),
  client_message_id uuid,
  source_message_id uuid references private.support_messages (id) on delete set null,
  requires_human_review boolean,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  check ((role = 'user' and client_message_id is not null and source_message_id is null and requires_human_review is null)
    or (role = 'assistant' and source_message_id is not null and client_message_id is null and requires_human_review is not null)
    or (role = 'owner' and source_message_id is null and client_message_id is null and requires_human_review is null))
);
alter table private.support_messages enable row level security;
revoke all on table private.support_messages from public, anon, authenticated, service_role;
create unique index support_messages_user_client_id_idx on private.support_messages (client_message_id)
  where role = 'user';
create unique index support_messages_assistant_source_idx on private.support_messages (source_message_id)
  where role = 'assistant';
create index support_messages_conversation_created_idx on private.support_messages (conversation_id, created_at);

create or replace function public.submit_support_message(
  p_conversation_id uuid, p_booking_id uuid, p_client_message_id uuid, p_message text
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_conversation private.support_conversations%rowtype;
  v_message private.support_messages%rowtype;
  v_booking_id uuid := p_booking_id;
  v_existing record;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_client_message_id is null or p_message is null or pg_catalog.length(pg_catalog.btrim(p_message)) not between 1 and 2000 then
    raise exception using errcode = '22023', message = 'Support message is invalid';
  end if;
  if p_booking_id is not null and not exists (
    select 1 from public.bookings booking where booking.id = p_booking_id
      and (booking.passenger_id = v_user_id or booking.assigned_driver_id = v_user_id)
  ) then raise exception using errcode = '42501', message = 'Ride request not found'; end if;
  select conversation as thread, message as item into v_existing
  from private.support_messages message
  join private.support_conversations conversation on conversation.id = message.conversation_id
  where message.client_message_id = p_client_message_id and conversation.user_id = v_user_id;
  if found then
    v_conversation := v_existing.thread;
    v_message := v_existing.item;
    if v_message.content <> pg_catalog.btrim(p_message)
      or (p_conversation_id is not null and p_conversation_id <> v_conversation.id)
      or (p_booking_id is not null and p_booking_id is distinct from v_conversation.booking_id) then
      raise exception using errcode = '22023', message = 'Message ID was already used for different support details';
    end if;
    return pg_catalog.jsonb_build_object(
      'conversation', pg_catalog.jsonb_build_object(
        'id', v_conversation.id, 'status', v_conversation.status, 'bookingId', v_conversation.booking_id,
        'createdAt', v_conversation.created_at, 'updatedAt', v_conversation.updated_at
      ),
      'userMessage', pg_catalog.jsonb_build_object(
        'id', v_message.id, 'role', v_message.role, 'content', v_message.content, 'createdAt', v_message.created_at
      )
    );
  end if;
  if p_conversation_id is null then
    insert into private.support_conversations (user_id, booking_id)
    values (v_user_id, p_booking_id) returning * into v_conversation;
  else
    select conversation.* into v_conversation from private.support_conversations conversation
    where conversation.id = p_conversation_id and conversation.user_id = v_user_id for update;
    if not found or v_conversation.status = 'resolved' then
      raise exception using errcode = '42501', message = 'Support conversation is unavailable';
    end if;
    if p_booking_id is not null and v_conversation.booking_id is distinct from p_booking_id then
      raise exception using errcode = '22023', message = 'Support conversation ride does not match';
    end if;
    v_booking_id := v_conversation.booking_id;
  end if;
  insert into private.support_messages (conversation_id, role, content, client_message_id)
  values (v_conversation.id, 'user', pg_catalog.btrim(p_message), p_client_message_id)
  on conflict (client_message_id) where role = 'user' do nothing
  returning * into v_message;
  if not found then
    raise exception using errcode = '22023', message = 'Message ID was already used';
  else
    update private.support_conversations set updated_at = pg_catalog.clock_timestamp()
    where id = v_conversation.id returning * into v_conversation;
  end if;
  return pg_catalog.jsonb_build_object(
    'conversation', pg_catalog.jsonb_build_object(
      'id', v_conversation.id, 'status', v_conversation.status, 'bookingId', v_booking_id,
      'createdAt', v_conversation.created_at, 'updatedAt', v_conversation.updated_at
    ),
    'userMessage', pg_catalog.jsonb_build_object(
      'id', v_message.id, 'role', v_message.role, 'content', v_message.content, 'createdAt', v_message.created_at
    )
  );
end;
$function$;
revoke all on function public.submit_support_message(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_support_message(uuid, uuid, uuid, text) to authenticated;

create or replace function public.append_support_assistant_reply(
  p_conversation_id uuid, p_user_id uuid, p_source_message_id uuid, p_content text, p_escalated boolean
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_conversation private.support_conversations%rowtype;
  v_reply private.support_messages%rowtype;
begin
  if p_conversation_id is null or p_user_id is null or p_source_message_id is null
    or p_content is null or pg_catalog.length(pg_catalog.btrim(p_content)) not between 1 and 2000 then
    raise exception using errcode = '22023', message = 'Assistant reply is invalid';
  end if;
  select conversation.* into v_conversation from private.support_conversations conversation
  where conversation.id = p_conversation_id and conversation.user_id = p_user_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Support conversation not found'; end if;
  if not exists (select 1 from private.support_messages message
    where message.id = p_source_message_id and message.conversation_id = p_conversation_id and message.role = 'user') then
    raise exception using errcode = '22023', message = 'Support reply source is invalid';
  end if;
  insert into private.support_messages (conversation_id, role, content, source_message_id, requires_human_review)
  values (p_conversation_id, 'assistant', pg_catalog.btrim(p_content), p_source_message_id, p_escalated)
  on conflict (source_message_id) where role = 'assistant' do nothing
  returning * into v_reply;
  if not found then
    select message.* into v_reply from private.support_messages message where message.source_message_id = p_source_message_id;
  end if;
  update private.support_conversations set status = case when p_escalated then 'escalated' else status end,
    updated_at = pg_catalog.clock_timestamp() where id = p_conversation_id returning * into v_conversation;
  return pg_catalog.jsonb_build_object(
    'conversation', pg_catalog.jsonb_build_object('id', v_conversation.id, 'status', v_conversation.status,
      'bookingId', v_conversation.booking_id, 'createdAt', v_conversation.created_at, 'updatedAt', v_conversation.updated_at),
    'reply', pg_catalog.jsonb_build_object('id', v_reply.id, 'role', v_reply.role, 'content', v_reply.content,
      'requiresHumanReview', v_reply.requires_human_review, 'createdAt', v_reply.created_at)
  );
end;
$function$;
revoke all on function public.append_support_assistant_reply(uuid, uuid, uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.append_support_assistant_reply(uuid, uuid, uuid, text, boolean) to service_role;

create or replace function public.get_support_conversation(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_conversation private.support_conversations%rowtype;
  v_messages jsonb;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  select conversation.* into v_conversation from private.support_conversations conversation
  where conversation.id = p_conversation_id and conversation.user_id = v_user_id;
  if not found then raise exception using errcode = '42501', message = 'Support conversation not found'; end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', message.id, 'role', message.role, 'content', message.content, 'createdAt', message.created_at
  ) order by message.created_at, message.id), '[]'::jsonb) into v_messages
  from (select * from private.support_messages item where item.conversation_id = v_conversation.id
    order by item.created_at desc, item.id desc limit 200) message;
  return pg_catalog.jsonb_build_object('conversation', pg_catalog.jsonb_build_object(
    'id', v_conversation.id, 'status', v_conversation.status, 'bookingId', v_conversation.booking_id,
    'createdAt', v_conversation.created_at, 'updatedAt', v_conversation.updated_at, 'messages', v_messages
  ));
end;
$function$;
revoke all on function public.get_support_conversation(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_support_conversation(uuid) to authenticated;

create or replace function public.admin_list_support_conversations(
  p_status text, p_before timestamptz, p_before_id uuid, p_limit integer
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_rows jsonb;
  v_next jsonb;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null or not exists (select 1 from public.profiles p where p.id = v_user_id and p.pricing_admin) then
    raise exception using errcode = '42501', message = 'Support administrator required';
  end if;
  if p_status is null or p_status not in ('all', 'open', 'escalated', 'resolved')
    or p_limit is null or p_limit not between 1 and 50
    or (p_before is null) <> (p_before_id is null) then
    raise exception using errcode = '22023', message = 'Support queue query is invalid';
  end if;
  with page as materialized (
    select item.* from private.support_conversations item
    where (p_status = 'all' or item.status = p_status) and (
      p_before is null or (item.updated_at, item.id) < (p_before, p_before_id)
    )
    order by item.updated_at desc, item.id desc
    limit p_limit + 1
  ), visible as materialized (
    select * from page order by updated_at desc, id desc limit p_limit
  ), aggregated as (
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', conversation.id, 'status', conversation.status, 'bookingId', conversation.booking_id,
      'user', pg_catalog.jsonb_build_object('id', conversation.user_id, 'fullName', profile.full_name, 'email', account.email),
      'createdAt', conversation.created_at, 'updatedAt', conversation.updated_at,
      'lastActivityAt', conversation.updated_at
    ) order by conversation.updated_at desc, conversation.id desc), '[]'::jsonb) as rows
    from visible conversation
    join public.profiles profile on profile.id = conversation.user_id
    join auth.users account on account.id = conversation.user_id
  )
  select aggregated.rows,
    (select pg_catalog.count(*) > p_limit from page),
    case when (select pg_catalog.count(*) > p_limit from page) then (
      select pg_catalog.jsonb_build_object('updatedAt', item.updated_at, 'id', item.id)
      from visible item order by item.updated_at asc, item.id asc limit 1
    ) else null::jsonb end
  into v_rows, v_next
  from aggregated;
  return pg_catalog.jsonb_build_object('conversations', v_rows, 'nextCursor', v_next);
end;
$function$;
revoke all on function public.admin_list_support_conversations(text, timestamptz, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_support_conversations(text, timestamptz, uuid, integer) to authenticated;

create or replace function public.admin_get_support_conversation(p_conversation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_conversation private.support_conversations%rowtype;
  v_messages jsonb;
  v_user jsonb;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null or not exists (select 1 from public.profiles p where p.id = v_user_id and p.pricing_admin) then
    raise exception using errcode = '42501', message = 'Support administrator required';
  end if;
  select conversation.* into v_conversation from private.support_conversations conversation where conversation.id = p_conversation_id;
  if not found then raise exception using errcode = 'P0002', message = 'Support conversation not found'; end if;
  select pg_catalog.jsonb_build_object('id', profile.id, 'fullName', profile.full_name, 'email', account.email)
  into v_user from public.profiles profile join auth.users account on account.id = profile.id
  where profile.id = v_conversation.user_id;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', message.id, 'role', message.role, 'content', message.content, 'createdAt', message.created_at
  ) order by message.created_at, message.id), '[]'::jsonb) into v_messages
  from (select * from private.support_messages item where item.conversation_id = v_conversation.id
    order by item.created_at desc, item.id desc limit 200) message;
  return pg_catalog.jsonb_build_object('conversation', pg_catalog.jsonb_build_object(
    'id', v_conversation.id, 'status', v_conversation.status, 'bookingId', v_conversation.booking_id,
    'user', v_user, 'createdAt', v_conversation.created_at, 'updatedAt', v_conversation.updated_at, 'messages', v_messages
  ));
end;
$function$;
revoke all on function public.admin_get_support_conversation(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_get_support_conversation(uuid) to authenticated;

create or replace function public.admin_reply_support_conversation(p_conversation_id uuid, p_message text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_conversation private.support_conversations%rowtype; v_reply private.support_messages%rowtype;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null or not exists (select 1 from public.profiles p where p.id = v_user_id and p.pricing_admin) then
    raise exception using errcode = '42501', message = 'Support administrator required';
  end if;
  if p_message is null or pg_catalog.length(pg_catalog.btrim(p_message)) not between 1 and 2000 then
    raise exception using errcode = '22023', message = 'Support reply is invalid';
  end if;
  select conversation.* into v_conversation from private.support_conversations conversation
  where conversation.id = p_conversation_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Support conversation not found'; end if;
  insert into private.support_messages (conversation_id, role, content)
  values (p_conversation_id, 'owner', pg_catalog.btrim(p_message)) returning * into v_reply;
  update private.support_conversations set status = 'open', updated_at = pg_catalog.clock_timestamp()
  where id = p_conversation_id returning * into v_conversation;
  return pg_catalog.jsonb_build_object('conversationId', v_conversation.id, 'status', v_conversation.status,
    'reply', pg_catalog.jsonb_build_object('id', v_reply.id, 'role', v_reply.role, 'content', v_reply.content, 'createdAt', v_reply.created_at));
end;
$function$;
revoke all on function public.admin_reply_support_conversation(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_reply_support_conversation(uuid, text) to authenticated;

create or replace function public.admin_set_support_conversation_status(p_conversation_id uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_conversation private.support_conversations%rowtype;
begin
  perform private.require_live_ride_feature('support');
  if v_user_id is null or not exists (select 1 from public.profiles p where p.id = v_user_id and p.pricing_admin) then
    raise exception using errcode = '42501', message = 'Support administrator required';
  end if;
  if p_status not in ('open', 'escalated', 'resolved') then raise exception using errcode = '22023', message = 'Support status is invalid'; end if;
  update private.support_conversations set status = p_status, updated_at = pg_catalog.clock_timestamp()
  where id = p_conversation_id returning * into v_conversation;
  if not found then raise exception using errcode = 'P0002', message = 'Support conversation not found'; end if;
  return pg_catalog.jsonb_build_object('conversation', pg_catalog.jsonb_build_object(
    'id', v_conversation.id, 'status', v_conversation.status, 'updatedAt', v_conversation.updated_at));
end;
$function$;
revoke all on function public.admin_set_support_conversation_status(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_support_conversation_status(uuid, text) to authenticated;

-- Keep alert state separate from conversation content. Each escalated rider
-- message gets one durable outbox row and one stable Resend idempotency key.
create table private.support_alert_outbox (
  source_message_id uuid primary key references private.support_messages (id) on delete cascade,
  conversation_id uuid not null references private.support_conversations (id) on delete cascade,
  status text not null check (status in ('sending', 'accepted', 'failed')),
  attempt_count integer not null default 1 check (attempt_count between 1 and 10),
  claim_token uuid not null,
  last_attempt_at timestamptz not null,
  lease_expires_at timestamptz,
  accepted_at timestamptz,
  last_outcome text not null check (last_outcome in ('sending', 'accepted', 'provider_error', 'network_error', 'provider_response_invalid')),
  provider_status integer check (provider_status is null or provider_status between 100 and 599),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);
alter table private.support_alert_outbox enable row level security;
revoke all on table private.support_alert_outbox from public, anon, authenticated, service_role;
create index support_alert_outbox_conversation_created_idx
  on private.support_alert_outbox (conversation_id, created_at desc);

create or replace function public.claim_support_alert(
  p_conversation_id uuid,
  p_source_message_id uuid
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_alert private.support_alert_outbox%rowtype;
  v_claim_token uuid := pg_catalog.gen_random_uuid();
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_conversation_id is null or p_source_message_id is null then
    raise exception using errcode = '22023', message = 'Support alert reference is invalid';
  end if;
  if not exists (
    select 1 from private.support_messages message
    where message.id = p_source_message_id
      and message.conversation_id = p_conversation_id
      and message.role = 'user'
  ) then
    raise exception using errcode = 'P0002', message = 'Support alert source not found';
  end if;

  insert into private.support_alert_outbox (
    source_message_id, conversation_id, status, attempt_count, claim_token,
    last_attempt_at, lease_expires_at, last_outcome
  ) values (
    p_source_message_id, p_conversation_id, 'sending', 1, v_claim_token,
    v_now, v_now + interval '2 minutes', 'sending'
  ) on conflict (source_message_id) do nothing
  returning * into v_alert;

  if found then
    return pg_catalog.jsonb_build_object(
      'claimed', true,
      'status', 'sending',
      'claimToken', v_alert.claim_token,
      'idempotencyKey', 'steadlane-support-escalation/' || p_source_message_id::text
    );
  end if;

  select alert.* into v_alert
  from private.support_alert_outbox alert
  where alert.source_message_id = p_source_message_id
  for update;
  if not found or v_alert.conversation_id <> p_conversation_id then
    raise exception using errcode = 'P0002', message = 'Support alert source not found';
  end if;
  if v_alert.status = 'accepted' then
    return pg_catalog.jsonb_build_object('claimed', false, 'status', 'accepted');
  end if;
  if v_alert.status = 'sending' and v_alert.lease_expires_at > v_now then
    return pg_catalog.jsonb_build_object('claimed', false, 'status', 'pending');
  end if;
  if v_alert.status = 'failed' and v_alert.last_attempt_at > v_now - interval '1 minute' then
    return pg_catalog.jsonb_build_object('claimed', false, 'status', 'pending');
  end if;
  if v_alert.attempt_count >= 10 or v_alert.created_at <= v_now - interval '23 hours' then
    update private.support_alert_outbox
    set status = 'failed', lease_expires_at = null, updated_at = v_now
    where source_message_id = p_source_message_id;
    return pg_catalog.jsonb_build_object('claimed', false, 'status', 'failed');
  end if;

  update private.support_alert_outbox
  set status = 'sending',
      attempt_count = attempt_count + 1,
      claim_token = v_claim_token,
      last_attempt_at = v_now,
      lease_expires_at = v_now + interval '2 minutes',
      last_outcome = 'sending',
      provider_status = null,
      updated_at = v_now
  where source_message_id = p_source_message_id
  returning * into v_alert;
  return pg_catalog.jsonb_build_object(
    'claimed', true,
    'status', 'sending',
    'claimToken', v_alert.claim_token,
    'idempotencyKey', 'steadlane-support-escalation/' || p_source_message_id::text
  );
end;
$function$;
revoke all on function public.claim_support_alert(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.claim_support_alert(uuid, uuid) to service_role;

create or replace function public.record_support_alert_attempt(
  p_source_message_id uuid,
  p_claim_token uuid,
  p_outcome text,
  p_provider_status integer default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_status text;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_source_message_id is null or p_claim_token is null
    or p_outcome is null
    or p_outcome not in ('accepted', 'provider_error', 'network_error', 'provider_response_invalid')
    or (p_provider_status is not null and p_provider_status not between 100 and 599)
    or (p_outcome = 'accepted' and (p_provider_status is null or p_provider_status not between 200 and 299)) then
    raise exception using errcode = '22023', message = 'Support alert result is invalid';
  end if;

  update private.support_alert_outbox
  set status = case when p_outcome = 'accepted' then 'accepted' else 'failed' end,
      last_outcome = p_outcome,
      provider_status = p_provider_status,
      accepted_at = case when p_outcome = 'accepted' then v_now else accepted_at end,
      lease_expires_at = null,
      updated_at = v_now
  where source_message_id = p_source_message_id
    and claim_token = p_claim_token
    and status = 'sending'
  returning status into v_status;

  if not found then
    return pg_catalog.jsonb_build_object('recorded', false, 'status', 'unknown');
  end if;
  return pg_catalog.jsonb_build_object('recorded', true, 'status', v_status);
end;
$function$;
revoke all on function public.record_support_alert_attempt(uuid, uuid, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.record_support_alert_attempt(uuid, uuid, text, integer)
  to service_role;

commit;
