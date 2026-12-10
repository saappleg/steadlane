-- Owner-reviewed access requests for the Steadlane driver portal.
-- Depends on 20261207084744_steadlane_live_rides.sql and
-- 20261208000100_steadlane_admin_account_roles.sql (pricing_admin and private audit history).
-- This application grants app access only; it is not a legal driver qualification check.

begin;

create table private.driver_access_applications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  applicant_id uuid not null unique references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  submission_count integer not null default 1 check (submission_count between 1 and 1000000),
  submitted_at timestamptz not null default pg_catalog.clock_timestamp(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  constraint driver_access_application_review_state_check check (
    (status = 'pending' and reviewed_at is null and reviewed_by is null)
    or (status in ('approved', 'declined') and reviewed_at is not null)
  )
);

create index driver_access_applications_page_idx
  on private.driver_access_applications (status, submitted_at desc, id desc);
create index driver_access_applications_submitted_idx
  on private.driver_access_applications (submitted_at desc, id desc);

alter table private.driver_access_audit_events
  add constraint driver_access_audit_events_application_fk
  foreign key (application_id)
  references private.driver_access_applications (id)
  on delete cascade;

alter table private.driver_access_applications enable row level security;
revoke all on table private.driver_access_applications
  from public, anon, authenticated, service_role;

-- This helper is intentionally private. Callers can only reach it through the
-- caller-scoped applicant RPC; its history output is capped to 40 events.
create or replace function private.driver_access_application_payload(p_application_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'id', application.id,
    'status', application.status,
    'submitted_at', application.submitted_at,
    'reviewed_at', application.reviewed_at,
    'submission_count', application.submission_count,
    'checks_attested', coalesce((
      select event.checks_attested
      from private.driver_access_audit_events as event
      where event.application_id = application.id and event.event_type = 'approved'
      order by event.created_at desc, event.id desc
      limit 1
    ), false),
    'attested_at', (
      select event.attested_at
      from private.driver_access_audit_events as event
      where event.application_id = application.id and event.event_type = 'approved'
      order by event.created_at desc, event.id desc
      limit 1
    ),
    'history', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'status', recent.event_type,
          'submission_number', recent.submission_number,
          'created_at', recent.created_at,
          'checks_attested', recent.checks_attested,
          'attested_at', recent.attested_at
        ) order by recent.created_at asc, recent.id asc
      )
      from (
        select event.id, event.event_type, event.submission_number, event.created_at,
          event.checks_attested, event.attested_at
        from private.driver_access_audit_events as event
        where event.application_id = application.id
        order by event.created_at desc, event.id desc
        limit 40
      ) as recent
    ), '[]'::jsonb),
    'history_has_more', exists (
      select 1
      from private.driver_access_audit_events as event
      where event.application_id = application.id
      order by event.created_at desc, event.id desc
      offset 40
      limit 1
    )
  )
  from private.driver_access_applications as application
  where application.id = p_application_id;
$function$;
revoke all on function private.driver_access_application_payload(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.get_my_driver_access_application()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_application_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  select application.id
  into v_application_id
  from private.driver_access_applications as application
  where application.applicant_id = v_user_id;

  if v_application_id is null then
    return null;
  end if;
  return private.driver_access_application_payload(v_application_id);
end;
$function$;
revoke all on function public.get_my_driver_access_application()
  from public, anon, authenticated, service_role;
grant execute on function public.get_my_driver_access_application()
  to authenticated;

create or replace function public.submit_driver_access_application()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_application_id uuid;
  v_status text;
  v_submission_count integer;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  -- Serialize a submission with owner role changes and other submissions.
  select profile.role
  into v_role
  from public.profiles as profile
  where profile.id = v_user_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Account profile not found';
  end if;
  if v_role = 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver access is already enabled';
  end if;
  if v_role <> 'passenger' then
    raise exception using errcode = '22023', message = 'Passenger account is required';
  end if;

  select application.id, application.status, application.submission_count
  into v_application_id, v_status, v_submission_count
  from private.driver_access_applications as application
  where application.applicant_id = v_user_id
  for update;

  if not found then
    insert into private.driver_access_applications (applicant_id)
    values (v_user_id)
    returning id, status, submission_count
    into v_application_id, v_status, v_submission_count;

    insert into private.driver_access_audit_events (
      application_id, target_account_id, actor_id, event_type, source, outcome, submission_number
    ) values (
      v_application_id, v_user_id, v_user_id, 'submitted', 'applicant_submission', 'pending', v_submission_count
    );
  elsif v_status = 'pending' then
    -- A retry does not duplicate a pending request or its audit history.
    null;
  elsif v_status = 'approved' then
    raise exception using errcode = 'P0001', message = 'Driver access application is already approved';
  else
    v_submission_count := v_submission_count + 1;
    if v_submission_count > 1000000 then
      raise exception using errcode = '22023', message = 'Driver access resubmission limit reached';
    end if;
    update private.driver_access_applications as application
    set status = 'pending',
        submission_count = v_submission_count,
        submitted_at = pg_catalog.clock_timestamp(),
        reviewed_at = null,
        reviewed_by = null
    where application.id = v_application_id;

    insert into private.driver_access_audit_events (
      application_id, target_account_id, actor_id, event_type, source, outcome, submission_number
    ) values (
      v_application_id, v_user_id, v_user_id, 'submitted', 'applicant_submission', 'pending', v_submission_count
    );
  end if;

  return private.driver_access_application_payload(v_application_id);
end;
$function$;
revoke all on function public.submit_driver_access_application()
  from public, anon, authenticated, service_role;
grant execute on function public.submit_driver_access_application()
  to authenticated;

create or replace function public.admin_list_driver_access_applications(
  p_status text default 'pending',
  p_search text default null,
  p_after_submitted_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 26
)
returns table (
  id uuid,
  account_id uuid,
  email text,
  full_name text,
  status text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  email_confirmed_at timestamptz,
  created_at timestamptz,
  checks_attested boolean,
  attested_at timestamptz,
  attested_by uuid
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_search text := nullif(pg_catalog.btrim(p_search), '');
  v_search_pattern text;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.profiles as administrator
    where administrator.id = v_user_id
      and administrator.pricing_admin
  ) then
    raise exception using errcode = '42501', message = 'Account administrator required';
  end if;
  if p_status is null or p_status not in ('pending', 'approved', 'declined', 'all') then
    raise exception using errcode = '22023', message = 'Application status is invalid';
  end if;
  if p_search is not null and (
    pg_catalog.length(p_search) > 120
    or p_search ~ '[[:cntrl:]]'
  ) then
    raise exception using errcode = '22023', message = 'Application search is invalid';
  end if;
  if (p_after_submitted_at is null) <> (p_after_id is null) then
    raise exception using errcode = '22023', message = 'Application cursor is invalid';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 26 then
    raise exception using errcode = '22023', message = 'Application page size is invalid';
  end if;

  if v_search is not null then
    v_search_pattern :=
      '%' ||
      pg_catalog.replace(
        pg_catalog.replace(
          pg_catalog.replace(v_search, E'\\', E'\\\\'),
          '%',
          E'\\%'
        ),
        '_',
        E'\\_'
      ) ||
      '%';
  end if;

  return query
  select
    application.id,
    account.id,
    account.email::text,
    profile.full_name,
    application.status,
    application.submitted_at,
    application.reviewed_at,
    account.email_confirmed_at,
    account.created_at,
    coalesce(attestation.checks_attested, false),
    attestation.attested_at,
    attestation.attested_by
  from private.driver_access_applications as application
  join auth.users as account on account.id = application.applicant_id
  join public.profiles as profile on profile.id = application.applicant_id
  left join lateral (
    select event.checks_attested, event.attested_at, event.attested_by
    from private.driver_access_audit_events as event
    where event.application_id = application.id and event.event_type = 'approved'
    order by event.created_at desc, event.id desc
    limit 1
  ) as attestation on true
  where (p_status = 'all' or application.status = p_status)
    and (
      v_search is null
      or coalesce(account.email, '') ilike v_search_pattern escape E'\\'
      or coalesce(profile.full_name, '') ilike v_search_pattern escape E'\\'
    )
    and (
      p_after_submitted_at is null
      or (application.submitted_at, application.id) < (p_after_submitted_at, p_after_id)
    )
  order by application.submitted_at desc, application.id desc
  limit p_limit;
end;
$function$;
revoke all on function public.admin_list_driver_access_applications(text, text, timestamptz, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_driver_access_applications(text, text, timestamptz, uuid, integer)
  to authenticated;

create or replace function public.admin_review_driver_access_application(
  p_application_id uuid,
  p_decision text,
  p_checks_attested boolean default false
)
returns table (
  id uuid,
  account_id uuid,
  email text,
  full_name text,
  status text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  email_confirmed_at timestamptz,
  created_at timestamptz,
  checks_attested boolean,
  attested_at timestamptz,
  attested_by uuid
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_applicant_id uuid;
  v_profile_role text;
  v_application_status text;
  v_submission_count integer;
  v_submitted_at timestamptz;
  v_reviewed_at timestamptz;
  v_email text;
  v_full_name text;
  v_email_confirmed_at timestamptz;
  v_created_at timestamptz;
  v_checks_attested boolean;
  v_attested_at timestamptz;
  v_attested_by uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.profiles as administrator
    where administrator.id = v_user_id
      and administrator.pricing_admin
  ) then
    raise exception using errcode = '42501', message = 'Account administrator required';
  end if;
  if p_application_id is null or p_decision is null or p_decision not in ('approved', 'declined') then
    raise exception using errcode = '22023', message = 'Application decision is invalid';
  end if;
  if p_decision = 'approved' and p_checks_attested is not true then
    raise exception using errcode = 'P0001', message = 'Owner attestation is required for driver approval';
  end if;
  if p_decision = 'declined' and p_checks_attested is not false then
    raise exception using errcode = '22023', message = 'Declined applications cannot include an approval attestation';
  end if;

  select application.applicant_id
  into v_applicant_id
  from private.driver_access_applications as application
  where application.id = p_application_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Driver access application not found';
  end if;
  if p_decision = 'approved' and v_applicant_id = v_user_id then
    raise exception using errcode = 'P0001', message = 'Administrators cannot grant themselves driver access';
  end if;

  -- Match the profile-first lock order used by submission and account-role RPCs.
  select profile.role
  into v_profile_role
  from public.profiles as profile
  where profile.id = v_applicant_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Account profile not found';
  end if;

  select application.status, application.submission_count, application.submitted_at
  into v_application_status, v_submission_count, v_submitted_at
  from private.driver_access_applications as application
  where application.id = p_application_id
    and application.applicant_id = v_applicant_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Driver access application not found';
  end if;
  if v_application_status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Driver access application is no longer pending';
  end if;

  select account.email::text, account.email_confirmed_at, account.created_at
  into v_email, v_email_confirmed_at, v_created_at
  from auth.users as account
  where account.id = v_applicant_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Account not found';
  end if;
  if p_decision = 'approved' and v_email_confirmed_at is null then
    raise exception using errcode = 'P0001', message = 'Account email not confirmed';
  end if;

  select profile.full_name
  into v_full_name
  from public.profiles as profile
  where profile.id = v_applicant_id;

  v_reviewed_at := pg_catalog.clock_timestamp();
  if p_decision = 'approved' then
    update public.profiles as profile
    set role = 'driver'
    where profile.id = v_applicant_id;
  end if;

  update private.driver_access_applications as application
  set status = p_decision,
      reviewed_at = v_reviewed_at,
      reviewed_by = v_user_id
  where application.id = p_application_id;

  insert into private.driver_access_audit_events (
    application_id, target_account_id, actor_id, event_type, source, outcome,
    submission_number, created_at,
    checks_attested, attested_by, attested_at
  ) values (
    p_application_id,
    v_applicant_id,
    v_user_id,
    p_decision,
    'application_review',
    p_decision,
    v_submission_count,
    v_reviewed_at,
    p_checks_attested,
    case when p_checks_attested then v_user_id else null end,
    case when p_checks_attested then v_reviewed_at else null end
  );

  v_checks_attested := p_checks_attested;
  v_attested_by := case when p_checks_attested then v_user_id else null end;
  v_attested_at := case when p_checks_attested then v_reviewed_at else null end;

  return query
  select
    p_application_id,
    v_applicant_id,
    v_email,
    v_full_name,
    p_decision,
    v_submitted_at,
    v_reviewed_at,
    v_email_confirmed_at,
    v_created_at,
    v_checks_attested,
    v_attested_at,
    v_attested_by;
end;
$function$;
revoke all on function public.admin_review_driver_access_application(uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_review_driver_access_application(uuid, text, boolean)
  to authenticated;

-- Keep direct account grants consistent with application state. If a pending
-- application exists, the same atomic role change approves it and adds the
-- owner attestation to that applicant's history.
create or replace function public.admin_set_account_role(
  p_account_id uuid,
  p_role text,
  p_checks_attested boolean
)
returns table (
  id uuid,
  email text,
  full_name text,
  role text,
  email_confirmed_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_full_name text;
  v_current_role text;
  v_email_confirmed_at timestamptz;
  v_created_at timestamptz;
  v_unapproved_application_id uuid;
  v_submission_count integer;
  v_has_unapproved_application boolean := false;
  v_decision_at timestamptz;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if not exists (
    select 1
    from public.profiles as administrator
    where administrator.id = v_user_id
      and administrator.pricing_admin
  ) then
    raise exception using errcode = '42501', message = 'Account administrator required';
  end if;
  if p_account_id is null or p_role is null or p_role not in ('passenger', 'driver') then
    raise exception using errcode = '22023', message = 'Account role is invalid';
  end if;
  if p_role = 'driver' and p_checks_attested is not true then
    raise exception using errcode = 'P0001', message = 'Owner attestation is required for driver role assignment';
  end if;
  if p_role = 'passenger' and p_checks_attested is not false then
    raise exception using errcode = '22023', message = 'Passenger role changes cannot include a driver attestation';
  end if;
  if p_role = 'driver' and p_account_id = v_user_id then
    raise exception using errcode = 'P0001', message = 'Administrators cannot grant themselves driver access';
  end if;

  select
    account.email::text,
    profile.full_name,
    profile.role,
    account.email_confirmed_at,
    account.created_at
  into
    v_email,
    v_full_name,
    v_current_role,
    v_email_confirmed_at,
    v_created_at
  from auth.users as account
  join public.profiles as profile on profile.id = account.id
  where account.id = p_account_id
  for update of profile;

  if not found then
    raise exception using errcode = 'P0002', message = 'Account not found';
  end if;
  if v_email_confirmed_at is null then
    raise exception using errcode = 'P0001', message = 'Account email not confirmed';
  end if;
  if p_role = 'passenger'
    and v_current_role = 'driver'
    and (
      exists (
        select 1
        from public.bookings as booking
        where booking.assigned_driver_id = p_account_id
          and booking.status in ('assigned', 'driver_en_route', 'arrived', 'in_progress')
      )
      or exists (
        select 1
        from private.booking_dispatch_candidates as candidate
        join public.bookings as booking on booking.id = candidate.booking_id
        where candidate.driver_id = p_account_id
          and candidate.state = 'offered'
          and booking.status = 'pending'
      )
    )
  then
    raise exception using errcode = 'P0001', message = 'Driver has an active ride or pending offer';
  end if;

  if p_role = 'driver' then
    select application.id, application.submission_count
    into v_unapproved_application_id, v_submission_count
    from private.driver_access_applications as application
    where application.applicant_id = p_account_id
      and application.status in ('pending', 'declined')
    for update;
    v_has_unapproved_application := found;
  end if;

  v_decision_at := pg_catalog.clock_timestamp();
  update public.profiles as profile
  set role = p_role
  where profile.id = p_account_id;

  if v_has_unapproved_application then
    update private.driver_access_applications as application
    set status = 'approved',
        reviewed_at = v_decision_at,
        reviewed_by = v_user_id
    where application.id = v_unapproved_application_id;

    insert into private.driver_access_audit_events (
      application_id,
      target_account_id,
      actor_id,
      event_type,
      source,
      outcome,
      submission_number,
      created_at,
      checks_attested,
      attested_by,
      attested_at
    ) values (
      v_unapproved_application_id,
      p_account_id,
      v_user_id,
      'approved',
      'direct_role_grant',
      'approved',
      v_submission_count,
      v_decision_at,
      true,
      v_user_id,
      v_decision_at
    );
  else
    insert into private.driver_access_audit_events (
      target_account_id,
      actor_id,
      event_type,
      source,
      outcome,
      created_at,
      checks_attested,
      attested_by,
      attested_at
    ) values (
      p_account_id,
      v_user_id,
      'direct_role_change',
      'direct_role_grant',
      p_role,
      v_decision_at,
      p_checks_attested,
      case when p_checks_attested then v_user_id else null end,
      case when p_checks_attested then v_decision_at else null end
    );
  end if;

  return query
  select
    p_account_id,
    v_email,
    v_full_name,
    p_role,
    v_email_confirmed_at,
    v_created_at;
end;
$function$;
revoke all on function public.admin_set_account_role(uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_account_role(uuid, text, boolean)
  to authenticated;

commit;
