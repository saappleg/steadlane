alter table public.bookings add column extra_time_failed boolean not null default false;
grant select(extra_time_failed) on public.bookings to authenticated;
create index booking_unpaid_travel on public.bookings(passenger_id) where extra_time_failed;
create function private.block_failed_extra_time() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.bookings where passenger_id=new.passenger_id and extra_time_failed
    and extra_time_paid_at is null and extra_time_refunded_cents=0) then
    raise exception 'Extra travel payment failed';
  end if;
  return new;
end $$;
revoke all on function private.block_failed_extra_time() from public,anon,authenticated,service_role;
create trigger block_failed_extra_time before insert on public.bookings
for each row execute function private.block_failed_extra_time();

create or replace function public.extra_time_payment(p_action text,p_booking uuid,p_passenger uuid default null,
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
  if p_action='failed' and p_amount=i.amount_cents then
    update public.bookings set extra_time_failed=true where id=b.id and payment_status='paid'
      and extra_time_paid_at is null and extra_time_refunded_cents=0;
  elsif p_action='paid' and p_amount=i.amount_cents then
    update public.bookings set extra_time_failed=false,extra_time_paid_at=clock_timestamp() where id=b.id and extra_time_paid_at is null;
  elsif p_action='refund' and p_amount between 1 and i.amount_cents then
    update public.bookings set extra_time_failed=false,extra_time_refunded_cents=greatest(extra_time_refunded_cents,p_amount) where id=b.id;
  else return null;
  end if;
  return jsonb_build_object('recorded',true);
end $$;
revoke all on function public.extra_time_payment(text,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.extra_time_payment(text,uuid,uuid,text,integer) to service_role;
