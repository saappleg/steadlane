import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";

// Memory only. Minimal stand-ins for hosted Supabase objects and cron registration.
const db = new PGlite();
const dir = new URL("../supabase/migrations/", import.meta.url);
try {
  await db.exec(`
    create role anon;
    create role supabase_auth_admin;
    create role authenticated;
    create role service_role bypassrls;
    create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text);
    create schema auth;
    grant usage on schema auth to authenticated, anon, service_role;
    create table auth.users(id uuid primary key, email text, created_at timestamptz default now(),
      email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    create schema cron;
    create table cron.jobs(name text, schedule text, command text);
    create function cron.schedule(text,text,text) returns void language sql as
      $$insert into cron.jobs values ($1,$2,$3)$$;
  `);
  if (process.argv.includes('--restore')) {
    const recovery=new URL('../../recovery/',import.meta.url);
    const data=await readFile(new URL('data.sql',recovery),'utf8');
    for (const id of new Set(data.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi))) await db.query("insert into auth.users(id) values ($1)",[id]);
    await db.exec(await readFile(new URL('schema.sql',recovery),'utf8'));
    await db.exec(data);
    await db.exec("set check_function_bodies=on;insert into supabase_migrations.schema_migrations values ('20261115000100'),('20261115000200')");
    assert.equal((await db.query("select count(*)::int n from public.profiles")).rows[0].n,2);
    assert.equal((await db.query("select count(*)::int n from public.app_user_access")).rows[0].n,1);
    console.log("Application backup restored");
  }
  for (const file of (await readdir(dir)).filter(f => f.endsWith(".sql")).sort()) {
    if (process.argv.includes('--restore') && file.startsWith('202611')) continue;
    console.log(file);
    if (!process.argv.includes("--restore") && file.startsWith("20261207084744")) {
      await db.exec(`create function public.advance_booking_ride_status(uuid,text)
        returns void language sql security definer as $$select null::void$$;`);
    }
    const sql = await readFile(new URL(file, dir), "utf8");
    await db.exec(sql.replace("create extension if not exists pg_cron with schema pg_catalog;", ""));
  }
  const rows = async sql => (await db.query(sql)).rows;
  await db.exec(await readFile(new URL("../launch-audit.sql", dir), "utf8"));
  await db.exec("set role anon");
  const [pricing] = await rows("select public.get_pricing_schedule() as schedule");
  assert.equal(pricing.schedule.currency, "USD");
  assert.equal(pricing.schedule.rates.perMile, 1);
  assert.equal(pricing.schedule.provisional, true);
  assert.match(pricing.schedule.pricingVersion, /^sample-v[1-9]\d*$/);
  await db.exec("reset role");
  const flags = await rows("select * from private.live_ride_feature_flags");
  assert.equal(flags.length, 1);
  assert.equal(flags[0].booking_enabled, false);
  for (const [name, enabled] of Object.entries(flags[0])) {
    if (name !== "singleton") assert.equal(enabled, false, name);
  }
  const [cleanup] = await rows("select command from cron.jobs where name = 'steadlane-expired-live-location-cleanup'");
  await db.exec(cleanup.command);
  for (const role of ["anon", "authenticated", "service_role"]) {
    const [acl] = await rows(`select has_function_privilege('${role}',
      'public.advance_booking_ride_status(uuid,text)', 'execute') as legacy`);
    assert.equal(acl.legacy, false, role);
  }
  assert.deepEqual(await rows(`select relname from pg_class where oid in
    ('public.bookings'::regclass,'public.booking_contacts'::regclass)
    and (not relrowsecurity or has_table_privilege('authenticated', oid, 'select')
    or has_any_column_privilege('anon', oid, 'select'))`), []);
  const [access] = await rows(`select
    has_column_privilege('authenticated','public.bookings','passenger_id','select') as identity,
    has_column_privilege('authenticated','public.bookings','pickup_at','select') as pickup`);
  assert.deepEqual(access, { identity: false, pickup: true });

  const rider = crypto.randomUUID();
  const other = crypto.randomUUID();
  const message = crypto.randomUUID();
  const submit = "select public.submit_support_message(null,null,$1,$2) as result";
  const send = (body = "Need help") => db.query(submit, [message, body]);
  await db.exec(`insert into auth.users(id,email) values
    ('${rider}','one@example.invalid'), ('${other}','two@example.invalid');
    set role authenticated;
    set request.jwt.claim.sub = '${rider}';`);
  await assert.rejects(send(), /Feature is disabled/);
  await db.exec(`reset role;
    update private.live_ride_feature_flags set support_enabled = true;
    set role authenticated;`);
  const first = (await send()).rows[0].result;
  assert.deepEqual((await send()).rows[0].result, first);
  await assert.rejects(send("Changed"), /already used/);
  const read = () => db.query("select public.get_support_conversation($1) as result", [first.conversation.id]);
  assert.equal((await read()).rows[0].result.conversation.messages.length, 1);
  await db.exec(`set request.jwt.claim.sub = '${other}'`);
  await assert.rejects(read(), /conversation not found/);
  await assert.rejects(send(), /already used/);
  await db.exec("reset role");
  assert.deepEqual(await rows("select count(*)::int as threads from private.support_conversations"), [{ threads: 1 }]);
  // Exercise the actual RPCs under synthetic JWT subjects in this isolated DB.
  for (const coords of [[[0,0]], [[0,0],[181,1]], [[0,0],[1,null]], [[0,0],["1",1]], [[1,1],false]]) {
    const value = JSON.stringify({ type: "LineString", coordinates: coords });
    assert.equal((await db.query("select private.valid_route_line($1) as ok", [value])).rows[0].ok, false);
  }
  const driver = other;
  const quote = crypto.randomUUID();
  const key = crypto.randomUUID();
  const asUser = async uid => db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${uid}'`);
  const rpc = async (name, ...args) => (await db.query(
    `select public.${name}(${args.map((_, i) => "$"+(i+1)).join(",")}) result`, args
  )).rows[0].result;
  await db.exec(`
    update public.profiles set full_name='Sample Rider', phone='+15135550101' where id='${rider}';
    update public.profiles set role='driver',full_name='Sample Driver',phone='+15135550102',
      driver_directory_visible=true,driver_directory_display_name='Sample Driver' where id='${driver}';
    set role authenticated;
    set request.jwt.claim.sub = '${driver}';
    select public.set_driver_availability((select jsonb_agg(jsonb_build_object(
      'day_of_week', d, 'start_time', '00:00', 'end_time', '24:00'))
      from generate_series(1,7) d));
    reset role;
    insert into public.ride_quotes(id,passenger_id,pickup_label,pickup_latitude,pickup_longitude,
      destination_label,destination_latitude,destination_longitude,pickup_at,passenger_count,
      distance_meters,duration_seconds,distance_miles,duration_minutes,route_geometry,
      fare_base_cents,fare_distance_cents,fare_duration_cents,fare_minimum_adjustment_cents,
      fare_booking_fee_cents,fare_stop_cents,fare_known_subtotal_cents,fare_total_cents,pricing_version,expires_at,extra_time_v1)
    values ('${quote}','${rider}','Pickup',39.1,-84.5,'Destination',39.2,-84.6,
      (date_trunc('day',now() at time zone 'America/New_York')+interval '36 hours') at time zone 'America/New_York',
      1,16093,1200,10,20,'{"type":"LineString","coordinates":[[-84.5,39.1],[-84.6,39.2]]}',
      300,1000,600,0,100,0,2000,2000,'sample-v2',now()+interval '10 minutes',true);
  `);
  assert.equal((await rows(`select count(*)::int n from public.driver_weekly_availability
    where driver_id='${driver}' and start_time='00:00' and end_time='24:00'`))[0].n,7);
  await asUser(rider);
  const book = () => rpc('create_booking_with_dispatch',quote,key,'card',null);
  await assert.rejects(book(), /Feature is disabled/);
  await db.exec("reset role; update private.live_ride_feature_flags set booking_enabled=true,payments_enabled=true,lifecycle_enabled=true");
  await asUser(rider);
  await db.exec('begin');
  try {
    await db.exec("reset role");
    const [{day, start, finish}] = await rows(`select extract(isodow from pickup_at at time zone 'America/New_York')::int as "day",
      (pickup_at at time zone 'America/New_York')::date::text as start,
      ((pickup_at at time zone 'America/New_York')::date+7)::text as finish from ride_quotes where id='${quote}'`);
    await asUser(rider);
    const weekly = () => rpc('create_recurring_bookings_with_dispatch',quote,key,[day],start,finish,'12:00','card',null);
    await db.exec('savepoint before_weekly');
    await assert.rejects(weekly(),/Feature is disabled/);
    await db.exec("rollback to before_weekly; reset role; update private.live_ride_feature_flags set weekly_bookings_enabled=true");
    await asUser(rider);
    const series = await weekly();
    assert.equal(series.bookings.length,2);
    assert.equal((await weekly()).series.id,series.series.id);
    const intents = new Set();
    for (const ride of series.bookings) {
      assert.equal(ride.payment_method,'card');
      const prepared = await rpc('prepare_booking_payment_intent',ride.id);
      intents.add(prepared.payment_attempt_id);
      await db.exec('reset role;set role service_role');
      await rpc('record_booking_payment_intent',prepared.payment_attempt_id,ride.id,'pi_week'+intents.size);
      await asUser(rider);
    }
    assert.equal(intents.size,2);
    await rpc('cancel_recurring_booking_series',series.series.id);
    await db.exec('reset role');
    assert.equal((await rows("select count(*)::int n from bookings where status='cancelled'"))[0].n,2);
  } finally {
    await db.exec('rollback');
  }
  const live = process.argv.includes('--simulate-live');
  if (live) {
    await db.exec(`reset role; update private.solo_payment_mode set live=true,driver_id='${driver}'; set role service_role`);
    assert.equal(await rpc("solo_payment_ready"), true);
    await asUser(rider);
  }
  const {booking} = await book();
  await assert.rejects(rpc("solo_payment_ready"),/permission denied/);
  await assert.rejects(rpc("cancel_booking",crypto.randomUUID()),/not found/i);
  assert.equal(booking.status,'pending');
  assert.equal((await book()).booking.id,booking.id);
  const id = booking.id;
  const payment = await rpc('prepare_booking_payment_intent',id);
  const attempt = payment.payment_attempt_id;
  assert.equal(payment.amount_cents,2000);
  await db.exec("reset role; set role service_role");
  const intent = 'pi_synthetic';
  await rpc('record_booking_payment_intent',attempt,id,intent);
  const webhook = (event,type,received,held,status) => rpc('process_stripe_webhook_event',
    event,type,live,attempt,id,null,intent,2000,received,held,null,'usd',null,status,'manual',new Date());
  await assert.rejects(rpc('process_stripe_webhook_event','evt_mismatch','payment_intent.amount_capturable_updated',!live,
    attempt,id,null,intent,2000,0,2000,null,'usd',null,'requires_capture','manual',new Date()),/Stripe event is invalid/);
  await webhook('evt_hold','payment_intent.amount_capturable_updated',0,2000,'requires_capture');
  await asUser(driver);
  await rpc('respond_to_booking',id,'accept');
  await db.exec("reset role; set role service_role");
  await rpc('prepare_booking_capture',id);
  await webhook('evt_paid','payment_intent.succeeded',2000,0,'succeeded');
  await asUser(driver);
  const busyBooking = await rpc('set_driver_on_other_ride',id,true);
  assert.ok(busyBooking.driver_on_other_ride_at);
  await db.exec('reset role');
  async function verifyCancellation(status) {
    for (const actor of [rider, driver]) {
      const fee = actor===driver || status==='assigned' ? 0 : status==='driver_en_route' ? 1000 : 2000;
      const expectedRefund = 2000 - fee;
      await db.exec('begin');
      try {
        await asUser(actor);
        await db.exec('savepoint before_cancel');
        await assert.rejects(rpc('cancel_accepted_ride',id,status,fee===2000?1000:fee+1),/Ride changed/);
        await db.exec('rollback to before_cancel');
        const cancellation = await rpc('cancel_accepted_ride',id,status,fee);
        assert.equal(cancellation.status,'cancelled');
        assert.equal(cancellation.refundCents,expectedRefund);
        await db.exec('reset role;set role service_role');
        if (expectedRefund > 0) {
          const claim = await rpc('claim_ride_refund');
          assert.equal(claim.paymentIntentId,intent);
          assert.equal(claim.refundCents,expectedRefund);
          assert.deepEqual(await rpc('claim_ride_refund'),{});
          await rpc('note_ride_refund',id,'re_synthetic');
          await rpc('process_stripe_webhook_event','evt_refunded','charge.refunded',live,null,null,
            null,intent,2000,null,null,expectedRefund,'usd',null,null,null,new Date(Date.now()+5000));
          await db.exec('reset role');
          assert.equal((await rows('select outcome from private.ride_cancellations'))[0].outcome,'refunded');
          assert.equal((await rows('select payment_status from bookings'))[0].payment_status,fee?'partially_refunded':'refunded');
        } else {
          assert.deepEqual(await rpc('claim_ride_refund'),{});
          await db.exec('reset role');
          assert.equal((await rows('select outcome from private.ride_cancellations'))[0].outcome,'refunded');
          assert.equal((await rows('select payment_status from bookings'))[0].payment_status,'paid');
        }
      } finally {
        await db.exec('rollback');
      }
    }
  }
  await verifyCancellation('assigned');
  await asUser(driver);
  for (const status of ['driver_en_route','arrived','in_progress','completed']) {
    assert.equal((await rpc('update_booking_lifecycle',id,status)).status,status);
    if (status !== "completed") await verifyCancellation(status);
    if (status === "in_progress") {
      await db.exec("reset role");
      // Advance only the synthetic completion clock, preserving lifecycle order.
      await db.exec(`create function private.simulate_long_trip() returns trigger language plpgsql as $$
        begin
          if new.status='completed' then new.completed_at := old.in_progress_at + interval '40 minutes'; end if;
          return new;
        end $$;
        create trigger z_simulate_time before update of status on bookings
        for each row execute function private.simulate_long_trip();
        update bookings set wait_started_at=in_progress_at+interval '35 minutes' where id='${id}'`);
      await asUser(driver);
    }
  }
  await db.exec('reset role');
  assert.deepEqual(await rows('select status,payment_status from bookings'),[{status:'completed',payment_status:'paid'}]);
  assert.equal((await rows("select extra_time_cents from bookings"))[0].extra_time_cents,300);
  assert.deepEqual((await rows("select private.extra_time_fee(x) fee from (values(0),(99),(100),(600)) v(x)")).map(r=>r.fee),[0,0,50,300]);
  await db.exec("update private.live_ride_feature_flags set earnings_enabled=true");
  await asUser(driver);
  const estimatedEarnings = await rpc('get_driver_earnings');
  assert.equal(estimatedEarnings.summary.grossCompletedFareCents, 2000);
  assert.equal(estimatedEarnings.summary.takeHomePayCents, 1812);
  assert.equal(estimatedEarnings.summary.estimatedStripeFeeCount, 1);
  assert.equal(estimatedEarnings.activity[0].stripeFeeCents, 88);
  assert.equal(estimatedEarnings.activity[0].stripeFeeEstimated, true);
  assert.equal(estimatedEarnings.activity[0].takeHomePayCents, 1812);
  assert.equal((await db.query("select has_column_privilege('authenticated','public.bookings','stripe_fee_cents','select') as allowed")).rows[0].allowed, false);
  await assert.rejects(rpc('record_booking_stripe_fee', id, intent, 113), /permission denied/);
  await db.exec("reset role; set role service_role");
  assert.equal((await rpc('record_booking_stripe_fee', id, 'pi_wrong', 113)).recorded, false);
  assert.equal((await rpc('record_booking_stripe_fee', id, intent, 2001)).recorded, false);
  assert.equal((await rpc('record_booking_stripe_fee', id, intent, 113)).recorded, true);
  await asUser(driver);
  const actualEarnings = await rpc('get_driver_earnings');
  assert.equal(actualEarnings.summary.takeHomePayCents, 1787);
  assert.equal(actualEarnings.summary.estimatedStripeFeeCount, 0);
  assert.equal(actualEarnings.activity[0].stripeFeeCents, 113);
  assert.equal(actualEarnings.activity[0].stripeFeeEstimated, false);
  assert.equal(actualEarnings.activity[0].takeHomePayCents, 1787);
  await db.exec("reset role; set role service_role");
  const extra = (...args) => rpc("extra_time_payment", ...args);
  assert.equal(await extra("read",id,driver),null);
  assert.equal((await extra("read",id,rider)).amountCents,300);
  assert.equal(await extra("bind",id,rider,"pi_extra",301),null);
  assert.equal((await extra("bind",id,rider,"pi_extra",300)).intent,"pi_extra");
  assert.equal(await extra("bind",id,rider,"pi_other",300),null);
  assert.equal(await extra("paid",id,null,"pi_extra",299),null);
  assert.equal(await extra("failed",id,null,"pi_wrong",300),null);
  assert.equal(await extra("failed",id,null,"pi_extra",299),null);
  for(let retry=0;retry<2;retry++) assert.equal((await extra("failed",id,null,"pi_extra",300)).recorded,true);
  assert.equal((await extra("read",id,rider)).amountCents,300);
  await db.exec("reset role");
  await assert.rejects(db.exec(`insert into public.bookings
    (passenger_id, source_quote_id, idempotency_key, pickup_label, pickup_latitude, pickup_longitude,
     destination_label, destination_latitude, destination_longitude, pickup_at, passenger_count,
     distance_meters, duration_seconds, distance_miles, duration_minutes, route_geometry,
     fare_base_cents, fare_distance_cents, fare_duration_cents, fare_minimum_adjustment_cents,
     fare_booking_fee_cents, fare_stop_cents, fare_known_subtotal_cents, fare_total_cents,
     pricing_version, provisional)
    select passenger_id, source_quote_id, gen_random_uuid(), pickup_label, pickup_latitude, pickup_longitude,
     destination_label, destination_latitude, destination_longitude, pickup_at, passenger_count,
     distance_meters, duration_seconds, distance_miles, duration_minutes, route_geometry,
     fare_base_cents, fare_distance_cents, fare_duration_cents, fare_minimum_adjustment_cents,
     fare_booking_fee_cents, fare_stop_cents, fare_known_subtotal_cents, fare_total_cents,
     pricing_version, provisional
    from public.bookings limit 1`),/Extra travel payment failed/);
  await db.exec("set role service_role");
  for(let retry=0;retry<2;retry++) assert.equal((await extra("paid",id,null,"pi_extra",300)).recorded,true);
  assert.equal((await extra("failed",id,null,"pi_extra",300)).recorded,true);
  assert.equal(await extra("read",id,rider),null);
  await db.exec("reset role");
  assert.equal((await rows("select extra_time_failed from public.bookings"))[0].extra_time_failed,false);
  await db.exec("reset role");

  // Multi-method payments, wallet credit, cash backup charges, and direct account settlement.
  const mkQuote = async (hours) => {
    const q = crypto.randomUUID();
    await db.exec(`reset role;
      insert into public.ride_quotes(id,passenger_id,pickup_label,pickup_latitude,pickup_longitude,
        destination_label,destination_latitude,destination_longitude,pickup_at,passenger_count,
        distance_meters,duration_seconds,distance_miles,duration_minutes,route_geometry,
        fare_base_cents,fare_distance_cents,fare_duration_cents,fare_minimum_adjustment_cents,
        fare_booking_fee_cents,fare_stop_cents,fare_known_subtotal_cents,fare_total_cents,pricing_version,expires_at,extra_time_v1)
      select '${q}',passenger_id,pickup_label,pickup_latitude,pickup_longitude,
        destination_label,destination_latitude,destination_longitude,
        (date_trunc('day',now() at time zone 'America/New_York')+interval '${hours} hours') at time zone 'America/New_York',
        passenger_count,distance_meters,duration_seconds,distance_miles,duration_minutes,route_geometry,
        fare_base_cents,fare_distance_cents,fare_duration_cents,fare_minimum_adjustment_cents,
        fare_booking_fee_cents,fare_stop_cents,fare_known_subtotal_cents,fare_total_cents,
        pricing_version,now()+interval '10 minutes',extra_time_v1
      from public.ride_quotes where id='${quote}'`);
    return q;
  };

  // Wallet: top up, hold at request, release on cancel, charge at completion.
  await asUser(rider);
  assert.equal((await rpc('get_my_wallet')).wallet.balanceCents, 0);
  const wTopup = await rpc('prepare_wallet_topup', 5000, 'stripe');
  assert.equal(wTopup.status, 'pending');
  assert.match(wTopup.receiptCode, /^SLW-[A-Z0-9]{10}$/);
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('record_wallet_topup_provider', wTopup.topupId, 'stripe', 'pi_topup_rehearse', null)).recorded, true);
  const wDone = await rpc('complete_wallet_topup', wTopup.topupId, 'stripe', 'pi_topup_rehearse', 5000);
  assert.equal(wDone.recorded, true);
  assert.equal(wDone.balanceCents, 5000);
  assert.equal((await rpc('complete_wallet_topup', wTopup.topupId, 'stripe', 'pi_topup_rehearse', 5000)).duplicate, true);
  const wQuote = await mkQuote(38);
  await asUser(rider);
  const wBooking = (await rpc('create_booking_with_dispatch', wQuote, crypto.randomUUID(), 'wallet', null)).booking;
  assert.equal(wBooking.payment_method, 'wallet');
  assert.equal(wBooking.payment_status, 'authorized');
  assert.equal((await rpc('get_my_wallet')).wallet.heldCents, 2000);
  assert.equal((await rpc('cancel_booking', wBooking.id)).status, 'cancelled');
  let walletNow = await rpc('get_my_wallet');
  assert.equal(walletNow.wallet.heldCents, 0);
  assert.equal(walletNow.wallet.availableCents, 5000);
  const wQuote2 = await mkQuote(40);
  const wBooking2 = (await rpc('create_booking_with_dispatch', wQuote2, crypto.randomUUID(), 'wallet', null)).booking;
  await asUser(driver);
  assert.equal((await rpc('respond_to_booking', wBooking2.id, 'accept')).status, 'assigned');
  for (const status of ['driver_en_route', 'arrived', 'in_progress', 'completed']) {
    await rpc('update_booking_lifecycle', wBooking2.id, status);
  }
  await asUser(rider);
  walletNow = await rpc('get_my_wallet');
  assert.equal(walletNow.wallet.balanceCents, 3000);
  assert.equal(walletNow.wallet.heldCents, 0);
  assert.ok(walletNow.transactions.some((t) => t.kind === 'ride_charge' && t.amountCents === -2000 && t.bookingId === wBooking2.id));

  // Cash App top-up reference and owner verification.
  const caTopup = await rpc('prepare_wallet_topup', 2500, 'cash_app');
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('record_wallet_topup_provider', caTopup.topupId, 'cash_app', null, 'https://cash.app/$steadlane')).recorded, true);
  await asUser(rider);
  const caRef = await rpc('submit_wallet_topup_reference', caTopup.topupId, 'CA-TOPUP-REF1');
  assert.equal(caRef.status, 'pending_verification');
  assert.equal(caRef.amountCents, 2500);
  await db.exec('reset role; set role service_role');
  const pendingTopup = await rpc('list_pending_direct_verifications');
  assert.ok(pendingTopup.some((v) => v.kind === 'wallet_topup' && v.id === caTopup.topupId));
  const verifiedTopup = await rpc('resolve_cash_app_verification', 'wallet_topup', caTopup.topupId, true, driver);
  assert.equal(verifiedTopup.resolved, true);
  assert.equal(verifiedTopup.approved, true);
  await asUser(rider);
  assert.equal((await rpc('get_my_wallet')).wallet.balanceCents, 5500);

  // Verified backup card is required for cash rides.
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('record_rider_stripe_customer', rider, 'cus_rehearse1')).recorded, true);
  const savedMethod = await rpc('save_rider_payment_method', rider, 'cus_rehearse1', 'pm_rehearse1', 'visa', '4242', 12, 2030, 'credit', true);
  assert.equal(savedMethod.provider, 'stripe');
  assert.equal(savedMethod.last4, '4242');
  assert.equal(savedMethod.isDefault, true);
  await asUser(rider);
  assert.equal((await rpc('list_rider_payment_methods'))[0].id, savedMethod.id);
  await rpc('remove_rider_payment_method', savedMethod.id);
  const cashQuote = await mkQuote(42);
  await assert.rejects(rpc('create_booking_with_dispatch', cashQuote, crypto.randomUUID(), 'cash', null), /backup payment method is required/i);
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('save_rider_payment_method', rider, 'cus_rehearse1', 'pm_rehearse1', 'visa', '4242', 12, 2030, 'credit', true)).id, savedMethod.id);

  // Cash ride: late cancellation fee is queued to the backup card.
  await asUser(rider);
  const cashBooking = (await rpc('create_booking_with_dispatch', cashQuote, crypto.randomUUID(), 'cash', null)).booking;
  assert.equal(cashBooking.payment_status, 'due_on_arrival');
  assert.equal(cashBooking.backup_payment_method_id, savedMethod.id);
  await asUser(driver);
  assert.equal((await rpc('respond_to_booking', cashBooking.id, 'accept')).status, 'assigned');
  await rpc('update_booking_lifecycle', cashBooking.id, 'driver_en_route');
  await asUser(rider);
  const cashCancel = await rpc('cancel_accepted_ride', cashBooking.id, 'driver_en_route', 1000);
  assert.equal(cashCancel.status, 'cancelled');
  assert.equal(cashCancel.feeCents, 1000);
  await db.exec('reset role; set role service_role');
  const cashCharges = await rpc('claim_cancellation_charges');
  const cashCharge = cashCharges.find((c) => c.bookingId === cashBooking.id);
  assert.ok(cashCharge);
  assert.equal(cashCharge.amountCents, 1000);
  assert.equal(cashCharge.paymentMethod, 'cash');
  assert.equal(cashCharge.provider, 'stripe');
  assert.equal(cashCharge.stripeCustomerId, 'cus_rehearse1');
  assert.equal(cashCharge.stripePaymentMethodId, 'pm_rehearse1');
  assert.equal((await rpc('complete_cancellation_charge', cashCharge.chargeId, 'pi_cancel_rehearse')).recorded, true);
  await db.exec('reset role');
  assert.equal((await rows(`select payment_status from public.bookings where id='${cashBooking.id}'`))[0].payment_status, 'paid');

  // Cash ride completion: fare received and negative commission on the driver ledger.
  const cashQuote2 = await mkQuote(44);
  await asUser(rider);
  const cashBooking2 = (await rpc('create_booking_with_dispatch', cashQuote2, crypto.randomUUID(), 'cash', null)).booking;
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('set_cash_commission_rate', 1500)).recorded, true);
  await asUser(driver);
  await rpc('respond_to_booking', cashBooking2.id, 'accept');
  for (const status of ['driver_en_route', 'arrived', 'in_progress']) await rpc('update_booking_lifecycle', cashBooking2.id, status);
  const cashComplete = await rpc('update_booking_lifecycle', cashBooking2.id, 'completed');
  assert.equal(cashComplete.payment_status, 'received');
  const ledger = await rpc('get_driver_ledger');
  assert.ok(ledger.entries.some((e) => e.bookingId === cashBooking2.id && e.entryType === 'cash_commission' && e.amountCents === -300 && e.commissionRateBps === 1500));
  assert.equal(ledger.balanceOwedCents, 300);

  // PayPal ride: authorize at booking, capture through the durable settlement queue at completion.
  const ppQuote = await mkQuote(46);
  await asUser(rider);
  const ppBooking = (await rpc('create_booking_with_dispatch', ppQuote, crypto.randomUUID(), 'paypal', null)).booking;
  assert.equal(ppBooking.payment_status, 'authorization_pending');
  const ppPrepared = await rpc('prepare_direct_payment', ppBooking.id, 'paypal');
  assert.equal(ppPrepared.status, 'pending');
  assert.match(ppPrepared.receiptCode, /^SL-[A-Z0-9]{10}$/);
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('record_direct_payment_order', ppPrepared.paymentId, 'ORDER-REHEARSE1', 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER-REHEARSE1')).recorded, true);
  const ppConfirmed = await rpc('confirm_direct_payment', ppPrepared.paymentId, 'AUTH-REHEARSE1', 2000);
  assert.equal(ppConfirmed.recorded, true);
  assert.equal((await rpc('confirm_direct_payment', ppPrepared.paymentId, 'AUTH-REHEARSE1', 2000)).duplicate, true);
  await asUser(driver);
  const ppAccepted = await rpc('respond_to_booking', ppBooking.id, 'accept');
  assert.equal(ppAccepted.status, 'assigned');
  assert.equal(ppAccepted.payment_status, 'authorized');
  for (const status of ['driver_en_route', 'arrived', 'in_progress', 'completed']) await rpc('update_booking_lifecycle', ppBooking.id, status);
  await db.exec('reset role; set role service_role');
  const settlements = await rpc('claim_direct_settlements');
  const ppCapture = settlements.find((s) => s.bookingId === ppBooking.id && s.kind === 'capture');
  assert.ok(ppCapture);
  assert.equal(ppCapture.amountCents, 2000);
  assert.equal(ppCapture.provider, 'paypal');
  assert.equal(ppCapture.providerAuthorizationId, 'AUTH-REHEARSE1');
  assert.equal((await rpc('complete_direct_settlement', ppCapture.queueId, 'CAPTURE-REHEARSE1')).recorded, true);
  await db.exec('reset role');
  assert.equal((await rows(`select payment_status from public.bookings where id='${ppBooking.id}'`))[0].payment_status, 'paid');

  // Cash App ride: reference submitted, owner verifies, fare is marked authorized; zero-fee cancel voids it.
  const caQuote = await mkQuote(48);
  await asUser(rider);
  const caBooking = (await rpc('create_booking_with_dispatch', caQuote, crypto.randomUUID(), 'cash_app', null)).booking;
  const caPrepared = await rpc('prepare_direct_payment', caBooking.id, 'cash_app');
  assert.equal(caPrepared.status, 'pending');
  const caSubmitted = await rpc('submit_direct_payment_reference', caBooking.id, 'cash_app', 'CA-RIDE-REF1');
  assert.equal(caSubmitted.status, 'pending_verification');
  await db.exec('reset role; set role service_role');
  const pendingRides = await rpc('list_pending_direct_verifications');
  assert.ok(pendingRides.some((v) => v.kind === 'ride' && v.id === caPrepared.paymentId));
  const verifiedRide = await rpc('resolve_cash_app_verification', 'ride', caPrepared.paymentId, true, driver);
  assert.equal(verifiedRide.resolved, true);
  assert.equal(verifiedRide.approved, true);
  await asUser(driver);
  assert.equal((await rpc('respond_to_booking', caBooking.id, 'accept')).status, 'assigned');
  await asUser(rider);
  assert.equal((await rpc('cancel_accepted_ride', caBooking.id, 'assigned', 0)).status, 'cancelled');
  await db.exec('reset role');
  assert.equal((await rows(`select payment_status from public.bookings where id='${caBooking.id}'`))[0].payment_status, 'cancelled');

  // Steadlane Rewards: automatic ride rewards, owner grants, coupons, and redemption.
  await asUser(rider);
  let loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 400);
  assert.equal(loyalty.earnRateBps, 500);
  assert.equal(loyalty.ledger.filter((entry) => entry.kind === 'ride_reward').length, 4);
  assert.deepEqual(loyalty.coupons, []);
  await db.exec('reset role; set role service_role');
  const adminInitial = await rpc('admin_get_loyalty', null);
  assert.equal(adminInitial.earnRateBps, 500);
  assert.equal(adminInitial.rider, null);
  assert.ok(adminInitial.accounts.some((account) => account.userId === rider && account.bucksBalanceCents === 400));
  assert.equal((await rpc('admin_set_loyalty_earn_rate', 1000, driver)).earnRateBps, 1000);
  const granted = await rpc('admin_grant_loyalty_bucks', rider, 5000, 'Welcome bonus', driver);
  assert.equal(granted.bucksBalanceCents, 5400);
  assert.equal(granted.ledgerEntry.kind, 'owner_grant');
  assert.equal(granted.ledgerEntry.amountCents, 5000);
  const adjusted = await rpc('admin_grant_loyalty_bucks', rider, -400, 'Fix mistaken grant', driver);
  assert.equal(adjusted.bucksBalanceCents, 5000);
  assert.equal(adjusted.ledgerEntry.kind, 'owner_adjustment');
  await assert.rejects(rpc('admin_grant_loyalty_bucks', rider, -60000, 'Too much', driver), /balance is too low/);
  const couponExpiry = new Date(Date.now() + 7 * 86400000).toISOString();
  const assignedCoupon = await rpc('admin_create_loyalty_coupon', rider, '20% off ride', 20, 500, 1000, couponExpiry, null, driver);
  assert.equal(assignedCoupon.percentOff, 20);
  assert.match(assignedCoupon.code, /^STEADY-[A-F0-9]{6}$/);
  assert.equal(assignedCoupon.riderId, rider);
  const publicCoupon = await rpc('admin_create_loyalty_coupon', null, 'Ten percent public', 10, null, 0, null, 'ride10', driver);
  assert.equal(publicCoupon.code, 'RIDE10');
  const otherCoupon = await rpc('admin_create_loyalty_coupon', driver, 'Driver only', 10, null, 0, null, 'DRIVER10', driver);
  assert.equal(otherCoupon.code, 'DRIVER10');
  await assert.rejects(rpc('admin_create_loyalty_coupon', null, 'Duplicate', 10, null, 0, null, 'RIDE10', driver), /already in use/);
  await assert.rejects(rpc('admin_create_loyalty_coupon', null, 'Past coupon', 10, null, 0, new Date(Date.now() - 86400000).toISOString(), null, driver), /future/);

  await asUser(rider);
  loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 5000);
  assert.equal(loyalty.earnRateBps, 1000);
  assert.equal(loyalty.coupons.length, 1);
  assert.equal(loyalty.coupons[0].code, assignedCoupon.code);
  const preview = await rpc('preview_booking_loyalty', 2000, 1000, assignedCoupon.code.toLowerCase());
  assert.equal(preview.fareCents, 2000);
  assert.equal(preview.couponPercent, 20);
  assert.equal(preview.couponDiscountCents, 400);
  assert.equal(preview.bucksAppliedCents, 1000);
  assert.equal(preview.discountCents, 1400);
  assert.equal(preview.amountDueCents, 600);
  assert.equal(preview.bucksBalanceCents, 5000);
  assert.equal(preview.coupon.code, assignedCoupon.code);
  const cappedPreview = await rpc('preview_booking_loyalty', 2000, 99999, assignedCoupon.code);
  assert.equal(cappedPreview.bucksAppliedCents, 1500);
  assert.equal(cappedPreview.amountDueCents, 100);
  await assert.rejects(rpc('preview_booking_loyalty', 2000, 0, 'DRIVER10'), /Coupon not found/);
  await assert.rejects(rpc('preview_booking_loyalty', 2000, 0, 'MISSING1'), /Coupon not found/);
  await assert.rejects(rpc('preview_booking_loyalty', 900, 0, assignedCoupon.code), /higher fare/);

  // Wallet booking with a coupon and Steadlane Bucks holds the discounted amount.
  const lQuote = await mkQuote(50);
  await asUser(rider);
  const lBooking = (await rpc('create_booking_with_dispatch', lQuote, crypto.randomUUID(), 'wallet', null, 1000, assignedCoupon.code.toLowerCase())).booking;
  assert.equal(lBooking.payment_method, 'wallet');
  assert.equal(lBooking.payment_status, 'authorized');
  assert.equal(lBooking.fare_total_cents, 2000);
  assert.equal(lBooking.loyalty_coupon_percent, 20);
  assert.equal(lBooking.loyalty_coupon_discount_cents, 400);
  assert.equal(lBooking.loyalty_bucks_applied_cents, 1000);
  assert.equal(lBooking.loyalty_discount_cents, 1400);
  assert.equal(lBooking.amount_due_cents, 600);
  let lWallet = await rpc('get_my_wallet');
  assert.equal(lWallet.wallet.heldCents, 600);
  assert.equal(lWallet.wallet.balanceCents, 5500);
  loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 4000);
  assert.ok(loyalty.ledger.some((entry) => entry.kind === 'ride_redemption' && entry.amountCents === -1000 && entry.bookingId === lBooking.id));
  await assert.rejects(rpc('preview_booking_loyalty', 2000, 0, assignedCoupon.code), /already used/);
  await assert.rejects(rpc('create_booking_with_dispatch', await mkQuote(51), crypto.randomUUID(), 'wallet', null, 99999, null), /balance is too low/);
  // A pending cancellation returns the bucks and releases the coupon.
  assert.equal((await rpc('cancel_booking', lBooking.id)).status, 'cancelled');
  lWallet = await rpc('get_my_wallet');
  assert.equal(lWallet.wallet.heldCents, 0);
  assert.equal(lWallet.wallet.balanceCents, 5500);
  loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 5000);
  assert.ok(loyalty.ledger.some((entry) => entry.kind === 'redemption_refund' && entry.amountCents === 1000 && entry.bookingId === lBooking.id));
  assert.equal((await rpc('preview_booking_loyalty', 2000, 0, assignedCoupon.code)).couponDiscountCents, 400);
  await db.exec('reset role');
  assert.equal((await rows(`select status from public.loyalty_coupon_redemptions where booking_id='${lBooking.id}'`))[0].status, 'released');

  // Cash rides still require a verified backup card even with rewards; the whole request rolls back.
  await asUser(rider);
  await rpc('remove_rider_payment_method', savedMethod.id);
  await assert.rejects(
    rpc('create_booking_with_dispatch', await mkQuote(52), crypto.randomUUID(), 'cash', null, 500, assignedCoupon.code),
    /backup payment method is required/i
  );
  loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 5000);
  assert.equal((await rpc('preview_booking_loyalty', 2000, 0, assignedCoupon.code)).couponDiscountCents, 400);
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('save_rider_payment_method', rider, 'cus_rehearse1', 'pm_rehearse1', 'visa', '4242', 12, 2030, 'credit', true)).id, savedMethod.id);

  // A backup card cannot be removed during an active cash ride, and driver acceptance
  // re-checks that the card still exists and is not expired.
  await asUser(rider);
  const backupBooking = (await rpc('create_booking_with_dispatch', await mkQuote(53), crypto.randomUUID(), 'cash', null, 500, assignedCoupon.code)).booking;
  assert.equal(backupBooking.payment_method, 'cash');
  assert.equal(backupBooking.amount_due_cents, 1100);
  await assert.rejects(rpc('remove_rider_payment_method', savedMethod.id), /active cash ride/i);
  await db.exec('reset role');
  await db.exec(`update public.rider_payment_methods set exp_year = 2025, exp_month = 1 where id = '${savedMethod.id}'`);
  await asUser(driver);
  await assert.rejects(rpc('respond_to_booking', backupBooking.id, 'accept'), /not ready for driver acceptance/i);
  await db.exec('reset role');
  await db.exec(`update public.rider_payment_methods set exp_year = 2030, exp_month = 12 where id = '${savedMethod.id}'`);
  await asUser(rider);
  assert.equal((await rpc('cancel_booking', backupBooking.id)).status, 'cancelled');
  loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 5000);
  assert.equal((await rpc('preview_booking_loyalty', 2000, 0, assignedCoupon.code)).couponDiscountCents, 400);
  await rpc('remove_rider_payment_method', savedMethod.id);
  await db.exec('reset role; set role service_role');
  assert.equal((await rpc('save_rider_payment_method', rider, 'cus_rehearse1', 'pm_rehearse1', 'visa', '4242', 12, 2030, 'credit', true)).id, savedMethod.id);

  // A completed ride charges the discounted amount and earns 10% back in Steadlane Bucks.
  const pQuote = await mkQuote(54);
  await asUser(rider);
  const lBooking2 = (await rpc('create_booking_with_dispatch', pQuote, crypto.randomUUID(), 'wallet', null, 500, 'ride10')).booking;
  assert.equal(lBooking2.loyalty_coupon_percent, 10);
  assert.equal(lBooking2.loyalty_coupon_discount_cents, 200);
  assert.equal(lBooking2.loyalty_bucks_applied_cents, 500);
  assert.equal(lBooking2.amount_due_cents, 1300);
  await asUser(driver);
  assert.equal((await rpc('respond_to_booking', lBooking2.id, 'accept')).status, 'assigned');
  for (const status of ['driver_en_route', 'arrived', 'in_progress', 'completed']) await rpc('update_booking_lifecycle', lBooking2.id, status);
  await asUser(rider);
  lWallet = await rpc('get_my_wallet');
  assert.equal(lWallet.wallet.balanceCents, 4200);
  assert.ok(lWallet.transactions.some((entry) => entry.bookingId === lBooking2.id && entry.kind === 'ride_charge' && entry.amountCents === -1300));
  loyalty = await rpc('get_my_loyalty');
  assert.equal(loyalty.bucksBalanceCents, 4630);
  assert.equal(loyalty.lifetimeRedeemedCents, 500);
  const reward = loyalty.ledger.find((entry) => entry.kind === 'ride_reward' && entry.bookingId === lBooking2.id);
  assert.equal(reward.amountCents, 130);
  assert.ok(loyalty.ledger.some((entry) => entry.kind === 'ride_redemption' && entry.amountCents === -500 && entry.bookingId === lBooking2.id));
  await assert.rejects(rpc('preview_booking_loyalty', 2000, 0, 'RIDE10'), /already used/);

  // Owner coupon revoke and rider context view.
  await db.exec('reset role; set role service_role');
  const riderContext = await rpc('admin_get_loyalty', rider);
  assert.equal(riderContext.rider.bucksBalanceCents, 4630);
  assert.ok(riderContext.rider.ledger.some((entry) => entry.kind === 'ride_reward' && entry.amountCents === 130));
  assert.ok(riderContext.coupons.some((coupon) => coupon.code === 'RIDE10' && coupon.redemptionCount === 1));
  const revoked = await rpc('admin_revoke_loyalty_coupon', publicCoupon.id, driver);
  assert.equal(revoked.revoked, true);
  assert.equal((await rpc('admin_revoke_loyalty_coupon', publicCoupon.id, driver)).revoked, false);
  await asUser(rider);
  await assert.rejects(rpc('preview_booking_loyalty', 2000, 0, 'RIDE10'), /Coupon not found/);
  await db.exec('reset role');
  const lr = await rows("select has_column_privilege('authenticated','public.bookings','amount_due_cents','select') as due, has_column_privilege('authenticated','public.bookings','loyalty_coupon_id','select') as coupon, has_table_privilege('authenticated','public.loyalty_accounts','select') as accounts");
  assert.deepEqual(lr[0], { due: true, coupon: false, accounts: false });

  console.log("Passed migrations, gates, permissions, support, booking, simulated payment, eight cancellation cases, ride completion, Stripe fee earnings, and Steadlane Rewards.");
} catch (error) {
  console.error(error.message, error.position ?? "");
  process.exitCode = 1;
} finally {
  await db.close();
}
