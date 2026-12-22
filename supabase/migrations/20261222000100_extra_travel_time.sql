-- Older quotes and existing bookings keep their original terms.
alter table public.ride_quotes add column extra_time_v1 boolean not null default false;
grant insert(extra_time_v1) on public.ride_quotes to service_role;
alter table public.bookings
  add column extra_time_v1 boolean not null default false,
  add column travel_pause_seconds integer not null default 0,
  add column extra_travel_seconds integer not null default 0,
  add column extra_time_cents integer not null default 0,
  add column extra_time_paid_at timestamptz,
  add column extra_time_refunded_cents integer not null default 0;
grant select(extra_time_v1, travel_pause_seconds, extra_travel_seconds, extra_time_cents,
             extra_time_paid_at, extra_time_refunded_cents) on public.bookings to authenticated;

create function private.extra_time_fee(seconds_over_grace integer) returns integer
language sql immutable strict set search_path = '' as $$
  select case when seconds_over_grace >= 100 then seconds_over_grace / 2 else 0 end
$$;
revoke all on function private.extra_time_fee(integer) from public, anon, authenticated;
create function private.track_extra_time() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  finish timestamptz;
begin
  if tg_op = 'INSERT' then
    new.extra_time_v1 := coalesce((select q.extra_time_v1 from public.ride_quotes q
      where q.id = new.source_quote_id and q.passenger_id = new.passenger_id),false);
    return new;
  end if;
  if not old.extra_time_v1 or old.status <> 'in_progress' then return new; end if;
  -- Count only real timer overlap, never a pre-pickup wait or a manual edit.
  finish := coalesce(new.completed_at, clock_timestamp());
  if old.wait_started_at is not null and (new.wait_started_at is null or new.status='completed') then
    new.travel_pause_seconds := old.travel_pause_seconds +
      greatest(0,floor(extract(epoch from finish - greatest(old.wait_started_at,old.in_progress_at)))::integer);
  end if;
  if new.status='completed' and new.completed_at is not null and old.in_progress_at is not null then
    if old.wait_started_at is not null then
      new.wait_seconds := least(86400,old.wait_seconds + greatest(0,floor(extract(epoch from finish-old.wait_started_at))::integer));
      new.wait_fee_cents := least(100000,round(new.wait_seconds*coalesce(new.wait_rate_per_minute,0.30)*100/60)::integer);
      new.wait_started_at := null;
    end if;
    new.extra_travel_seconds := greatest(0,floor(extract(epoch from finish-old.in_progress_at))::integer
      - new.travel_pause_seconds - (old.duration_minutes+5)*60);
    new.extra_time_cents := private.extra_time_fee(new.extra_travel_seconds);
  end if;
  return new;
end $$;
revoke all on function private.track_extra_time() from public, anon, authenticated;
-- Runs after bookings_apply_lifecycle_timestamps.
create trigger zz_track_extra_time before insert or update of status, wait_started_at on public.bookings
for each row execute function private.track_extra_time();

create table private.extra_time_intents(
  booking_id uuid primary key references public.bookings(id),
  intent_id text unique not null check (intent_id ~ '^pi_[A-Za-z0-9]+$'),
  amount_cents integer not null check(amount_cents between 50 and 99999999)
);
revoke all on private.extra_time_intents from public, anon, authenticated;
create function public.extra_time_payment(p_action text,p_booking uuid,p_passenger uuid default null,
  p_intent text default null,p_amount integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings%rowtype;
  i private.extra_time_intents%rowtype;
begin
  select * into b from public.bookings where id=p_booking for update;
  if not found or not b.extra_time_v1 or b.status <> 'completed' or b.extra_time_cents < 50 then
    return null;
  end if;
  select * into i from private.extra_time_intents where booking_id=b.id;
  if p_action in ('read','bind') then
    if b.passenger_id is distinct from p_passenger or b.payment_status is distinct from 'paid'
       or b.payment_method is distinct from 'card' or b.extra_time_paid_at is not null
       or b.extra_time_refunded_cents > 0 then return null; end if;
    if p_action='bind' then
      if p_amount is distinct from b.extra_time_cents or p_intent is null then return null; end if;
      if i.intent_id is null then
        insert into private.extra_time_intents values(b.id,p_intent,p_amount) returning * into i;
      end if;
      if i.intent_id <> p_intent then return null; end if;
    end if;
    return jsonb_build_object('amountCents',b.extra_time_cents,'intent',i.intent_id);
  end if;
  if i.intent_id is null or i.intent_id is distinct from p_intent or i.amount_cents <> b.extra_time_cents then return null; end if;
  if p_action='paid' and p_amount=i.amount_cents then
    update public.bookings set extra_time_paid_at=clock_timestamp() where id=b.id and extra_time_paid_at is null;
  elsif p_action='refund' and p_amount between 1 and i.amount_cents then
    update public.bookings set extra_time_refunded_cents=greatest(extra_time_refunded_cents,p_amount) where id=b.id;
  else return null;
  end if;
  return jsonb_build_object('recorded',true);
end $$;
revoke all on function public.extra_time_payment(text,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.extra_time_payment(text,uuid,uuid,text,integer) to service_role;
