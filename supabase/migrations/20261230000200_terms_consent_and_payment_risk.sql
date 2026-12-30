begin;

-- 1. Checkout terms acceptance proof on each booking.
-- The Worker requires the current terms version before it creates a ride
-- request. The database stores the first accepted version, time, rider IP,
-- and account email so Steadlane can answer a dispute with checkout evidence.
alter table public.bookings
  add column if not exists terms_version text,
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_accepted_ip text,
  add column if not exists terms_accepted_email text;

create or replace function public.record_booking_terms_consent(
  p_booking_id uuid,
  p_terms_version text,
  p_ip text default null,
  p_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_ip text := nullif(pg_catalog.btrim(coalesce(p_ip, '')), '');
  v_email text := nullif(pg_catalog.btrim(coalesce(p_email, '')), '');
  v_updated integer := 0;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if p_booking_id is null
    or p_terms_version is null
    or p_terms_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  then
    raise exception using errcode = '22023', message = 'Terms acceptance details are invalid';
  end if;
  if v_ip is not null and (pg_catalog.length(v_ip) > 64 or v_ip !~ '^[0-9A-Fa-f:., ]+$') then
    raise exception using errcode = '22023', message = 'Terms acceptance details are invalid';
  end if;
  if v_email is not null and (pg_catalog.length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  then
    raise exception using errcode = '22023', message = 'Terms acceptance details are invalid';
  end if;
  if not exists (
    select 1 from public.bookings as booking
    where booking.id = p_booking_id and booking.passenger_id = v_user_id
  ) then
    raise exception using errcode = '42501', message = 'Booking not found';
  end if;

  update public.bookings as booking
  set terms_version = p_terms_version,
      terms_accepted_at = pg_catalog.clock_timestamp(),
      terms_accepted_ip = v_ip,
      terms_accepted_email = v_email
  where booking.id = p_booking_id
    and booking.passenger_id = v_user_id
    and booking.terms_accepted_at is null;
  get diagnostics v_updated = row_count;

  return pg_catalog.jsonb_build_object('recorded', true, 'firstAcceptance', v_updated > 0);
end;
$function$;

revoke all on function public.record_booking_terms_consent(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_booking_terms_consent(uuid, text, text, text) to authenticated;

-- 2. Stripe disputes and early fraud warnings for the owner payment-risk queue.
-- The webhook signs and verifies every event before this table is written.
create table if not exists public.payment_risk_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dispute', 'early_fraud_warning')),
  source_id text not null,
  last_event_id text not null,
  last_event_at timestamptz not null,
  booking_id uuid references public.bookings(id) on delete set null,
  payment_intent_id text,
  charge_id text,
  amount_cents integer check (amount_cents is null or amount_cents >= 0),
  currency text,
  status text not null,
  reason text,
  evidence_due_by timestamptz,
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, source_id)
);

alter table public.payment_risk_events enable row level security;
revoke all on table public.payment_risk_events from public, anon, authenticated;
grant select, insert, update on table public.payment_risk_events to service_role;

create or replace function public.record_stripe_payment_risk_event(
  p_event_id text,
  p_event_type text,
  p_kind text,
  p_source_id text,
  p_payment_intent_id text,
  p_charge_id text,
  p_amount_cents integer,
  p_currency text,
  p_reason text,
  p_status text,
  p_evidence_due_by timestamptz,
  p_opened_at timestamptz,
  p_livemode boolean,
  p_event_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_booking_id uuid;
  v_existing public.payment_risk_events%rowtype;
  v_saved public.payment_risk_events%rowtype;
  v_charge_id text := nullif(pg_catalog.btrim(coalesce(p_charge_id, '')), '');
  v_payment_intent_id text := nullif(pg_catalog.btrim(coalesce(p_payment_intent_id, '')), '');
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
begin
  if p_event_id is null or p_event_id !~ '^evt_[A-Za-z0-9]+$'
    or p_livemode is distinct from private.ride_mode()
    or p_event_created_at is null
    or p_event_created_at > pg_catalog.clock_timestamp() + interval '5 minutes'
    or p_status is null or pg_catalog.length(p_status) not between 1 and 64
    or (p_amount_cents is not null and (p_amount_cents < 0 or p_amount_cents > 100000000))
    or (p_currency is not null and p_currency !~ '^[a-z]{3}$')
    or (v_payment_intent_id is not null and v_payment_intent_id !~ '^pi_[A-Za-z0-9]+$')
    or (v_charge_id is not null and v_charge_id !~ '^(ch|py)_[A-Za-z0-9]+$')
    or (v_reason is not null and pg_catalog.length(v_reason) > 200)
  then
    raise exception using errcode = '22023', message = 'Payment risk event is invalid';
  end if;

  if p_kind = 'dispute' then
    if p_event_type not in ('charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed')
      or p_source_id is null or p_source_id !~ '^dp_[A-Za-z0-9]+$'
      or p_status not in ('warning_needs_response', 'warning_under_review', 'warning_closed',
        'needs_response', 'under_review', 'won', 'lost', 'charge_refunded')
      or p_amount_cents is null
      or p_currency is null
    then
      raise exception using errcode = '22023', message = 'Payment dispute is invalid';
    end if;
  elsif p_kind = 'early_fraud_warning' then
    if p_event_type <> 'radar.early_fraud_warning.created'
      or p_source_id is null or p_source_id !~ '^issfr_[A-Za-z0-9]+$'
      or p_status <> 'open'
    then
      raise exception using errcode = '22023', message = 'Early fraud warning is invalid';
    end if;
  else
    raise exception using errcode = '22023', message = 'Payment risk event is invalid';
  end if;

  if v_payment_intent_id is not null then
    select attempt.booking_id into v_booking_id
    from private.booking_payment_attempts as attempt
    where attempt.stripe_payment_intent_id = v_payment_intent_id
    order by attempt.attempt_number desc
    limit 1;
  end if;

  select * into v_existing
  from public.payment_risk_events as event
  where event.kind = p_kind and event.source_id = p_source_id
  for update;

  if found then
    if v_existing.last_event_id = p_event_id or p_event_created_at <= v_existing.last_event_at then
      return pg_catalog.jsonb_build_object(
        'recorded', true, 'duplicate', true, 'applied', false,
        'bookingId', v_existing.booking_id, 'kind', v_existing.kind,
        'status', v_existing.status, 'previousStatus', v_existing.status,
        'evidenceDueBy', v_existing.evidence_due_by
      );
    end if;
    update public.payment_risk_events as event
    set last_event_id = p_event_id,
        last_event_at = p_event_created_at,
        booking_id = coalesce(v_booking_id, event.booking_id),
        payment_intent_id = coalesce(v_payment_intent_id, event.payment_intent_id),
        charge_id = coalesce(v_charge_id, event.charge_id),
        amount_cents = coalesce(p_amount_cents, event.amount_cents),
        currency = coalesce(p_currency, event.currency),
        status = p_status,
        reason = coalesce(v_reason, event.reason),
        evidence_due_by = coalesce(p_evidence_due_by, event.evidence_due_by),
        opened_at = coalesce(p_opened_at, event.opened_at),
        updated_at = pg_catalog.clock_timestamp()
    where event.id = v_existing.id
    returning event.* into v_saved;
    return pg_catalog.jsonb_build_object(
      'recorded', true, 'duplicate', false, 'applied', true,
      'bookingId', v_saved.booking_id, 'kind', v_saved.kind, 'status', v_saved.status,
      'previousStatus', v_existing.status, 'evidenceDueBy', v_saved.evidence_due_by
    );
  end if;

  insert into public.payment_risk_events (
    kind, source_id, last_event_id, last_event_at, booking_id, payment_intent_id,
    charge_id, amount_cents, currency, status, reason, evidence_due_by, opened_at
  ) values (
    p_kind, p_source_id, p_event_id, p_event_created_at, v_booking_id, v_payment_intent_id,
    v_charge_id, p_amount_cents, p_currency, p_status, v_reason, p_evidence_due_by, p_opened_at
  )
  returning * into v_saved;

  return pg_catalog.jsonb_build_object(
    'recorded', true, 'duplicate', false, 'applied', true,
    'bookingId', v_saved.booking_id, 'kind', v_saved.kind, 'status', v_saved.status,
    'previousStatus', null::text, 'evidenceDueBy', v_saved.evidence_due_by
  );
end;
$function$;

revoke all on function public.record_stripe_payment_risk_event(text, text, text, text, text, text, integer, text, text, text, timestamptz, timestamptz, boolean, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.record_stripe_payment_risk_event(text, text, text, text, text, text, integer, text, text, text, timestamptz, timestamptz, boolean, timestamptz) to service_role;

create or replace function public.list_payment_risk_events(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_items jsonb;
begin
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'kind', recent.kind,
    'sourceId', recent.source_id,
    'bookingId', recent.booking_id,
    'paymentIntentId', recent.payment_intent_id,
    'chargeId', recent.charge_id,
    'amountCents', recent.amount_cents,
    'currency', recent.currency,
    'status', recent.status,
    'reason', recent.reason,
    'evidenceDueBy', recent.evidence_due_by,
    'openedAt', recent.opened_at,
    'updatedAt', recent.updated_at
  ) order by recent.updated_at desc), '[]'::jsonb)
  into v_items
  from (
    select event.*
    from public.payment_risk_events as event
    order by event.updated_at desc
    limit v_limit
  ) as recent;
  return v_items;
end;
$function$;

revoke all on function public.list_payment_risk_events(integer) from public, anon, authenticated, service_role;
grant execute on function public.list_payment_risk_events(integer) to service_role;

commit;
