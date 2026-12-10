begin;

-- Private append-only access history shared by account-role grants and
-- driver-access application reviews in the dependent migration.
create table if not exists private.driver_access_audit_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  application_id uuid,
  target_account_id uuid not null,
  actor_id uuid not null,
  event_type text not null check (event_type in ('submitted', 'approved', 'declined', 'direct_role_change')),
  source text not null check (source in ('applicant_submission', 'application_review', 'direct_role_grant')),
  outcome text not null check (outcome in ('pending', 'approved', 'declined', 'driver', 'passenger')),
  submission_number integer,
  checks_attested boolean not null default false,
  attested_by uuid,
  attested_at timestamptz,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  constraint driver_access_audit_event_subject_check check (
    (
      event_type in ('submitted', 'approved', 'declined')
      and application_id is not null
      and (
        (event_type = 'submitted' and source = 'applicant_submission')
        or (event_type in ('approved', 'declined') and source in ('application_review', 'direct_role_grant'))
      )
      and submission_number is not null
      and submission_number between 1 and 1000000
      and (
        (event_type = 'submitted' and outcome = 'pending')
        or (event_type = 'approved' and outcome = 'approved')
        or (event_type = 'declined' and outcome = 'declined')
      )
    )
    or (
      event_type = 'direct_role_change'
      and source = 'direct_role_grant'
      and application_id is null
      and submission_number is null
      and outcome in ('driver', 'passenger')
    )
  ),
  constraint driver_access_audit_event_attestation_check check (
    (
      (event_type = 'approved' or (event_type = 'direct_role_change' and outcome = 'driver'))
      and checks_attested
      and attested_by = actor_id
      and attested_at = created_at
    )
    or (
      not checks_attested
      and attested_by is null
      and attested_at is null
      and (event_type in ('submitted', 'declined') or outcome = 'passenger')
    )
  )
);
create index if not exists driver_access_audit_account_history_idx
  on private.driver_access_audit_events (target_account_id, created_at desc, id desc);
create index if not exists driver_access_audit_application_history_idx
  on private.driver_access_audit_events (application_id, created_at desc, id desc)
  where application_id is not null;
alter table private.driver_access_audit_events enable row level security;
revoke all on table private.driver_access_audit_events
  from public, anon, authenticated, service_role;

create or replace function public.admin_list_accounts(
  p_search text default null,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 25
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
  if p_search is not null and (
    pg_catalog.length(p_search) > 120
    or p_search ~ '[[:cntrl:]]'
  ) then
    raise exception using errcode = '22023', message = 'Account search is invalid';
  end if;
  if (p_after_created_at is null) <> (p_after_id is null) then
    raise exception using errcode = '22023', message = 'Account cursor is invalid';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 26 then
    raise exception using errcode = '22023', message = 'Account page size is invalid';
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
    account.id,
    account.email::text,
    profile.full_name,
    profile.role,
    account.email_confirmed_at,
    account.created_at
  from auth.users as account
  join public.profiles as profile on profile.id = account.id
  where (
    v_search is null
    or coalesce(account.email, '') ilike v_search_pattern escape E'\\'
    or coalesce(profile.full_name, '') ilike v_search_pattern escape E'\\'
  )
    and (
      p_after_created_at is null
      or (account.created_at, account.id) < (p_after_created_at, p_after_id)
    )
  order by account.created_at desc, account.id desc
  limit p_limit;
end;
$function$;
revoke all on function public.admin_list_accounts(text, timestamptz, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_accounts(text, timestamptz, uuid, integer)
  to authenticated;

drop function if exists public.admin_set_account_role(uuid, text);
create function public.admin_set_account_role(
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

  update public.profiles as profile
  set role = p_role
  where profile.id = p_account_id;

  v_decision_at := pg_catalog.clock_timestamp();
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
-- The old two-argument signature is dropped above; clients must use the attestation parameter.
revoke all on function public.admin_set_account_role(uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_account_role(uuid, text, boolean)
  to authenticated;

commit;
