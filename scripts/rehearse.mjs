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
  console.log("Passed migration chain, default gates, cleanup SQL, grants, support retries and isolation.");
} catch (error) {
  console.error(error.message, error.detail ?? "", error.where ?? "", error.position ?? "");
  process.exitCode = 1;
} finally {
  await db.close();
}
