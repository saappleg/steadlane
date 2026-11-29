import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = new URL(
  "../supabase/migrations/20261129000100_ride_lifecycle.sql",
  import.meta.url,
);

test("ride lifecycle migration keeps transport state separate from payment and request state", async () => {
  const sql = await readFile(migration, "utf8");
  assert.match(sql, /add column ride_status text not null default 'requested'/i);
  assert.match(sql, /create table public\.booking_ride_events/i);
  assert.match(sql, /create trigger record_booking_ride_status\s+after insert or update on public\.bookings/i);
  assert.match(sql, /create or replace function public\.advance_booking_ride_status/i);
  assert.match(sql, /booking\.assigned_driver_id = v_user_id/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /if v_booking\.ride_status = p_next_status then[\s\S]*?return pg_catalog\.to_jsonb\(v_booking\)/i);
  assert.match(sql, /when 'trip_in_progress' then p_next_status = 'completed'/i);
  assert.match(sql, /grant execute on function public\.advance_booking_ride_status\(uuid, text\) to authenticated/i);
  assert.match(sql, /create policy booking_ride_events_select_participant/i);
});
