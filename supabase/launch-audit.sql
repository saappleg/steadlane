-- Run as the project owner before and after rehearsal. Returns metadata and counts only.
begin transaction read only;
set local statement_timeout = '15s';

select version from supabase_migrations.schema_migrations order by version;

select status, count(*) as bookings from public.bookings group by status order by status;

select n.nspname as schema_name, c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
       r.actor, has_schema_privilege(r.actor,n.oid,'usage') as schema_usage,
       has_table_privilege(r.actor,c.oid,'select') as full_read,
       has_any_column_privilege(r.actor,c.oid,'select') as any_read,
       has_any_column_privilege(r.actor,c.oid,'insert,update') or
         has_table_privilege(r.actor,c.oid,'delete') as any_write
from pg_class c join pg_namespace n on n.oid=c.relnamespace
cross join (values ('anon'),('authenticated'),('service_role')) r(actor)
where n.nspname in ('public','private') and c.relname in
  ('bookings','booking_contacts','booking_payment_attempts','live_ride_feature_flags','support_messages')
order by 1,2,5;

select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer, p.proconfig as settings,
       has_function_privilege('anon',p.oid,'execute') as anon_exec,
       has_function_privilege('authenticated',p.oid,'execute') as signed_in_exec,
       has_function_privilege('service_role',p.oid,'execute') as service_exec,
       p.prosrc ilike '%booking_payment_attempts%' as mentions_attempts
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','private')
  and (p.proname ~ '(booking|ride|payment|support|pricing|admin|driver|tip)' or p.prosrc ilike '%booking_payment_attempts%')
order by 1,2,3;

select c.oid::regclass as attempts_table, pg_describe_object(d.classid,d.objid,d.objsubid) as dependent
from pg_class c join pg_depend d on d.refclassid='pg_class'::regclass and d.refobjid=c.oid
where c.relname='booking_payment_attempts' and c.relnamespace in ('public'::regnamespace,'private'::regnamespace)
order by 1,2;

do $audit$
declare
  target regclass;
  total bigint;
begin
  foreach target in array array[to_regclass('public.booking_payment_attempts'),
                                to_regclass('private.booking_payment_attempts')] loop
    if target is not null then
      execute format('select count(*) from %s',target) into total;
      raise notice '% count = %', target,total;
    end if;
  end loop;
end;
$audit$;
rollback;
