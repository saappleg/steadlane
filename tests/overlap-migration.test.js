import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = new URL(
  "../supabase/migrations/20261128190000_prevent_driver_overlapping_bookings.sql",
  import.meta.url,
);

test("Supabase driver overlap migration rejects existing conflicts before installing the trigger", async () => {
  const sql = await readFile(migration, "utf8");
  assert.match(sql, /Existing assigned rides overlap for a driver/);
  assert.match(sql, /create trigger prevent_driver_booking_overlap\s+before insert or update on public\.bookings/i);
});

test("driver overlap trigger serializes assignment and checks full ride time windows", async () => {
  const sql = await readFile(migration, "utf8");
  assert.match(sql, /pg_catalog\.pg_advisory_xact_lock\s*\(/i);
  assert.match(sql, /pg_catalog\.hashtextextended\('steadlane-driver:'/i);
  assert.match(sql, /pg_catalog\.make_interval\(secs => new\.duration_seconds/i);
  assert.match(sql, /pg_catalog\.make_interval\(secs => existing\.duration_seconds/i);
  assert.match(sql, /\)\s*&&\s*pg_catalog\.tstzrange/i);
  assert.match(sql, /errcode = '23P01'/i);
});
