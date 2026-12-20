begin;
create table private.ride_cancellations (
  booking_id uuid primary key references public.bookings,
  driver_id uuid not null references public.profiles,
  cancelled_by uuid not null references public.profiles,
  prior_status text not null,
  attempt_id uuid unique not null references private.booking_payment_attempts,
  fee_cents integer not null check (fee_cents >= 0),
  refund_cents integer not null check (refund_cents > 0),
  requested_at timestamptz not null default now(),
  stripe_refund_id text unique,
  tries smallint not null default 0,
  retry_at timestamptz not null default now(),
  outcome text not null default 'queued' check (outcome in ('queued','submitted','refunded','review'))
);
alter table private.ride_cancellations enable row level security;
revoke all on private.ride_cancellations from public, anon, authenticated, service_role;

create function public.cancel_accepted_ride(p_booking_id uuid,p_expected_status text,p_fee_cents integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  b public.bookings%rowtype;
  a private.booking_payment_attempts%rowtype;
  fee integer;
begin
  select * into b from public.bookings where id=p_booking_id for update;
  if not found or actor is null or (actor<>b.passenger_id and actor is distinct from b.assigned_driver_id) then
    raise exception using errcode='42501',message='Booking not found';
  end if;
  if b.status not in ('assigned','driver_en_route','arrived','in_progress') or b.status is distinct from p_expected_status then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  -- On odd cents the passenger keeps the extra cent.
  fee := case when actor=b.passenger_id and b.status<>'assigned' then b.fare_total_cents/2 else 0 end;
  if p_fee_cents is distinct from fee then raise exception 'Ride changed. Review cancellation again'; end if;
  select * into a from private.booking_payment_attempts where booking_id=b.id order by attempt_number desc limit 1 for update;
  if not found or b.payment_status <> 'paid' or a.status <> 'paid' or a.amount_refunded_cents<>0
     or a.amount_cents<>b.fare_total_cents or a.stripe_payment_intent_id is null then
    raise exception 'Payment still processing. Review cancellation again';
  end if;
  insert into private.ride_cancellations(booking_id,driver_id,cancelled_by,prior_status,attempt_id,fee_cents,refund_cents)
  values(b.id,b.assigned_driver_id,actor,b.status,a.id,fee,a.amount_cents-fee);
  update public.bookings set status='cancelled',cancelled_at=clock_timestamp(),
    assigned_driver_id=null,assigned_at=null,driver_en_route_at=null,arrived_at=null,in_progress_at=null,
    cancellation_reason=case when actor=b.assigned_driver_id then 'Driver cancelled. Full refund requested.'
      when fee=0 then 'Passenger cancelled before departure. Full refund requested.'
      else 'Passenger cancelled after departure. 50% refund requested.' end
    where id=b.id returning * into b;
  return (to_jsonb(b)-'passenger_id')||jsonb_build_object('feeCents',fee,'refundCents',a.amount_cents-fee);
end $$;
revoke all on function public.cancel_accepted_ride(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.cancel_accepted_ride(uuid,text,integer) to authenticated;

create function public.claim_ride_refund() returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.ride_cancellations%rowtype; a private.booking_payment_attempts%rowtype;
begin
  update private.ride_cancellations set outcome='review'
    where outcome='queued' and (requested_at<now()-interval '20 hours' or tries>=10) and retry_at<=now();
  select * into c from private.ride_cancellations where outcome='queued' and retry_at<=now()
    order by requested_at limit 1 for update skip locked;
  if not found then return '{}'::jsonb; end if;
  select * into a from private.booking_payment_attempts where id=c.attempt_id;
  if a.status<>'paid' or a.amount_refunded_cents<>0 or a.stripe_payment_intent_id is null then
    update private.ride_cancellations set outcome='review' where booking_id=c.booking_id;
    return '{}'::jsonb;
  end if;
  update private.ride_cancellations set tries=tries+1,retry_at=now()+interval '5 minutes' where booking_id=c.booking_id;
  return jsonb_build_object('bookingId',c.booking_id,'paymentIntentId',a.stripe_payment_intent_id,'refundCents',c.refund_cents);
end $$;
create function public.note_ride_refund(p_booking_id uuid,p_refund_id text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_refund_id is null or p_refund_id !~ '^re_[a-zA-Z0-9]+$' then raise exception 'Invalid refund'; end if;
  update private.ride_cancellations set stripe_refund_id=p_refund_id,
    outcome=case when outcome='queued' then 'submitted' else outcome end
    where booking_id=p_booking_id and (stripe_refund_id is null or stripe_refund_id=p_refund_id);
  return found;
end $$;
revoke all on function public.claim_ride_refund(), public.note_ride_refund(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_ride_refund(), public.note_ride_refund(uuid,text) to service_role;

-- The payment webhook records cumulative refunds on the attempt before
-- updating the booking. Only reconcile an exact match to our cancellation.
create function private.reconcile_ride_refund() returns trigger language plpgsql security definer set search_path='' as $$
declare paid_back integer; expected integer;
begin
  select a.amount_refunded_cents,c.refund_cents into paid_back,expected
    from private.ride_cancellations c join private.booking_payment_attempts a on a.id=c.attempt_id
    where c.booking_id=new.id and a.status in ('partially_refunded','refunded');
  if found then
    update private.ride_cancellations set outcome=case when paid_back=expected then 'refunded' else 'review' end where booking_id=new.id;
    if paid_back=expected then
      new.payment_status:=case when paid_back=new.fare_total_cents then 'refunded' else 'partially_refunded' end;
    end if;
  end if;
  return new;
end $$;
revoke all on function private.reconcile_ride_refund() from public,anon,authenticated,service_role;
create trigger reconcile_ride_refund before update of payment_status on public.bookings
  for each row when (new.status='cancelled' and new.payment_status='reconciliation_required')
  execute function private.reconcile_ride_refund();
commit;
