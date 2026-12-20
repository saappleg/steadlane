begin;
-- A deployment uses one payment environment for its entire ledger.
create table private.solo_payment_mode (
  singleton boolean primary key default true check(singleton),
  live boolean not null unique default false,
  driver_id uuid references public.profiles(id),
  check (not live or driver_id is not null)
);
alter table private.solo_payment_mode enable row level security;
revoke all on private.solo_payment_mode from public,anon,authenticated,service_role;
insert into private.solo_payment_mode default values;

create function private.ride_mode() returns boolean language sql stable security definer set search_path=''
as $$select live from private.solo_payment_mode where singleton$$;
revoke all on function private.ride_mode() from public,anon,authenticated,service_role;

alter table private.booking_payment_attempts add column live boolean not null default false
  references private.solo_payment_mode(live);
alter table private.booking_payment_attempts alter column live set default private.ride_mode();
alter table private.stripe_webhook_events drop constraint stripe_webhook_events_livemode_check,
  add constraint webhook_payment_mode foreign key(livemode) references private.solo_payment_mode(live);
-- Preserve the deployed reconciliation body, including any hosted changes.
do $migration$
declare
  proc regprocedure := 'public.process_stripe_webhook_event(text,text,boolean,uuid,uuid,text,text,integer,integer,integer,integer,text,text,text,text,timestamptz)'::regprocedure;
  src text := pg_get_functiondef(proc);
begin
  if strpos(src,'p_livemode is distinct from false')=0 then raise exception 'Payment processor definition changed'; end if;
  execute replace(src,'p_livemode is distinct from false','p_livemode is distinct from private.ride_mode()');
end;
$migration$;

create function public.solo_payment_ready() returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select from private.solo_payment_mode m
    join public.profiles p on p.id=m.driver_id
    cross join private.live_ride_feature_flags f
    where m.live and p.role='driver' and p.driver_directory_visible and p.driver_directory_display_name is not null
    and f.booking_enabled and f.lifecycle_enabled and f.payments_enabled and not f.weekly_bookings_enabled
    and not f.tips_enabled and not f.tip_settlement_enabled
    and not exists(select from public.profiles where role='driver' and id<>m.driver_id)
    and exists(select from public.driver_weekly_availability where driver_id=m.driver_id))
$$;
revoke all on function public.solo_payment_ready() from public,anon,authenticated;
grant execute on function public.solo_payment_ready() to service_role;

create function private.guard_solo_assignment() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if private.ride_mode() and (new.recurring_series_id is not null or
    (new.assigned_driver_id is not null and new.assigned_driver_id is distinct from
      (select driver_id from private.solo_payment_mode where singleton))) then
    raise exception 'Ride outside solo service';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_solo_assignment() from public,anon,authenticated,service_role;
create trigger guard_solo_assignment before insert or update of assigned_driver_id,recurring_series_id
  on public.bookings for each row execute function private.guard_solo_assignment();

update public.driver_weekly_availability set end_time='24:00'
where start_time='00:00' and end_time='23:59:59.999999';
commit;
