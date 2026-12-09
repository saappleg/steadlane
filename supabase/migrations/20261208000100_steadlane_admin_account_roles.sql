begin;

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

create or replace function public.admin_set_account_role(
  p_account_id uuid,
  p_role text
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
revoke all on function public.admin_set_account_role(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_account_role(uuid, text)
  to authenticated;

commit;
