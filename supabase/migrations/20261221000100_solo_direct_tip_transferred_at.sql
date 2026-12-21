begin;

-- Fix solo direct tips so transferred_at is populated immediately when a tip
-- succeeds onto the platform Stripe balance. Without this, get_driver_tip_earnings()
-- returns createdAt = null and /api/driver/earnings rejects the row with 502.
update private.ride_tips tip
set transferred_at = coalesce(tip.transferred_at, tip.updated_at)
where tip.status = 'transferred'
  and tip.transferred_at is null;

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
      update private.ride_tips
      set status = v_next_status,
          transferred_at = case when v_is_solo_owner then coalesce(transferred_at, v_now) else transferred_at end,
          updated_at = v_now
      where id = v_tip.id;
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
