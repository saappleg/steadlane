begin;
-- Lax JSONPath array unwrapping can reject valid coordinate pairs. Validate
-- each pair explicitly and reject nulls, strings and out-of-bounds values.
create function private.valid_route_line(line jsonb)
returns boolean language sql immutable strict set search_path = ''
as $$
  select case
    when line->>'type' is distinct from 'LineString' then false
    when jsonb_typeof(line->'coordinates') is distinct from 'array' then false
    when jsonb_array_length(line->'coordinates') not between 2 and 10000 then false
    else not exists (
      select 1 from jsonb_array_elements(line->'coordinates') as coords(pt)
      where case
        when jsonb_typeof(pt) is distinct from 'array' then true
        when jsonb_typeof(pt->0) is distinct from 'number'
          or jsonb_typeof(pt->1) is distinct from 'number' then true
        else (pt->>0)::numeric not between -180 and 180
          or (pt->>1)::numeric not between -90 and 90
      end
    )
  end
$$;
revoke all on function private.valid_route_line(jsonb) from public, anon, authenticated;
grant execute on function private.valid_route_line(jsonb) to service_role;
alter table public.ride_quotes drop constraint ride_quotes_route_geometry_check,
  add constraint ride_quotes_route_geometry_check check (private.valid_route_line(route_geometry));
alter table public.bookings drop constraint bookings_route_geometry_check,
  add constraint bookings_route_geometry_check check (private.valid_route_line(route_geometry));

-- Retire superseded entry points without removing legacy records or triggers.
do $$
begin
  if to_regprocedure('public.process_stripe_webhook_event(text,text,boolean,uuid,text,text,integer,integer,text,text)') is not null then
    revoke execute on function public.process_stripe_webhook_event(text,text,boolean,uuid,text,text,integer,integer,text,text) from public,anon,authenticated,service_role;
  end if;
  if to_regprocedure('public.expire_unlinked_booking_checkout_attempt(uuid)') is not null then
    revoke execute on function public.expire_unlinked_booking_checkout_attempt(uuid) from public,anon,authenticated,service_role;
  end if;
  if to_regclass('public.booking_payment_attempts') is not null then
    revoke all on public.booking_payment_attempts from public,anon,authenticated,service_role;
  end if;
end $$;
revoke execute on function public.set_booking_payment_method(uuid[],text) from public,anon,authenticated;
commit;
