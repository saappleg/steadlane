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
  for (const file of (await readdir(dir)).filter(f => f.endsWith(".sql")).sort()) {
    console.log(file);
    if (file.startsWith("20261207084744")) {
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
    insert into public.driver_weekly_availability(driver_id,day_of_week,start_time,end_time)
      select '${driver}', d,'00:00','23:59' from generate_series(1,7) d;
    insert into public.ride_quotes(id,passenger_id,pickup_label,pickup_latitude,pickup_longitude,
      destination_label,destination_latitude,destination_longitude,pickup_at,passenger_count,
      distance_meters,duration_seconds,distance_miles,duration_minutes,route_geometry,
      fare_base_cents,fare_distance_cents,fare_duration_cents,fare_minimum_adjustment_cents,
      fare_booking_fee_cents,fare_stop_cents,fare_known_subtotal_cents,fare_total_cents,pricing_version,expires_at)
    values ('${quote}','${rider}','Pickup',39.1,-84.5,'Destination',39.2,-84.6,
      (date_trunc('day',now() at time zone 'America/New_York')+interval '36 hours') at time zone 'America/New_York',
      1,16093,1200,10,20,'{"type":"LineString","coordinates":[[-84.5,39.1],[-84.6,39.2]]}',
      300,1800,600,0,100,0,2800,2800,'sample-v1',now()+interval '10 minutes');
  `);
  await asUser(rider);
  const book = () => rpc('create_booking_with_dispatch',quote,key,'card',null);
  await assert.rejects(book(), /Feature is disabled/);
  await db.exec("reset role; update private.live_ride_feature_flags set booking_enabled=true,payments_enabled=true,lifecycle_enabled=true");
  await asUser(rider);
  const {booking} = await book();
  assert.equal(booking.status,'pending');
  assert.equal((await book()).booking.id,booking.id);
  const id = booking.id;
  const payment = await rpc('prepare_booking_payment_intent',id);
  const attempt = payment.payment_attempt_id;
  assert.equal(payment.amount_cents,2800);
  await db.exec("reset role; set role service_role");
  const intent = 'pi_synthetic';
  await rpc('record_booking_payment_intent',attempt,id,intent);
  const webhook = (event,type,received,held,status) => rpc('process_stripe_webhook_event',
    event,type,false,attempt,id,null,intent,2800,received,held,null,'usd',null,status,'manual',new Date());
  await webhook('evt_hold','payment_intent.amount_capturable_updated',0,2800,'requires_capture');
  await asUser(driver);
  await rpc('respond_to_booking',id,'accept');
  await db.exec("reset role; set role service_role");
  await rpc('prepare_booking_capture',id);
  await webhook('evt_paid','payment_intent.succeeded',2800,0,'succeeded');
  await asUser(driver);
  for (const status of ['driver_en_route','arrived','in_progress','completed']) {
    assert.equal((await rpc('update_booking_lifecycle',id,status)).status,status);
  }
  await db.exec('reset role');
  assert.deepEqual(await rows('select status,payment_status from bookings'),[{status:'completed',payment_status:'paid'}]);
  console.log("Passed migrations, gates, permissions, support, booking, simulated payment and ride completion.");
} catch (error) {
  console.error(error.message, error.detail ?? "", error.where ?? "", error.position ?? "");
  process.exitCode = 1;
} finally {
  await db.close();
}
