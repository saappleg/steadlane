import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import worker from "../src/worker.js";

const SUPABASE_URL = "https://steadlane-test.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_public_key";
const SUPABASE_SECRET_KEY = "sb_secret_test_server_key";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DRIVER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ID = "33333333-3333-4333-8333-333333333333";
const BOOKING_ID = "55555555-5555-4555-8555-555555555555";
const MESSAGE_ONE_ID = "77777777-7777-4777-8777-777777777777";
const MESSAGE_TWO_ID = "88888888-8888-4888-8888-888888888888";
const CLIENT_MESSAGE_ID = "99999999-9999-4999-8999-999999999999";
const APP_ORIGIN = "https://steadlane.example";
const USER_TOKEN = `${"a".repeat(30)}.${"b".repeat(30)}.${"c".repeat(30)}`;
const DRIVER_TOKEN = `${"d".repeat(30)}.${"e".repeat(30)}.${"f".repeat(30)}`;
const OTHER_TOKEN = `${"g".repeat(30)}.${"h".repeat(30)}.${"i".repeat(30)}`;

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    ADDRESS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ROUTE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    MAP_TILE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    SUPPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    EVENT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    BOOKING_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: { fetch() { throw new Error("Unexpected static asset request in Worker test."); } },
    ...overrides,
  };
}

function messagesEnv(overrides = {}) {
  return makeEnv({ RIDE_MESSAGES_ENABLED: "true", ...overrides });
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function apiRequest(path, { method = "GET", body, headers = {} } = {}) {
  const requestHeaders = new Headers({ origin: APP_ORIGIN, ...headers });
  if (body !== undefined) requestHeaders.set("content-type", "application/json");
  return new Request(`${APP_ORIGIN}${path}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function installFetchMock(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => handler(new URL(input), init);
  t.after(() => { globalThis.fetch = originalFetch; });
}

function authUserFor(headers) {
  const authorization = new Headers(headers).get("authorization");
  if (authorization === `Bearer ${USER_TOKEN}`) return { id: USER_ID, email: "rider@example.test" };
  if (authorization === `Bearer ${DRIVER_TOKEN}`) return { id: DRIVER_ID, email: "driver@example.test" };
  if (authorization === `Bearer ${OTHER_TOKEN}`) return { id: OTHER_ID, email: "other@example.test" };
  return null;
}

function messageRow(id, templateKey, senderRole, createdAt) {
  return { id, templateKey, senderRole, createdAt };
}

test("quick messages migration keeps storage private and grants only authenticated RPC access", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261227000100_booking_quick_messages.sql", import.meta.url), "utf8");
  assert.match(sql, /create table private\.booking_quick_messages/i);
  assert.match(sql, /alter table private\.booking_quick_messages enable row level security/i);
  assert.match(sql, /revoke all on table private\.booking_quick_messages from public, anon, authenticated, service_role/i);
  assert.match(sql, /grant execute on function public\.send_booking_quick_message\(uuid, text, uuid\) to authenticated/i);
  assert.match(sql, /grant execute on function public\.get_booking_quick_messages\(uuid\) to authenticated/i);
  assert.doesNotMatch(sql, /grant\s+(select|insert|update|delete|all)\s+on\s+(table\s+)?private\.booking_quick_messages\s+to\s+(anon|authenticated)/i);
  for (const key of ["at_pickup", "coming_out", "two_minutes", "on_my_way", "rideshare_zone", "at_door", "running_late", "waiting"]) {
    assert.ok(sql.includes(`'${key}'`), key);
  }
  assert.match(sql, /interval '60 seconds'/i);
  assert.match(sql, /limit 50/i);
});

test("quick messages stay closed until enabled and config reports the flag", async (t) => {
  installFetchMock(t, async (url) => {
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const off = makeEnv();
  const getOff = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`), off);
  assert.equal(getOff.status, 503);
  assert.equal((await getOff.json()).error.code, "ride_messages_not_enabled");
  const postOff = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { templateKey: "on_my_way", clientMessageId: CLIENT_MESSAGE_ID },
  }), off);
  assert.equal(postOff.status, 503);
  assert.equal((await postOff.json()).error.code, "ride_messages_not_enabled");

  assert.equal((await (await worker.fetch(apiRequest("/api/config"), off)).json()).rideMessagesEnabled, false);
  assert.equal((await (await worker.fetch(apiRequest("/api/config"), messagesEnv())).json()).rideMessagesEnabled, true);
  assert.equal((await (await worker.fetch(apiRequest("/api/config"), makeEnv({ RIDE_MESSAGES_ENABLED: "TRUE" }))).json()).rideMessagesEnabled, false);
});

test("quick message list requires auth, validates input, and returns normalized messages from the user RPC", async (t) => {
  const calls = [];
  let rpcResponse = () => jsonResponse([
    messageRow(MESSAGE_TWO_ID, "at_pickup", "driver", "2026-12-27T12:01:00.000Z"),
    messageRow(MESSAGE_ONE_ID, "on_my_way", "passenger", "2026-12-27T12:00:00.000Z"),
  ]);
  installFetchMock(t, async (url, init = {}) => {
    calls.push({ url, init });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      const user = authUserFor(init.headers);
      return user ? jsonResponse(user) : jsonResponse({}, 401);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_quick_messages") {
      const headers = new Headers(init.headers);
      assert.equal(init.method, "POST");
      assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.notEqual(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: BOOKING_ID });
      return rpcResponse();
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const env = messagesEnv();
  const anonymous = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`), env);
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).error.code, "sign_in_required");

  const badId = await worker.fetch(apiRequest("/api/bookings/not-a-uuid/messages", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(badId.status, 400);
  assert.equal((await badId.json()).error.code, "invalid_booking_id");

  const listed = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(listed.status, 200);
  assert.deepEqual(await listed.json(), {
    messages: [
      messageRow(MESSAGE_ONE_ID, "on_my_way", "passenger", "2026-12-27T12:00:00.000Z"),
      messageRow(MESSAGE_TWO_ID, "at_pickup", "driver", "2026-12-27T12:01:00.000Z"),
    ],
  });
  const restCalls = calls.filter(({ url }) => url.pathname.startsWith("/rest/v1/"));
  assert.ok(restCalls.length >= 1);
  for (const { init } of restCalls) {
    const headers = new Headers(init.headers);
    assert.notEqual(headers.get("apikey"), SUPABASE_SECRET_KEY);
    assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
  }

  for (const invalid of [
    () => jsonResponse({ messages: [] }),
    () => jsonResponse([messageRow("not-a-uuid", "at_pickup", "driver", "2026-12-27T12:00:00.000Z")]),
    () => jsonResponse([messageRow(MESSAGE_ONE_ID, "unknown_key", "driver", "2026-12-27T12:00:00.000Z")]),
    () => jsonResponse([messageRow(MESSAGE_ONE_ID, "at_pickup", "owner", "2026-12-27T12:00:00.000Z")]),
    () => jsonResponse([messageRow(MESSAGE_ONE_ID, "at_pickup", "driver", "not-a-date")]),
    () => jsonResponse([{ ...messageRow(MESSAGE_ONE_ID, "at_pickup", "driver", "2026-12-27T12:00:00.000Z"), senderId: DRIVER_ID }]),
    () => jsonResponse(Array.from({ length: 51 }, (_, index) => messageRow(MESSAGE_ONE_ID, "at_pickup", "driver", `2026-12-27T12:00:${String(index).padStart(2, "0")}.000Z`))),
  ]) {
    rpcResponse = invalid;
    const malformed = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    }), env);
    assert.equal(malformed.status, 502);
    assert.equal((await malformed.json()).error.code, "quick_messages_invalid_response");
  }

  rpcResponse = () => jsonResponse({ code: "42501", message: "Quick message access denied" }, 403);
  const denied = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, "booking_access_denied");

  rpcResponse = () => jsonResponse({ code: "42501", message: "Quick message access denied" }, 400);
  const deniedFromBadRequest = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(deniedFromBadRequest.status, 403);
  assert.equal((await deniedFromBadRequest.json()).error.code, "booking_access_denied");

  rpcResponse = () => jsonResponse({ code: "P0002", message: "Quick message booking not found" }, 400);
  const missing = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, "booking_not_found");
});

test("quick message send validates the body, uses the user RPC, and confirms the saved message", async (t) => {
  const stored = new Map();
  let nextId = 0;
  let forcedError = null;
  let forceMalformed = false;
  installFetchMock(t, async (url, init = {}) => {
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      const user = authUserFor(init.headers);
      return user ? jsonResponse(user) : jsonResponse({}, 401);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/send_booking_quick_message") {
      if (forcedError) return forcedError();
      const headers = new Headers(init.headers);
      assert.equal(init.method, "POST");
      assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.notEqual(headers.get("apikey"), SUPABASE_SECRET_KEY);
      const body = JSON.parse(init.body);
      assert.equal(body.p_booking_id, BOOKING_ID);
      const key = `${body.p_booking_id}:${body.p_client_message_id}`;
      const previous = stored.get(key);
      if (previous) {
        if (previous.templateKey !== body.p_template_key) {
          return jsonResponse({ code: "22023", message: "Quick message ID was already used for a different message" }, 400);
        }
        return jsonResponse(previous);
      }
      nextId += 1;
      const row = {
        id: nextId === 1 ? MESSAGE_ONE_ID : MESSAGE_TWO_ID,
        bookingId: BOOKING_ID,
        templateKey: body.p_template_key,
        senderRole: "passenger",
        createdAt: `2026-12-27T12:0${nextId}:00.000Z`,
      };
      stored.set(key, row);
      if (forceMalformed) return jsonResponse({ ...row, bookingId: MESSAGE_TWO_ID });
      return jsonResponse(row);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = messagesEnv();
  const send = (body, headers = { authorization: `Bearer ${USER_TOKEN}` }, method = "POST") => worker.fetch(
    apiRequest(`/api/bookings/${BOOKING_ID}/messages`, { method, headers, body }),
    env,
  );

  const anonymous = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/messages`, {
    method: "POST",
    body: { templateKey: "on_my_way", clientMessageId: CLIENT_MESSAGE_ID },
  }), env);
  assert.equal(anonymous.status, 401);

  for (const invalidBody of [
    {},
    { templateKey: "on_my_way" },
    { templateKey: "on_my_way", clientMessageId: "not-a-uuid" },
    { templateKey: "unknown_key", clientMessageId: CLIENT_MESSAGE_ID },
    { templateKey: "on_my_way", clientMessageId: CLIENT_MESSAGE_ID, message: "free text" },
    { templateKey: "on_my_way", clientMessageId: CLIENT_MESSAGE_ID, extra: true },
    { templateKey: 7, clientMessageId: CLIENT_MESSAGE_ID },
  ]) {
    const invalid = await send(invalidBody);
    assert.equal(invalid.status, 400, JSON.stringify(invalidBody));
    assert.equal((await invalid.json()).error.code, "invalid_quick_message");
  }
  assert.equal(stored.size, 0);

  const sent = await send({ templateKey: "on_my_way", clientMessageId: CLIENT_MESSAGE_ID });
  assert.equal(sent.status, 201);
  assert.deepEqual(await sent.json(), {
    message: {
      id: MESSAGE_ONE_ID,
      templateKey: "on_my_way",
      senderRole: "passenger",
      createdAt: "2026-12-27T12:01:00.000Z",
    },
  });

  const retried = await send({ templateKey: "on_my_way", clientMessageId: CLIENT_MESSAGE_ID });
  assert.equal(retried.status, 201);
  assert.deepEqual(await retried.json(), {
    message: {
      id: MESSAGE_ONE_ID,
      templateKey: "on_my_way",
      senderRole: "passenger",
      createdAt: "2026-12-27T12:01:00.000Z",
    },
  });
  assert.equal(stored.size, 1);

  const conflict = await send({ templateKey: "at_pickup", clientMessageId: CLIENT_MESSAGE_ID });
  assert.equal(conflict.status, 400);
  assert.equal((await conflict.json()).error.code, "invalid_request");

  forceMalformed = true;
  const malformed = await send({ templateKey: "at_pickup", clientMessageId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  assert.equal(malformed.status, 502);
  assert.equal((await malformed.json()).error.code, "quick_messages_invalid_response");
  forceMalformed = false;

  for (const [payload, status, code] of [
    [{ code: "P0001", message: "Too many quick messages. Wait a moment and try again." }, 429, "message_rate_limited"],
    [{ code: "P0001", message: "Quick messages are available only for an active ride." }, 409, "quick_message_unavailable"],
    [{ code: "42501", message: "Quick message access denied" }, 403, "booking_access_denied"],
    [{ code: "P0002", message: "Quick message booking not found" }, 404, "booking_not_found"],
  ]) {
    forcedError = () => jsonResponse(payload, 400);
    const failed = await send({ templateKey: "at_pickup", clientMessageId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    assert.equal(failed.status, status, payload.message);
    assert.equal((await failed.json()).error.code, code);
  }
  forcedError = () => jsonResponse({ code: "42501", message: "Quick message access denied" }, 403);
  const denied = await send({ templateKey: "at_pickup", clientMessageId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, "booking_access_denied");
});
