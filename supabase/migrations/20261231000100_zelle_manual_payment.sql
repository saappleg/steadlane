-- Add manually verified Zelle payments to the existing direct payment flow.
-- Zelle has no generic merchant authorization API. Only an owner can confirm
-- receipt, and the same database acceptance guards used for Cash App apply.
begin;
alter table public.bookings drop constraint bookings_payment_method_check;
alter table public.bookings add constraint bookings_payment_method_check
  check (payment_method is null or payment_method in ('card','cash','wallet','paypal','venmo','cash_app','zelle'));
alter table public.direct_payments drop constraint direct_payments_provider_check;
alter table public.direct_payments add constraint direct_payments_provider_check
  check (provider in ('paypal','venmo','cash_app','zelle'));
alter table private.cancellation_charges drop constraint cancellation_charges_payment_method_check;
alter table private.cancellation_charges add constraint cancellation_charges_payment_method_check
  check (payment_method in ('cash','paypal','venmo'));


create or replace function public.set_booking_payment_method(
  p_booking_ids uuid[],
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_result jsonb;
  v_count integer := 0;
  v_method public.rider_payment_methods%rowtype;
  v_wallet public.rider_wallets%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_available bigint;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role not in ('passenger', 'driver') then
    raise exception using errcode = 'P0001', message = 'Customer account required';
  end if;
  if p_booking_ids is null
    or pg_catalog.cardinality(p_booking_ids) not between 1 and 100
    or p_payment_method is null
    or p_payment_method not in ('card', 'cash', 'wallet', 'paypal', 'venmo', 'cash_app', 'zelle')
  then
    raise exception using errcode = '22023', message = 'Payment method details are invalid';
  end if;
  if (select pg_catalog.count(distinct booking_id) from pg_catalog.unnest(p_booking_ids) as input(booking_id))
    <> pg_catalog.cardinality(p_booking_ids)
  then
    raise exception using errcode = '22023', message = 'Ride request list contains duplicates';
  end if;

  for v_booking in
    select booking.* from public.bookings as booking
    where booking.id = any(p_booking_ids) and booking.passenger_id = v_uid
    order by booking.id for update
  loop
    v_count := v_count + 1;
    if v_booking.status <> 'pending' then
      raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
    end if;
    if v_booking.recurring_series_id is not null then
      if p_payment_method <> 'card' then
        raise exception using errcode = 'P0001', message = 'Weekly rides require in-app card authorization';
      end if;
      perform private.require_live_ride_feature('weekly_bookings');
      perform private.require_live_ride_feature('payments');
    end if;
    if v_booking.payment_method is not null
      and v_booking.payment_method <> p_payment_method
      and v_booking.payment_status not in ('authorization_failed', 'authorization_expired')
    then
      raise exception using errcode = 'P0001', message = 'Payment method already selected';
    end if;
    if v_booking.payment_method = p_payment_method
      and v_booking.payment_status not in ('authorization_failed', 'authorization_expired')
    then
      continue;
    end if;

    if v_booking.payment_method = 'wallet' then
      select * into v_hold from private.wallet_holds
      where booking_id = v_booking.id and status = 'held' for update;
      if found then
        update public.rider_wallets
        set held_cents = held_cents - v_hold.amount_cents, updated_at = pg_catalog.clock_timestamp()
        where user_id = v_uid and held_cents >= v_hold.amount_cents;
        update private.wallet_holds
        set status = 'released', updated_at = pg_catalog.clock_timestamp()
        where booking_id = v_booking.id;
      end if;
    end if;

    if p_payment_method = 'card' then
      perform private.require_live_ride_feature('payments');
      update public.bookings
      set payment_method = 'card', payment_status = 'authorization_pending',
          payment_authorized_at = null, payment_received_at = null,
          payment_received_by = null, backup_payment_method_id = null
      where id = v_booking.id;
    elsif p_payment_method = 'wallet' then
      if v_booking.amount_due_cents not between 100 and 500000 then
        raise exception using errcode = 'P0001', message = 'Stored fare is not payable';
      end if;
      insert into public.rider_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
      select * into v_wallet from public.rider_wallets where user_id = v_uid for update;
      v_available := v_wallet.balance_cents - v_wallet.held_cents;
      if v_available < v_booking.amount_due_cents then
        raise exception using errcode = 'P0001', message = 'Wallet balance is too low for this ride';
      end if;
      update public.rider_wallets
      set held_cents = held_cents + v_booking.amount_due_cents, updated_at = pg_catalog.clock_timestamp()
      where user_id = v_uid;
      insert into private.wallet_holds (booking_id, user_id, amount_cents, captured_cents, status)
      values (v_booking.id, v_uid, v_booking.amount_due_cents, 0, 'held')
      on conflict (booking_id) do update
        set amount_cents = excluded.amount_cents, captured_cents = 0,
            status = 'held', updated_at = pg_catalog.clock_timestamp();
      update public.bookings
      set payment_method = 'wallet', payment_status = 'authorized',
          payment_authorized_at = pg_catalog.clock_timestamp(),
          payment_received_at = null, payment_received_by = null,
          backup_payment_method_id = null
      where id = v_booking.id;
    elsif p_payment_method = 'cash' then
      select method.* into v_method from public.rider_payment_methods as method
      where method.user_id = v_uid and method.removed_at is null
        and (method.exp_year > extract(year from current_date)::integer
          or (method.exp_year = extract(year from current_date)::integer
            and method.exp_month >= extract(month from current_date)::integer))
      order by method.is_default desc, method.created_at desc limit 1;
      if not found then
        raise exception using errcode = 'P0001', message = 'A verified backup payment method is required for cash rides';
      end if;
      update public.bookings
      set payment_method = 'cash', payment_status = 'due_on_arrival',
          payment_authorized_at = null, payment_received_at = null,
          payment_received_by = null, backup_payment_method_id = v_method.id
      where id = v_booking.id;
    else
      update public.bookings
      set payment_method = p_payment_method, payment_status = 'authorization_pending',
          payment_authorized_at = null, payment_received_at = null,
          payment_received_by = null, backup_payment_method_id = null
      where id = v_booking.id;
    end if;
  end loop;

  if v_count <> pg_catalog.cardinality(p_booking_ids) then
    raise exception using errcode = '42501', message = 'One or more ride requests were not found';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(booking) order by booking.pickup_at), '[]'::jsonb)
  into v_result
  from public.bookings as booking
  where booking.id = any(p_booking_ids) and booking.passenger_id = v_uid;
  return pg_catalog.jsonb_build_object('bookings', v_result);
end
$$;

create or replace function public.prepare_direct_payment(p_booking_id uuid, p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_booking public.bookings%rowtype;
  v_direct public.direct_payments%rowtype;
  v_code text;
begin
  if p_provider is null or p_provider not in ('paypal', 'venmo', 'cash_app', 'zelle') then
    raise exception using errcode = '22023', message = 'Choose a supported direct payment method';
  end if;
  select * into v_booking from public.bookings
  where id = p_booking_id and passenger_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if v_booking.payment_method <> p_provider then
    raise exception using errcode = 'P0001', message = 'Payment method does not match this ride';
  end if;
  if v_booking.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer pending';
  end if;
  if v_booking.payment_status = 'authorized' then
    raise exception using errcode = 'P0001', message = 'Payment is already complete';
  end if;
  if v_booking.payment_status <> 'authorization_pending' then
    raise exception using errcode = 'P0001', message = 'Ride payment is not ready for direct payment';
  end if;
  if v_booking.amount_due_cents not between 100 and 500000 then
    raise exception using errcode = 'P0001', message = 'Stored fare is not payable';
  end if;
  select * into v_direct from public.direct_payments
  where booking_id = p_booking_id and provider = p_provider
    and status in ('pending', 'pending_verification', 'authorized')
  order by created_at desc limit 1;
  if found then
    return pg_catalog.jsonb_build_object(
      'paymentId', v_direct.id, 'receiptCode', v_direct.receipt_code,
      'amountCents', v_direct.amount_cents, 'provider', v_direct.provider,
      'status', v_direct.status, 'providerOrderId', v_direct.provider_order_id,
      'paymentLink', v_direct.payment_link
    );
  end if;
  v_code := 'SL-' || upper(substr(md5(pg_catalog.gen_random_uuid()::text), 1, 10));
  insert into public.direct_payments (user_id, purpose, booking_id, provider, amount_cents, receipt_code)
  values (v_uid, 'ride', p_booking_id, p_provider, v_booking.amount_due_cents, v_code)
  returning * into v_direct;
  return pg_catalog.jsonb_build_object(
    'paymentId', v_direct.id, 'receiptCode', v_direct.receipt_code,
    'amountCents', v_direct.amount_cents, 'provider', v_direct.provider,
    'status', v_direct.status, 'providerOrderId', v_direct.provider_order_id,
    'paymentLink', v_direct.payment_link
  );
end
$$;

create or replace function public.cancel_accepted_ride(p_booking_id uuid, p_expected_status text, p_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  b public.bookings%rowtype;
  a private.booking_payment_attempts%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_wallet public.rider_wallets%rowtype;
  v_direct public.direct_payments%rowtype;
  fee integer;
  refund integer;
  v_method text;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or actor is null or (actor <> b.passenger_id and actor is distinct from b.assigned_driver_id) then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  if b.status not in ('assigned', 'driver_en_route', 'arrived', 'in_progress') or b.status is distinct from p_expected_status then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  fee := case
    when actor = b.assigned_driver_id or b.status = 'assigned' then 0
    when b.status = 'driver_en_route' then b.amount_due_cents / 2
    else b.amount_due_cents
  end;
  if p_fee_cents is distinct from fee then
    raise exception 'Ride changed. Review cancellation again';
  end if;
  v_method := b.payment_method;

  if v_method = 'card' then
    select * into a from private.booking_payment_attempts
    where booking_id = b.id order by attempt_number desc limit 1 for update;
    if not found or b.payment_status <> (case when b.incremental_hold then 'authorized' else 'paid' end)
      or a.status <> b.payment_status or a.amount_refunded_cents <> 0
      or a.amount_cents <> b.amount_due_cents or a.stripe_payment_intent_id is null
    then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    refund := case when b.incremental_hold then 0 else a.amount_cents - fee end;
    insert into private.ride_cancellations(booking_id, driver_id, cancelled_by, prior_status, attempt_id, fee_cents, refund_cents, outcome)
    values (b.id, b.assigned_driver_id, actor, b.status, a.id, fee, refund,
      case when refund > 0 then 'queued' else 'refunded' end);
    update public.bookings
    set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
        assigned_driver_id = null, assigned_at = null, driver_on_other_ride_at = null,
        driver_en_route_at = null, arrived_at = null, in_progress_at = null,
        cancellation_reason = case
          when b.incremental_hold and fee = 0 then 'No fee. Card hold release requested.'
          when b.incremental_hold then 'Cancellation fee will be taken from the card hold.'
          when actor = b.assigned_driver_id then 'Driver cancelled. Full refund requested.'
          when fee = 0 then 'Passenger cancelled before departure. Full refund requested.'
          when refund > 0 then 'Passenger cancelled after departure. 50% refund requested.'
          else 'Passenger cancelled after driver arrived. Full fare charged.'
        end
    where id = b.id returning * into b;
    return (pg_catalog.to_jsonb(b) - 'passenger_id') || pg_catalog.jsonb_build_object(
      'feeCents', fee, 'refundCents', refund, 'paymentMethod', 'card');
  end if;

  if v_method = 'wallet' then
    if b.payment_status <> 'authorized' then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    select * into v_hold from private.wallet_holds
    where booking_id = b.id and status = 'held' for update;
    if not found or v_hold.amount_cents <> b.amount_due_cents then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    select * into v_wallet from public.rider_wallets where user_id = v_hold.user_id for update;
    if v_wallet.balance_cents < fee or v_wallet.held_cents < v_hold.amount_cents then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
    refund := v_hold.amount_cents - fee;
    update public.rider_wallets
    set balance_cents = balance_cents - fee, held_cents = held_cents - v_hold.amount_cents,
        updated_at = pg_catalog.clock_timestamp()
    where user_id = v_hold.user_id returning * into v_wallet;
    update private.wallet_holds
    set status = case when fee > 0 then 'captured' else 'released' end,
        captured_cents = fee, updated_at = pg_catalog.clock_timestamp()
    where booking_id = b.id;
    if fee > 0 then
      insert into public.wallet_transactions
        (user_id, booking_id, kind, amount_cents, balance_after_cents, provider, note)
      values
        (v_hold.user_id, b.id, 'cancellation_fee', -fee, v_wallet.balance_cents,
         'wallet', 'Late cancellation fee');
    end if;
    update public.bookings
    set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
        assigned_driver_id = null, assigned_at = null, driver_on_other_ride_at = null,
        driver_en_route_at = null, arrived_at = null, in_progress_at = null,
        payment_status = case when fee > 0 then 'paid' else 'cancelled' end,
        payment_authorized_at = case when fee > 0 then payment_authorized_at else null end,
        cancellation_reason = case when fee = 0 then 'No fee. Wallet hold released.'
          else 'Cancellation fee taken from Steadlane Wallet.' end
    where id = b.id returning * into b;
    return (pg_catalog.to_jsonb(b) - 'passenger_id') || pg_catalog.jsonb_build_object(
      'feeCents', fee, 'refundCents', refund, 'paymentMethod', 'wallet', 'walletChargedCents', fee);
  end if;

  -- Cash and direct account payments.
  if v_method = 'cash' then
    if b.payment_status not in ('due_on_arrival', 'received') or b.backup_payment_method_id is null then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
  elsif v_method in ('paypal', 'venmo', 'cash_app', 'zelle') then
    select * into v_direct from public.direct_payments
    where booking_id = b.id and provider = v_method and status = 'authorized'
    order by created_at desc limit 1 for update;
    if b.payment_status <> 'authorized' or not found then
      raise exception 'Payment still processing. Review cancellation again';
    end if;
  else
    raise exception 'Payment still processing. Review cancellation again';
  end if;

  if v_method = 'cash' and fee > 0 then
    insert into private.cancellation_charges
      (booking_id, user_id, payment_method, amount_cents, provider, backup_payment_method_id)
    values (b.id, b.passenger_id, 'cash', fee, 'stripe', b.backup_payment_method_id)
    on conflict (booking_id) do nothing;
  elsif v_method in ('paypal', 'venmo') and fee > 0 then
    insert into private.cancellation_charges
      (booking_id, user_id, payment_method, amount_cents, provider, provider_reference)
    values (b.id, b.passenger_id, v_method, fee, v_method, v_direct.provider_authorization_id)
    on conflict (booking_id) do nothing;
  elsif v_method in ('paypal', 'venmo') and fee = 0 then
    insert into private.direct_capture_queue (booking_id, payment_id, kind)
    values (b.id, v_direct.id, 'void') on conflict (booking_id) do nothing;
  elsif v_method in ('cash_app', 'zelle') then
    update public.direct_payments
    set status = case when fee > 0 then 'captured' else 'voided' end,
        captured_at = case when fee > 0 then pg_catalog.clock_timestamp() else null end,
        updated_at = pg_catalog.clock_timestamp()
    where id = v_direct.id;
  end if;

  update public.bookings
  set status = 'cancelled', cancelled_at = pg_catalog.clock_timestamp(),
      assigned_driver_id = null, assigned_at = null, driver_on_other_ride_at = null,
      driver_en_route_at = null, arrived_at = null, in_progress_at = null,
      payment_status = case
        when fee = 0 then 'cancelled'
        when v_method in ('cash_app', 'zelle') then 'paid'
        else payment_status
      end,
      cancellation_reason = case
        when fee = 0 and v_method in ('paypal', 'venmo') then 'No fee. Direct payment authorization release requested.'
        when fee = 0 and v_method = 'cash_app' then 'No fee. Cash App refund review required.'
        when fee = 0 and v_method = 'zelle' then 'No fee. Zelle refund review required.'
        when fee = 0 then 'No fee. Ride cancelled.'
        when v_method = 'cash' then 'Cash cancellation fee will be charged to the backup payment method.'
        when v_method = 'cash_app' then 'Cancellation fee retained from Cash App payment. Review any remaining balance for refund.'
        when v_method = 'zelle' then 'Cancellation fee retained from Zelle payment. Review any remaining balance for refund.'
        else 'Cancellation fee will be charged to the direct payment authorization.'
      end
  where id = b.id returning * into b;
  return (pg_catalog.to_jsonb(b) - 'passenger_id') || pg_catalog.jsonb_build_object(
    'feeCents', fee, 'refundCents', 0, 'paymentMethod', v_method,
    'cancellationChargeQueued', fee > 0 and v_method in ('cash', 'paypal', 'venmo'));
end
$$;

create or replace function public.respond_to_booking(p_booking_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_existing_decision text;
  v_booking public.bookings%rowtype;
  v_local_pickup timestamp without time zone;
  v_ready boolean := false;
begin
  perform private.require_live_ride_feature('booking');
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_decision is null or p_decision not in ('accept', 'decline') then
    raise exception using errcode = '22023', message = 'Decision must be accept or decline';
  end if;
  select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid for share;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select response.decision into v_existing_decision
  from public.driver_responses as response
  where response.booking_id = p_booking_id and response.driver_id = v_uid;
  if found then
    if v_existing_decision <> p_decision then
      raise exception using errcode = 'P0001', message = 'Driver decision already recorded';
    end if;
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
  end if;
  if v_booking.status <> 'pending'
    or not exists (
      select 1 from private.booking_dispatch_candidates as candidate
      where candidate.booking_id = p_booking_id
        and candidate.driver_id = v_uid and candidate.state = 'offered'
    )
  then
    raise exception using errcode = 'P0001', message = 'Ride request is no longer offered to this driver';
  end if;

  v_ready := case v_booking.payment_method
    when 'cash' then v_booking.payment_status = 'due_on_arrival'
      and v_booking.backup_payment_method_id is not null
      and exists (
        select 1 from public.rider_payment_methods as method
        where method.id = v_booking.backup_payment_method_id
          and method.user_id = v_booking.passenger_id
          and method.removed_at is null
          and (method.exp_year > extract(year from current_date)::integer
            or (method.exp_year = extract(year from current_date)::integer
              and method.exp_month >= extract(month from current_date)::integer))
      )
    when 'wallet' then v_booking.payment_status = 'authorized'
    when 'card' then v_booking.payment_status = 'authorized'
      and v_booking.payment_authorized_at is not null
      and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      and v_booking.payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
    when 'paypal' then v_booking.payment_status = 'authorized'
      and v_booking.payment_authorized_at is not null
      and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      and v_booking.payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = 'paypal' and d.status = 'authorized')
    when 'venmo' then v_booking.payment_status = 'authorized'
      and v_booking.payment_authorized_at is not null
      and v_booking.payment_authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      and v_booking.payment_authorized_at < pg_catalog.clock_timestamp() + interval '2 minutes'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = 'venmo' and d.status = 'authorized')
    when 'cash_app' then v_booking.payment_status = 'authorized'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = v_booking.payment_method and d.verified_by is not null and d.status in ('authorized', 'captured'))
    when 'zelle' then v_booking.payment_status = 'authorized'
      and exists (select 1 from public.direct_payments d where d.booking_id = v_booking.id
        and d.provider = v_booking.payment_method and d.verified_by is not null and d.status in ('authorized', 'captured'))
    else false
  end;
  if p_decision = 'accept' and not v_ready then
    raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
  end if;

  if p_decision = 'accept' then
    v_local_pickup := v_booking.pickup_at at time zone 'America/New_York';
    perform 1 from public.driver_weekly_availability as availability
    where availability.driver_id = v_uid
      and availability.day_of_week = extract(isodow from v_local_pickup)::smallint
      and v_local_pickup::time >= availability.start_time
      and v_local_pickup::time < availability.end_time
    for share;
    if not found or not private.driver_available_for_booking(p_booking_id, v_uid) then
      raise exception using errcode = 'P0001', message = 'Driver is not available for this pickup';
    end if;
  end if;

  insert into public.driver_responses (booking_id, driver_id, decision)
  values (p_booking_id, v_uid, p_decision);
  if p_decision = 'accept' then
    update private.booking_dispatch_candidates
    set state = 'accepted', responded_at = pg_catalog.clock_timestamp()
    where booking_id = p_booking_id and driver_id = v_uid and state = 'offered';
    update public.bookings
    set status = 'assigned', assigned_driver_id = v_uid, assigned_at = pg_catalog.clock_timestamp()
    where id = p_booking_id returning * into v_booking;
  else
    update private.booking_dispatch_candidates
    set state = 'declined', responded_at = pg_catalog.clock_timestamp()
    where booking_id = p_booking_id and driver_id = v_uid and state = 'offered';
    perform private.advance_booking_dispatch(p_booking_id);
    select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
    insert into public.booking_activity (booking_id, actor_id, event_type, status, detail)
    values (p_booking_id, v_uid, 'dispatch_updated', v_booking.status,
      case when v_booking.dispatch_status = 'cancelled_no_drivers'
        then 'No directory-listed drivers are available for this pickup time.'
        else 'A driver declined this request. Steadlane is checking the next listed driver.' end);
  end if;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;

create or replace function private.guard_booking_payment_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_authorization_ok boolean := false;
begin
  if old.status = 'pending' and new.status = 'assigned' then
    if new.payment_method = 'card' then
      select exists (
        select 1
        from private.booking_payment_attempts as attempt
        where attempt.booking_id = new.id
          and attempt.status = 'authorized'
          and attempt.amount_cents = (new.fare_total_cents - new.loyalty_discount_cents)
          and attempt.currency = pg_catalog.lower(new.currency)
          and attempt.authorization_expires_at > pg_catalog.clock_timestamp() + interval '2 minutes'
          and attempt.authorized_at > pg_catalog.clock_timestamp() - interval '6 days 23 hours'
      ) into v_authorization_ok;
      if new.payment_status <> 'authorized'
        or new.payment_authorized_at is null
        or new.payment_authorized_at <= pg_catalog.clock_timestamp() - interval '6 days 23 hours'
        or not v_authorization_ok
      then
        raise exception using errcode = 'P0001', message = 'A fresh card authorization is required before accepting this ride';
      end if;
    elsif new.payment_method = 'cash' then
      if new.payment_status <> 'due_on_arrival' or new.backup_payment_method_id is null or not exists (
        select 1 from public.rider_payment_methods as method
        where method.id = new.backup_payment_method_id
          and method.user_id = new.passenger_id
          and method.removed_at is null
          and (method.exp_year > extract(year from current_date)::integer
            or (method.exp_year = extract(year from current_date)::integer
              and method.exp_month >= extract(month from current_date)::integer))
      ) then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method = 'wallet' then
      if new.payment_status <> 'authorized' or not exists (
        select 1 from private.wallet_holds as hold
        where hold.booking_id = new.id and hold.status = 'held'
          and hold.amount_cents = (new.fare_total_cents - new.loyalty_discount_cents)
      ) then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method in ('paypal', 'venmo') then
      if new.payment_status <> 'authorized'
        or new.payment_authorized_at is null
        or new.payment_authorized_at <= pg_catalog.clock_timestamp() - interval '6 days 23 hours'
        or new.payment_authorized_at > pg_catalog.clock_timestamp() + interval '2 minutes'
        or not exists (
          select 1 from public.direct_payments as direct
          where direct.booking_id = new.id and direct.provider = new.payment_method
            and direct.status = 'authorized'
        )
      then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    elsif new.payment_method in ('cash_app', 'zelle') then
      if new.payment_status <> 'authorized' or not exists (
        select 1 from public.direct_payments as direct
        where direct.booking_id = new.id and direct.provider = new.payment_method and direct.verified_by is not null
          and direct.status in ('authorized', 'captured')
      ) then
        raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
      end if;
    else
      raise exception using errcode = 'P0001', message = 'Payment is not ready for driver acceptance';
    end if;
  end if;

  if old.status = 'pending' and new.status = 'cancelled' then
    if new.payment_status not in ('paid', 'partially_refunded', 'refunded', 'reconciliation_required') then
      new.payment_status := 'cancelled';
    end if;
    new.payment_received_at := null;
    new.payment_received_by := null;
  end if;
  return new;
end;
$function$;

create or replace function public.submit_direct_payment_reference(p_booking_id uuid, p_provider text, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.payment_customer_uid();
  v_direct public.direct_payments%rowtype;
begin
  if p_provider is null or p_provider not in ('cash_app', 'zelle') then
    raise exception using errcode = '22023', message = 'Only manual payments use a payment reference';
  end if;
  if p_reference is null or p_reference !~ '^[A-Za-z0-9._-]{4,80}$' then
    raise exception using errcode = '22023', message = 'Enter a valid payment reference';
  end if;
  select * into v_direct from public.direct_payments
  where booking_id = p_booking_id and user_id = v_uid and purpose = 'ride'
    and provider = p_provider and status = 'pending' for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Manual payment not found or already submitted';
  end if;
  update public.direct_payments
  set status = 'pending_verification', provider_reference = p_reference,
      updated_at = pg_catalog.clock_timestamp()
  where id = v_direct.id;
  return pg_catalog.jsonb_build_object('paymentId', v_direct.id, 'status', 'pending_verification',
    'reference', p_reference, 'receiptCode', v_direct.receipt_code);
end
$$;

create or replace function public.list_pending_direct_verifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select pg_catalog.jsonb_agg(entry order by entry ->> 'createdAt')
    from (
      select pg_catalog.jsonb_build_object(
        'kind', 'ride', 'provider', d.provider, 'id', d.id, 'userId', d.user_id, 'amountCents', d.amount_cents,
        'reference', d.provider_reference, 'receiptCode', d.receipt_code,
        'bookingId', d.booking_id, 'topupId', null, 'createdAt', d.created_at
      ) as entry
      from public.direct_payments as d
      where d.provider in ('cash_app', 'zelle') and d.purpose = 'ride' and d.status = 'pending_verification'
      union all
      select pg_catalog.jsonb_build_object(
        'kind', 'wallet_topup', 'provider', t.provider, 'id', t.id, 'userId', t.user_id, 'amountCents', t.amount_cents,
        'reference', t.provider_reference, 'receiptCode', t.receipt_code,
        'bookingId', null, 'topupId', t.id, 'createdAt', t.created_at
      ) as entry
      from public.wallet_topups as t
      where t.provider = 'cash_app' and t.status = 'pending_verification'
    ) as pending
  ), '[]'::jsonb);
end
$$;

create or replace function public.resolve_cash_app_verification(
  p_kind text,
  p_id uuid,
  p_approve boolean,
  p_verified_by uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_direct public.direct_payments%rowtype;
  v_booking public.bookings%rowtype;
  v_topup public.wallet_topups%rowtype;
  v_completed jsonb;
begin
  if p_kind is null or p_kind not in ('ride', 'wallet_topup') or p_id is null or p_approve is null then
    raise exception using errcode = '22023', message = 'Cash App verification details are invalid';
  end if;
  if p_kind = 'ride' then
    select * into v_direct from public.direct_payments
    where id = p_id and provider in ('cash_app', 'zelle') and purpose = 'ride' for update;
    if not found or v_direct.status <> 'pending_verification' then
      return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_pending');
    end if;
    select * into v_booking from public.bookings where id = v_direct.booking_id for update;
    if not found then return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_found'); end if;
    if p_approve then
      if v_booking.status <> 'pending' or v_booking.payment_method <> v_direct.provider
        or v_booking.payment_status <> 'authorization_pending'
      then
        return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'booking_changed');
      end if;
      update public.direct_payments
      set status = 'authorized', provider_authorization_id = provider_reference,
          authorized_at = pg_catalog.clock_timestamp(), verified_by = p_verified_by,
          updated_at = pg_catalog.clock_timestamp()
      where id = v_direct.id;
      update public.bookings
      set payment_status = 'authorized', payment_authorized_at = pg_catalog.clock_timestamp()
      where id = v_booking.id;
      return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'ride', 'id', v_direct.id,
        'provider', v_direct.provider, 'approved', true, 'bookingId', v_booking.id, 'userId', v_direct.user_id,
        'amountCents', v_direct.amount_cents, 'receiptCode', v_direct.receipt_code);
    end if;
    update public.direct_payments
    set status = 'failed', verified_by = p_verified_by, updated_at = pg_catalog.clock_timestamp()
    where id = v_direct.id;
    update public.bookings
    set payment_status = 'authorization_failed', payment_authorized_at = null
    where id = v_booking.id and payment_status = 'authorization_pending';
    return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'ride', 'id', v_direct.id,
      'provider', v_direct.provider, 'approved', false, 'bookingId', v_booking.id, 'userId', v_direct.user_id,
      'amountCents', v_direct.amount_cents, 'receiptCode', v_direct.receipt_code);
  end if;

  select * into v_topup from public.wallet_topups
  where id = p_id and provider = 'cash_app' for update;
  if not found or v_topup.status <> 'pending_verification' then
    return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_pending');
  end if;
  if p_approve then
    v_completed := public.complete_wallet_topup(v_topup.id, 'cash_app', v_topup.provider_reference, v_topup.amount_cents);
    if coalesce((v_completed ->> 'recorded')::boolean, false) is not true then
      return pg_catalog.jsonb_build_object('resolved', false, 'reason', 'not_payable');
    end if;
    return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'wallet_topup', 'id', v_topup.id,
      'approved', true, 'userId', v_topup.user_id, 'amountCents', v_topup.amount_cents,
      'receiptCode', v_topup.receipt_code, 'balanceCents', v_completed -> 'balanceCents');
  end if;
  update public.wallet_topups
  set status = 'failed', updated_at = pg_catalog.clock_timestamp()
  where id = v_topup.id;
  return pg_catalog.jsonb_build_object('resolved', true, 'kind', 'wallet_topup', 'id', v_topup.id,
    'approved', false, 'userId', v_topup.user_id, 'amountCents', v_topup.amount_cents,
    'receiptCode', v_topup.receipt_code);
end
$$;

create or replace function private.enforce_card_only_and_weekly_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.payment_method is not null
    and new.payment_method not in ('card', 'cash', 'wallet', 'paypal', 'venmo', 'cash_app', 'zelle')
  then
    raise exception using errcode = 'P0001', message = 'Choose a supported payment method';
  end if;
  if new.recurring_series_id is not null then
    perform private.require_live_ride_feature('weekly_bookings');
    perform private.require_live_ride_feature('payments');
  end if;
  return new;
end
$$;

create or replace function public.update_booking_lifecycle(p_booking_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_booking public.bookings%rowtype;
  v_allowed boolean := false;
  v_hold private.wallet_holds%rowtype;
  v_wallet public.rider_wallets%rowtype;
  v_rate integer := 1500;
  v_cut integer;
  v_direct public.direct_payments%rowtype;
  v_account public.loyalty_accounts%rowtype;
  v_earn_rate integer;
  v_earn integer;
begin
  perform private.require_live_ride_feature('lifecycle');
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null or p_status is null then
    raise exception using errcode = '22023', message = 'Lifecycle status is invalid';
  end if;
  select profile.role into v_role from public.profiles as profile where profile.id = v_uid;
  if not found or v_role <> 'driver' then
    raise exception using errcode = 'P0001', message = 'Driver role required';
  end if;
  select booking.* into v_booking from public.bookings as booking
  where booking.id = p_booking_id and booking.assigned_driver_id = v_uid for update;
  if not found then
    raise exception using errcode = '42501', message = 'Assigned ride not found';
  end if;
  if p_status = v_booking.status then
    return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
  end if;
  v_allowed := (v_booking.status = 'assigned' and p_status = 'driver_en_route')
    or (v_booking.status = 'driver_en_route' and p_status = 'arrived')
    or (v_booking.status = 'arrived' and p_status = 'in_progress')
    or (v_booking.status = 'in_progress' and p_status = 'completed');
  if not v_allowed then
    raise exception using errcode = 'P0001', message = 'Invalid lifecycle transition';
  end if;
  if v_booking.status = 'arrived' and p_status = 'in_progress'
    and v_booking.pickup_distance_miles is not null and v_booking.pickup_distance_miles > 0
    and v_booking.pickup_fee_approved_at is null
  then
    raise exception using errcode = 'P0001', message = 'Passenger must approve the pickup distance fee before starting the ride';
  end if;

  update public.bookings as booking
  set status = p_status,
      driver_on_other_ride_at = case when p_status = 'driver_en_route' then null else booking.driver_on_other_ride_at end,
      pickup_fee_cents = case
        when p_status = 'completed' and booking.pickup_distance_miles is not null
          and booking.pickup_fee_approved_at is not null
          then least(100000, greatest(0, round(booking.pickup_distance_miles * booking.pickup_rate_per_mile * 100)::integer))
        else booking.pickup_fee_cents
      end
  where booking.id = p_booking_id
  returning * into v_booking;

  if p_status = 'completed' then
    if v_booking.payment_method = 'cash' and v_booking.payment_status in ('due_on_arrival', 'received') then
      update public.bookings
      set payment_status = 'received',
          payment_received_at = coalesce(payment_received_at, pg_catalog.clock_timestamp()),
          payment_received_by = coalesce(payment_received_by, v_uid)
      where id = v_booking.id;
      select cash_commission_rate_bps into v_rate from private.payment_settings where singleton;
      v_cut := round(v_booking.amount_due_cents * coalesce(v_rate, 1500) / 10000.0)::integer;
      if v_cut > 0 and not exists (
        select 1 from public.driver_ledger dl
        where dl.booking_id = v_booking.id and dl.entry_type = 'cash_commission'
      ) then
        insert into public.driver_ledger
          (driver_id, booking_id, entry_type, amount_cents, fare_cents, commission_rate_bps, description)
        values
          (v_uid, v_booking.id, 'cash_commission', -v_cut, v_booking.amount_due_cents,
           coalesce(v_rate, 1500), 'Platform commission on cash fare collected by driver');
      end if;
    elsif v_booking.payment_method = 'wallet' and v_booking.payment_status = 'authorized' then
      select * into v_hold from private.wallet_holds
      where booking_id = v_booking.id and status = 'held' for update;
      if found then
        select * into v_wallet from public.rider_wallets where user_id = v_hold.user_id for update;
        if v_wallet.balance_cents >= v_hold.amount_cents and v_wallet.held_cents >= v_hold.amount_cents then
          update public.rider_wallets
          set balance_cents = balance_cents - v_hold.amount_cents,
              held_cents = held_cents - v_hold.amount_cents,
              updated_at = pg_catalog.clock_timestamp()
          where user_id = v_hold.user_id returning * into v_wallet;
          update private.wallet_holds
          set status = 'captured', captured_cents = amount_cents, updated_at = pg_catalog.clock_timestamp()
          where booking_id = v_booking.id;
          insert into public.wallet_transactions
            (user_id, booking_id, kind, amount_cents, balance_after_cents, provider, note)
          values
            (v_hold.user_id, v_booking.id, 'ride_charge', -v_hold.amount_cents,
             v_wallet.balance_cents, 'wallet', 'Ride fare ' || v_booking.id::text);
          update public.bookings set payment_status = 'paid' where id = v_booking.id;
        else
          update public.bookings set payment_status = 'reconciliation_required' where id = v_booking.id;
        end if;
      else
        update public.bookings set payment_status = 'reconciliation_required' where id = v_booking.id;
      end if;
    elsif v_booking.payment_method in ('paypal', 'venmo') and v_booking.payment_status = 'authorized' then
      select * into v_direct from public.direct_payments
      where booking_id = v_booking.id and status = 'authorized'
      order by created_at desc limit 1;
      if found then
        insert into private.direct_capture_queue (booking_id, payment_id, kind, amount_cents)
        values (v_booking.id, v_direct.id, 'capture', v_booking.amount_due_cents)
        on conflict (booking_id) do nothing;
      else
        update public.bookings set payment_status = 'reconciliation_required' where id = v_booking.id;
      end if;
    elsif v_booking.payment_method in ('cash_app', 'zelle') and v_booking.payment_status = 'authorized' then
      update public.direct_payments
      set status = 'captured', captured_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
      where booking_id = v_booking.id and provider = v_booking.payment_method and status = 'authorized';
      update public.bookings set payment_status = 'paid' where id = v_booking.id;
    end if;
    -- Steadlane Bucks reward: a percentage of the fare paid with rewards applied.
    select earn_rate_bps into v_earn_rate from private.loyalty_settings where singleton;
    v_earn := (v_booking.amount_due_cents * coalesce(v_earn_rate, 500)) / 10000;
    if v_earn >= 1 and not exists (
      select 1 from public.loyalty_ledger as ledger
      where ledger.booking_id = v_booking.id and ledger.kind = 'ride_reward'
    ) then
      insert into public.loyalty_accounts (user_id) values (v_booking.passenger_id)
      on conflict (user_id) do nothing;
      select * into v_account from public.loyalty_accounts
      where user_id = v_booking.passenger_id for update;
      update public.loyalty_accounts
      set bucks_balance_cents = bucks_balance_cents + v_earn,
          lifetime_earned_cents = lifetime_earned_cents + v_earn,
          updated_at = pg_catalog.clock_timestamp()
      where user_id = v_booking.passenger_id
      returning * into v_account;
      insert into public.loyalty_ledger
        (user_id, booking_id, kind, amount_cents, balance_after_cents, note)
      values
        (v_booking.passenger_id, v_booking.id, 'ride_reward', v_earn,
         v_account.bucks_balance_cents, 'Steadlane Bucks earned on ride');
    end if;
    select booking.* into v_booking from public.bookings as booking where booking.id = p_booking_id;
  end if;
  return pg_catalog.to_jsonb(v_booking) - 'passenger_id';
end
$$;

create or replace function public.release_cancelled_booking_funds(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings%rowtype;
  v_hold private.wallet_holds%rowtype;
  v_direct public.direct_payments%rowtype;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or b.status <> 'cancelled' then
    return pg_catalog.jsonb_build_object('released', false);
  end if;
  if b.payment_method = 'wallet' then
    select * into v_hold from private.wallet_holds
    where booking_id = b.id and status = 'held' for update;
    if found then
      update public.rider_wallets
      set held_cents = held_cents - v_hold.amount_cents, updated_at = pg_catalog.clock_timestamp()
      where user_id = v_hold.user_id and held_cents >= v_hold.amount_cents;
      update private.wallet_holds
      set status = 'released', updated_at = pg_catalog.clock_timestamp()
      where booking_id = b.id;
      return pg_catalog.jsonb_build_object('released', true, 'paymentMethod', 'wallet');
    end if;
  elsif b.payment_method in ('paypal', 'venmo', 'cash_app', 'zelle') then
    select * into v_direct from public.direct_payments
    where booking_id = b.id and status in ('pending', 'pending_verification', 'authorized')
    order by created_at desc limit 1 for update;
    if found then
      if v_direct.status = 'authorized' and v_direct.provider in ('paypal', 'venmo') then
        insert into private.direct_capture_queue (booking_id, payment_id, kind)
        values (b.id, v_direct.id, 'void') on conflict (booking_id) do nothing;
        return pg_catalog.jsonb_build_object('released', true, 'paymentMethod', b.payment_method, 'queuedVoid', true);
      end if;
      if v_direct.provider = 'zelle' and v_direct.status = 'authorized' then
        update public.bookings set cancellation_reason = 'Zelle refund review required.' where id = b.id;
      end if;
      update public.direct_payments
      set status = 'voided', updated_at = pg_catalog.clock_timestamp() where id = v_direct.id;
      return pg_catalog.jsonb_build_object('released', true, 'paymentMethod', b.payment_method);
    end if;
  end if;
  return pg_catalog.jsonb_build_object('released', false);
end
$$;

-- Look up the rider's active card only through the server role.
create function public.get_saved_ride_card(p_user_id uuid, p_method_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'customerId', m.stripe_customer_id, 'paymentMethodId', m.stripe_payment_method_id
  )
  from public.rider_payment_methods m
  join public.rider_payment_profiles p on p.user_id = m.user_id
    and p.stripe_customer_id = m.stripe_customer_id
  where m.user_id = p_user_id and m.id = p_method_id and m.removed_at is null
    and (m.exp_year > extract(year from current_date)::integer or
      (m.exp_year = extract(year from current_date)::integer and m.exp_month >= extract(month from current_date)::integer))
$$;
revoke all on function public.get_saved_ride_card(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_saved_ride_card(uuid, uuid) to service_role;

commit;
