begin;

-- Allow the solo owner-driver to accept tips directly onto the platform Stripe
-- balance (which backs the owner's Stripe Treasury financial account and card)
-- without requiring a separate Stripe Connect transfer.
create or replace function public.solo_payment_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists(
    select from private.solo_payment_mode m
    join public.profiles p on p.id = m.driver_id
    cross join private.live_ride_feature_flags f
    where m.live
      and p.role = 'driver'
      and p.driver_directory_visible
      and p.driver_directory_display_name is not null
      and f.booking_enabled
      and f.lifecycle_enabled
      and f.payments_enabled
      and not f.weekly_bookings_enabled
      and not f.tip_settlement_enabled
      and not exists(select from public.profiles where role = 'driver' and id <> m.driver_id)
      and exists(select from public.driver_weekly_availability where driver_id = m.driver_id)
  )
$function$;
revoke all on function public.solo_payment_ready() from public, anon, authenticated;
grant execute on function public.solo_payment_ready() to service_role;

create or replace function public.prepare_booking_tip_payment(p_booking_id uuid, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_tip private.ride_tips%rowtype;
  v_attempt private.ride_tip_payment_attempts%rowtype;
  v_attempt_no integer;
  v_has_tip boolean;
  v_is_solo_owner boolean := false;
begin
  perform private.require_live_ride_feature('payments');
  perform private.require_live_ride_feature('tips');
  if v_user_id is null then raise exception using errcode = '42501', message = 'Authentication required'; end if;
  if p_amount_cents is null or p_amount_cents not between 50 and 10000 then
    raise exception using errcode = '22023', message = 'Tip amount must be between 50 cents and 100 dollars';
  end if;
  select booking.* into v_booking from public.bookings booking
  where booking.id = p_booking_id and booking.passenger_id = v_user_id and booking.status = 'completed'
    and booking.payment_method = 'card' and booking.payment_status = 'paid'
  for update;
  if not found or v_booking.assigned_driver_id is null then
    raise exception using errcode = '42501', message = 'Completed card-paid ride not found';
  end if;

  select exists (
    select 1 from private.solo_payment_mode m
    where m.singleton and m.driver_id = v_booking.assigned_driver_id
  ) into v_is_solo_owner;

  if not v_is_solo_owner then
    perform private.require_live_ride_feature('tip_settlement');
    if not exists (
      select 1 from private.driver_stripe_connect_accounts account
      where account.driver_id = v_booking.assigned_driver_id and account.details_submitted
        and account.payouts_enabled and account.transfers_active
    ) then
      raise exception using errcode = 'P0001', message = 'The assigned driver payout account is not ready to receive tips';
    end if;
  end if;

  select tip.* into v_tip from private.ride_tips tip where tip.booking_id = v_booking.id for update;
  v_has_tip := found;
  if v_has_tip then
    select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
    where attempt.tip_id = v_tip.id order by attempt.attempt_number desc limit 1 for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'The previous tip payment requires review';
    end if;
    if v_tip.status = 'reconciliation_required' then
      raise exception using errcode = 'P0001', message = 'The previous tip payment requires review';
    end if;
    if v_tip.status <> 'failed' then
      if v_tip.amount_cents <> p_amount_cents then
        raise exception using errcode = 'P0001', message = 'A tip amount has already been submitted for this ride';
      end if;
      return pg_catalog.jsonb_build_object('tipId', v_tip.id, 'paymentAttemptId', v_attempt.id,
        'paymentIntentId', v_attempt.payment_intent_id, 'amountCents', v_attempt.amount_cents,
        'currency', 'usd', 'status', v_attempt.status);
    end if;
    if v_attempt.status <> 'failed' or not exists (
      select 1 from private.ride_tip_webhook_events event
      where event.attempt_id = v_attempt.id and event.event_type = 'payment_intent.canceled'
    ) then
      raise exception using errcode = 'P0001', message = 'The previous tip payment requires review before retry';
    end if;
  end if;
  if not v_has_tip then
    insert into private.ride_tips (booking_id, passenger_id, driver_id, amount_cents)
    values (v_booking.id, v_user_id, v_booking.assigned_driver_id, p_amount_cents) returning * into v_tip;
    v_attempt_no := 1;
  else
    update private.ride_tips set amount_cents = p_amount_cents, status = 'pending',
      updated_at = pg_catalog.clock_timestamp() where id = v_tip.id returning * into v_tip;
    select coalesce(pg_catalog.max(attempt.attempt_number), 0) + 1 into v_attempt_no
    from private.ride_tip_payment_attempts attempt where attempt.tip_id = v_tip.id;
  end if;
  insert into private.ride_tip_payment_attempts (tip_id, attempt_number, amount_cents)
  values (v_tip.id, v_attempt_no, p_amount_cents) returning * into v_attempt;
  return pg_catalog.jsonb_build_object('tipId', v_tip.id, 'paymentAttemptId', v_attempt.id,
    'paymentIntentId', null, 'amountCents', v_attempt.amount_cents, 'currency', 'usd', 'status', v_attempt.status);
end;
$function$;
revoke all on function public.prepare_booking_tip_payment(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.prepare_booking_tip_payment(uuid, integer) to authenticated;

create or replace function public.apply_ride_tip_stripe_event(
  p_event_id text,
  p_event_type text,
  p_tip_id uuid,
  p_attempt_id uuid,
  p_payment_intent_id text,
  p_amount_cents integer,
  p_currency text,
  p_capture_method text,
  p_intent_status text,
  p_amount_received_cents integer,
  p_amount_refunded_cents integer,
  p_event_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tip private.ride_tips%rowtype;
  v_attempt private.ride_tip_payment_attempts%rowtype;
  v_duplicate boolean := false;
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_is_solo_owner boolean := false;
  v_next_status text;
begin
  if p_event_id !~ '^evt_[A-Za-z0-9]+$' or p_event_type not in (
    'payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled', 'charge.refunded'
  ) or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$' or p_currency is distinct from 'usd'
    or p_event_created_at is null or p_event_created_at > pg_catalog.clock_timestamp() + interval '5 minutes'
  then raise exception using errcode = '22023', message = 'Tip payment event is invalid'; end if;
  select tip.* into v_tip from private.ride_tips tip where tip.id = p_tip_id for update;
  select attempt.* into v_attempt from private.ride_tip_payment_attempts attempt
  where attempt.id = p_attempt_id and attempt.tip_id = p_tip_id for update;
  if not found or v_attempt.payment_intent_id is distinct from p_payment_intent_id
    or v_attempt.amount_cents <> p_amount_cents
  then raise exception using errcode = '22023', message = 'Tip payment event does not match the saved tip'; end if;
  insert into private.ride_tip_webhook_events (event_id, event_type, tip_id, attempt_id, payment_intent_id)
  values (p_event_id, p_event_type, p_tip_id, p_attempt_id, p_payment_intent_id)
  on conflict (event_id) do nothing;
  if not found then v_duplicate := true; end if;

  select exists (
    select 1 from private.solo_payment_mode m
    where m.singleton and m.driver_id = v_tip.driver_id
  ) into v_is_solo_owner;

  if p_event_type = 'payment_intent.succeeded' then
    if p_capture_method <> 'automatic' or p_intent_status <> 'succeeded'
      or p_amount_received_cents <> v_attempt.amount_cents
    then raise exception using errcode = '22023', message = 'Tip charge does not match the saved amount'; end if;
    v_next_status := case when v_is_solo_owner then 'transferred' else 'transfer_pending' end;
    if not v_duplicate and v_attempt.status = 'pending' then
      update private.ride_tip_payment_attempts
      set status = v_next_status,
          transfer_retry_started_at = case when v_is_solo_owner then null else v_now end,
          transfer_retry_at = case when v_is_solo_owner then null else v_now end,
          last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
          updated_at = v_now
      where id = v_attempt.id;
      update private.ride_tips set status = v_next_status, updated_at = v_now where id = v_tip.id;
      v_attempt.status := v_next_status;
    elsif not v_duplicate and v_attempt.status = 'transfer_pending' then
      update private.ride_tip_payment_attempts
      set last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
          updated_at = v_now
      where id = v_attempt.id;
    elsif not v_duplicate and v_attempt.status in ('failed', 'refunded', 'reconciliation_required') then
      update private.ride_tip_payment_attempts
      set status = 'reconciliation_required', transfer_claim_token = null,
          transfer_claim_expires_at = null, transfer_last_error = 'late_success_after_closed',
          last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
          updated_at = v_now
      where id = v_attempt.id;
      update private.ride_tips set status = 'reconciliation_required', updated_at = v_now where id = v_tip.id;
      v_attempt.status := 'reconciliation_required';
    end if;
  elsif p_event_type = 'payment_intent.payment_failed' then
    if not v_duplicate and v_attempt.status = 'pending' then
      update private.ride_tip_payment_attempts
      set last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
        updated_at = pg_catalog.clock_timestamp() where id = v_attempt.id;
    end if;
  elsif p_event_type = 'payment_intent.canceled' then
    if not v_duplicate and v_attempt.status = 'pending' then
      update private.ride_tip_payment_attempts
      set status = 'failed', last_event_created_at = greatest(coalesce(last_event_created_at, p_event_created_at), p_event_created_at),
        updated_at = pg_catalog.clock_timestamp() where id = v_attempt.id;
      update private.ride_tips set status = 'failed', updated_at = pg_catalog.clock_timestamp() where id = v_tip.id;
    end if;
  elsif p_event_type = 'charge.refunded' then
    if p_amount_refunded_cents is null or p_amount_refunded_cents < 0 or p_amount_refunded_cents > v_attempt.amount_cents then
      raise exception using errcode = '22023', message = 'Tip refund amount is invalid';
    end if;
    if not v_duplicate then
      update private.ride_tip_payment_attempts
      set status = 'reconciliation_required', transfer_claim_token = null,
        transfer_claim_expires_at = null, transfer_last_error = 'refund_requires_review',
        updated_at = v_now where id = v_attempt.id;
      update private.ride_tips set status = 'reconciliation_required', updated_at = v_now where id = v_tip.id;
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'duplicate', v_duplicate,
    'queuedForSettlement', v_attempt.status = 'transfer_pending',
    'tipId', v_tip.id, 'paymentAttemptId', v_attempt.id, 'bookingId', v_tip.booking_id
  );
end;
$function$;
revoke all on function public.apply_ride_tip_stripe_event(text, text, uuid, uuid, text, integer, text, text, text, integer, integer, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.apply_ride_tip_stripe_event(text, text, uuid, uuid, text, integer, text, text, text, integer, integer, timestamptz) to service_role;

commit;
