import assert from "node:assert/strict";
import { createCipheriv, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import worker from "../src/worker.js";

const SUPABASE_URL = "https://steadlane-test.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_public_key";
const SUPABASE_SECRET_KEY = "sb_secret_test_server_key";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DRIVER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ID = "33333333-3333-4333-8333-333333333333";
const OWNER_ID = "44444444-4444-4444-8444-444444444444";
const BOOKING_ID = "55555555-5555-4555-8555-555555555555";
const ATTEMPT_ID = "66666666-6666-4666-8666-666666666666";
const APP_ORIGIN = "https://steadlane.example";
const TRIP_SECRET = "steadlane-test-trip-secret-with-at-least-32-characters";
const USER_TOKEN = `${"a".repeat(30)}.${"b".repeat(30)}.${"c".repeat(30)}`;
const DRIVER_TOKEN = `${"d".repeat(30)}.${"e".repeat(30)}.${"f".repeat(30)}`;
const OTHER_TOKEN = `${"g".repeat(30)}.${"h".repeat(30)}.${"i".repeat(30)}`;
const OWNER_TOKEN = `${"j".repeat(30)}.${"k".repeat(30)}.${"l".repeat(30)}`;

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    TRIP_SHARE_SECRET: TRIP_SECRET,
    GOOGLE_MAPS_API_KEY: "test_google_maps_server_key",
    RESEND_API_KEY: "re_test_steadlane_receipt_key_001",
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
  if (authorization === `Bearer ${OWNER_TOKEN}`) return { id: OWNER_ID, email: "owner@example.test" };
  return null;
}

function bookingRow(overrides = {}) {
  return {
    id: BOOKING_ID,
    assigned_driver_id: DRIVER_ID,
    pickup_label: "Pickup <script>alert(1)</script>",
    destination_label: "Destination & <b>Hall</b>",
    pickup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    status: "driver_en_route",
    payment_status: "paid",
    payment_method: "card",
    boarding_pin_required: true,
    fare_total_cents: 1600,
    currency: "USD",
    created_at: new Date().toISOString(),
    completed_at: null,
    extra_time_cents: 0,
    duration_minutes: 20,
    distance_miles: 10,
    stop_count: 0,
    dispatch_status: "waiting",
    ...overrides,
  };
}

function safetyFetchMock(t, { row = bookingRow(), ownerIsAdmin = false, runtime = {} } = {}) {
  const calls = [];
  installFetchMock(t, async (url, init = {}) => {
    calls.push(url.pathname);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      const user = authUserFor(init.headers);
      return user ? jsonResponse(user) : jsonResponse({}, 401);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      return jsonResponse(url.searchParams.get("id") === `eq.${row.id}` ? [row] : []);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: OWNER_ID, role: "passenger", full_name: "Owner Name", phone: "+15135550100", created_at: new Date().toISOString() }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      const body = JSON.parse(init.body);
      const user = authUserFor(init.headers);
      return jsonResponse({
        metadata: body.p_booking_ids.map((id) => ({
          bookingId: id,
          isOwnRequest: user?.id === USER_ID,
          requestedDriverName: null,
          driverName: null,
          dispatchEvents: [],
        })),
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_rider_boarding_pin") {
      assert.equal(authUserFor(init.headers)?.id, USER_ID, "only the rider may retrieve the PIN");
      assert.equal(JSON.parse(init.body).p_booking_id, row.id);
      const key = createHmac("sha256", TRIP_SECRET).update("steadlane-boarding-encryption-v1").digest();
      const iv = Buffer.alloc(12, 7);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(`steadlane-boarding-v1:${USER_ID}`));
      const encrypted = Buffer.concat([cipher.update("123456", "utf8"), cipher.final()]);
      return jsonResponse({ sealedPin: Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString("base64url") });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_push_recipients") {
      assert.equal(new Headers(init.headers).get("apikey"), SUPABASE_SECRET_KEY);
      return jsonResponse({
        bookingId: row.id,
        passengerId: USER_ID,
        driverId: DRIVER_ID,
        status: runtime.shareStatus || row.status,
        pickupLabel: row.pickup_label,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_assigned_booking_driver_profile") {
      return jsonResponse({
        profile: {
          driverId: DRIVER_ID,
          displayName: "Alex <River> Stone",
          hometown: "Cincinnati",
          languages: ["English"],
          vehicle: { make: "Toyota", model: "Camry", color: "Silver" },
          drivingStory: "Quiet rides.",
          licensePlate: "ABC123",
          photoObjectPath: null,
          rating: { average: 5, count: 1 },
        },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(ownerIsAdmin);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_list_ride_tip_reconciliations") {
      return jsonResponse({ items: [] });
    }
    if (url.origin === "https://api.resend.com" && url.pathname === "/emails") {
      return jsonResponse({ id: "email_test_001" });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });
  return calls;
}

test("trip safety requires booking access and returns a stable boarding code and signed share link", async (t) => {
  const calls = safetyFetchMock(t);
  const env = makeEnv();

  const noAuth = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`), env);
  assert.equal(noAuth.status, 401);

  const passenger = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  const passengerPayload = await passenger.json();
  assert.equal(passenger.status, 200, JSON.stringify(passengerPayload));
  assert.match(passengerPayload.safety.boardingCode, /^\d{6}$/);
  assert.ok(passengerPayload.safety.shareUrl.startsWith(`${APP_ORIGIN}/api/trip-share/`));
  const expiresIn = Date.parse(passengerPayload.safety.shareExpiresAt) - Date.now();
  assert.ok(expiresIn > 11.5 * 60 * 60 * 1000 && expiresIn <= 12 * 60 * 60 * 1000);

  const passengerAgain = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  const passengerAgainPayload = await passengerAgain.json();
  assert.equal(passengerAgainPayload.safety.boardingCode, passengerPayload.safety.boardingCode);

  const driver = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`, {
    headers: { authorization: `Bearer ${DRIVER_TOKEN}` },
  }), env);
  const driverPayload = await driver.json();
  assert.equal(driver.status, 200, JSON.stringify(driverPayload));
  assert.equal(driverPayload.safety.boardingCode, null);
  assert.ok(calls.some((path) => path === "/rest/v1/rpc/get_booking_dispatch_metadata"));
  const bookingCalls = calls.filter((path) => path === "/rest/v1/bookings");
  assert.ok(bookingCalls.length >= 3);

  const other = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`, {
    headers: { authorization: `Bearer ${OTHER_TOKEN}` },
  }), env);
  const otherPayload = await other.json();
  assert.equal(other.status, 403);
  assert.equal(otherPayload.error.code, "booking_access_denied");
});

test("riders who decline a boarding PIN can still access trip sharing", async (t) => {
  const calls = safetyFetchMock(t, { row: bookingRow({ boarding_pin_required: false }) });
  const response = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv());
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.safety.boardingCode, null);
  assert.ok(payload.safety.shareUrl.startsWith(`${APP_ORIGIN}/api/trip-share/`));
  assert.ok(!calls.includes("/rest/v1/rpc/get_rider_boarding_pin"));
});

test("public trip share page is signed, refreshes, escapes labels and hides private data", async (t) => {
  let sharedUrl;
  let token;
  safetyFetchMock(t);
  const env = makeEnv();

  const safety = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/safety`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  sharedUrl = (await safety.json()).safety.shareUrl;
  token = sharedUrl.split("/api/trip-share/")[1];

  const tokenPayload = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
  assert.deepEqual(Object.keys(tokenPayload).sort(), ["b", "c", "exp", "v"]);
  assert.ok(!JSON.stringify(tokenPayload).includes("Pickup") && !JSON.stringify(tokenPayload).includes("Destination"));
  assert.ok(!Buffer.from(token.split(".")[0], "base64url").toString("utf8").includes("Hall"));

  const share = await worker.fetch(new Request(sharedUrl, { headers: { "sec-fetch-site": "cross-site" } }), env);
  const html = await share.text();
  assert.equal(share.status, 200);
  assert.match(share.headers.get("content-type"), /^text\/html/);
  assert.equal(share.headers.get("cache-control"), "no-store");
  assert.match(share.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(share.headers.get("content-security-policy"), /script-src 'self' https:\/\/js\.stripe\.com/);
  assert.match(html, /<meta http-equiv="refresh" content="20">/);
  assert.match(html, /Driver on the way/);
  assert.match(html, /Pickup &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Destination &amp; &lt;b&gt;Hall&lt;\/b&gt;/);
  assert.match(html, /<p>Alex<\/p>/);
  assert.match(html, /Silver Toyota Camry/);
  assert.doesNotMatch(html, /River|Stone/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /ABC123/);
  assert.doesNotMatch(html, /rider@example\.test|passenger@example\.test/);
  assert.ok(html.includes('href="tel:911"'));
  assert.doesNotMatch(html, /style="/);

  const css = await worker.fetch(new Request(`${APP_ORIGIN}/trip-share.css`), env);
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type"), /^text\/css/);
  assert.match(await css.text(), /\.trip-share__call/);

  const tampered = `${token.startsWith("A") ? "B" : "A"}${token.slice(1)}`;
  const tamperedResponse = await worker.fetch(new Request(`${APP_ORIGIN}/api/trip-share/${tampered}`), env);
  assert.equal(tamperedResponse.status, 404);
  assert.match(tamperedResponse.headers.get("content-type"), /^text\/html/);
  assert.match(await tamperedResponse.text(), /invalid/i);

  const malformed = await worker.fetch(new Request(`${APP_ORIGIN}/api/trip-share/not-a-token`), env);
  assert.equal(malformed.status, 404);

  const realNow = Date.now;
  Date.now = () => realNow() + 13 * 60 * 60 * 1000;
  try {
    const expired = await worker.fetch(new Request(sharedUrl), env);
    assert.equal(expired.status, 410);
    assert.match(await expired.text(), /expired/i);
  } finally {
    Date.now = realNow;
  }
});

test("booking receipt is owner-only, gated, and sends a Resend receipt without leaking card data", async (t) => {
  let row = bookingRow({ status: "in_progress" });
  const resendRequests = [];
  installFetchMock(t, async (url, init = {}) => {
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      const user = authUserFor(init.headers);
      return user ? jsonResponse(user) : jsonResponse({}, 401);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") return jsonResponse([row]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      const body = JSON.parse(init.body);
      const user = authUserFor(init.headers);
      return jsonResponse({ metadata: body.p_booking_ids.map((id) => ({ bookingId: id, isOwnRequest: user?.id === USER_ID, requestedDriverName: null, driverName: null, dispatchEvents: [] })) });
    }
    if (url.origin === "https://api.resend.com" && url.pathname === "/emails") {
      resendRequests.push({ headers: new Headers(init.headers), body: JSON.parse(init.body) });
      return jsonResponse({ id: "email_test_001" });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });
  const requestReceipt = (token, env = makeEnv()) => worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/receipt`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: {},
  }), env);

  const notReady = await requestReceipt(USER_TOKEN);
  assert.equal(notReady.status, 409);
  assert.equal((await notReady.json()).error.code, "receipt_not_ready");
  assert.equal(resendRequests.length, 0);

  row = bookingRow({
    status: "completed",
    completed_at: new Date().toISOString(),
    extra_time_cents: 750,
    extra_time_paid_at: new Date().toISOString(),
    wait_fee_cents: 300,
    pickup_fee_cents: 250,
  });
  const driver = await requestReceipt(DRIVER_TOKEN);
  assert.equal(driver.status, 403);
  assert.equal((await driver.json()).error.code, "booking_access_denied");

  const unconfigured = await requestReceipt(USER_TOKEN, makeEnv({ RESEND_API_KEY: undefined }));
  assert.equal(unconfigured.status, 503);
  assert.equal((await unconfigured.json()).error.code, "email_not_configured");
  assert.equal(resendRequests.length, 0);

  const sent = await requestReceipt(USER_TOKEN);
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { receipt: { sent: true } });
  assert.equal(resendRequests.length, 1);
  const [email] = resendRequests;
  assert.equal(email.headers.get("authorization"), "Bearer re_test_steadlane_receipt_key_001");
  assert.deepEqual(email.body.to, ["rider@example.test"]);
  assert.equal(email.body.from, "Steadlane <no-reply@steadlane.now>");
  assert.match(email.body.subject, /Steadlane ride receipt/);
  assert.match(email.body.text, /Fare: \$16\.00/);
  assert.match(email.body.text, /Extra time charge: \$7\.50 \(paid\)/);
  assert.match(email.body.text, /Wait fee recorded: \$3\.00/);
  assert.match(email.body.text, /Pickup distance fee recorded: \$2\.50/);
  assert.match(email.body.text, /Total charged: \$23\.50/);
  assert.match(email.body.text, /Paid/);
  assert.match(email.body.text, new RegExp(BOOKING_ID));
  assert.match(email.body.text, /Pickup <script>alert\(1\)<\/script>/);
  assert.doesNotMatch(email.body.html, /<script>alert\(1\)<\/script>/);
  assert.match(email.body.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(JSON.stringify(email.body), /4242|card_number|cvc/i);

  installFetchMock(t, async (url, init = {}) => {
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") return jsonResponse([row]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: [{ bookingId: BOOKING_ID, isOwnRequest: true, requestedDriverName: null, driverName: null, dispatchEvents: [] }] });
    }
    if (url.origin === "https://api.resend.com") return jsonResponse({ message: "nope" }, 500);
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });
  const failed = await requestReceipt(USER_TOKEN);
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).error.code, "receipt_delivery_failed");
  assert.equal(resendRequests.length, 1);
});

test("booking receipt shows the discounted amount due after Steadlane Rewards", async (t) => {
  const resendRequests = [];
  let receiptSelect = "";
  const row = bookingRow({
    status: "completed",
    completed_at: new Date().toISOString(),
    fare_total_cents: 2000,
    amount_due_cents: 1100,
    loyalty_discount_cents: 900,
    loyalty_coupon_discount_cents: 400,
    loyalty_bucks_applied_cents: 500,
  });
  installFetchMock(t, async (url, init = {}) => {
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      receiptSelect = url.searchParams.get("select") || "";
      return jsonResponse([row]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: [{ bookingId: BOOKING_ID, isOwnRequest: true, requestedDriverName: null, driverName: null, dispatchEvents: [] }] });
    }
    if (url.origin === "https://api.resend.com" && url.pathname === "/emails") {
      resendRequests.push({ headers: new Headers(init.headers), body: JSON.parse(init.body) });
      return jsonResponse({ id: "email_test_002" });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });

  const response = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/receipt`, {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: {},
  }), makeEnv());

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { receipt: { sent: true } });
  assert.equal(resendRequests.length, 1);
  for (const column of ["amount_due_cents", "loyalty_discount_cents", "loyalty_coupon_discount_cents", "loyalty_bucks_applied_cents"]) {
    assert.equal(receiptSelect.split(",").includes(column), true, `receipt select includes ${column}`);
  }
  const [email] = resendRequests;
  assert.match(email.body.text, /Fare: \$20\.00/);
  assert.match(email.body.text, /Steadlane Rewards discount: -\$9\.00 \(coupon \$4\.00; Steadlane Bucks \$5\.00\)/);
  assert.doesNotMatch(email.body.text, /original fare/);
  assert.match(email.body.text, /Total charged: \$11\.00/);
  assert.doesNotMatch(email.body.text, /Total charged: \$20\.00/);
  assert.match(email.body.text, /Fare is the fare before Steadlane Rewards\. Total charged is the amount due after rewards plus any paid extra-time charge\./);
  assert.match(email.body.html, /Steadlane Rewards discount/);
});

test("client events validate input, rate limit, log one batch and alert on browser errors", async (t) => {
  const webhookRequests = [];
  const limiterKeys = [];
  let limiterSuccess = true;
  const originalError = console.error;
  const originalLog = console.log;
  const errorLogs = [];
  const infoLogs = [];
  console.error = (...args) => { errorLogs.push(args.join(" ")); };
  console.log = (...args) => { infoLogs.push(args.join(" ")); };
  t.after(() => { console.error = originalError; console.log = originalLog; });
  installFetchMock(t, async (url, init = {}) => {
    assert.equal(url.href, "https://alerts.example.test/hook");
    webhookRequests.push(JSON.parse(init.body));
    return jsonResponse({ ok: true });
  });
  const env = makeEnv({
    ALERT_WEBHOOK_URL: "https://alerts.example.test/hook",
    EVENT_RATE_LIMITER: {
      limit: async ({ key }) => {
        limiterKeys.push(key);
        return { success: limiterSuccess };
      },
    },
  });

  const funnel = await worker.fetch(apiRequest("/api/client-events", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.9" },
    body: { type: "funnel", name: "quote_shown", path: "/" },
  }), env);
  assert.equal(funnel.status, 202);
  assert.deepEqual(await funnel.json(), { accepted: 1 });
  assert.equal(webhookRequests.length, 0);
  assert.deepEqual(limiterKeys, ["ip:203.0.113.9"]);
  assert.ok(infoLogs.some((line) => line.includes('"event":"steadlane_client_event"') && line.includes('"quote_shown"')));

  const batch = await worker.fetch(apiRequest("/api/client-events", {
    method: "POST",
    body: {
      events: [
        { type: "error", name: "TypeError", source: "web", path: "/", message: "x".repeat(400) },
        { type: "funnel", name: "ride_requested", at: new Date().toISOString() },
      ],
    },
  }), env);
  assert.equal(batch.status, 202);
  assert.deepEqual(await batch.json(), { accepted: 2 });
  assert.equal(webhookRequests.length, 1);
  assert.match(webhookRequests[0].text, /client_error/);
  assert.match(webhookRequests[0].text, /TypeError/);
  assert.ok(webhookRequests[0].text.length < 400);
  assert.ok(errorLogs.some((line) => line.includes('"event":"steadlane_alert"')));
  assert.ok(!errorLogs.join("\n").includes("203.0.113.9"));

  const throttled = await worker.fetch(apiRequest("/api/client-events", {
    method: "POST",
    body: { type: "error", name: "SecondError", source: "web", path: "/" },
  }), env);
  assert.equal(throttled.status, 202);
  assert.equal(webhookRequests.length, 1);
  assert.ok(infoLogs.some((line) => line.includes('"SecondError"')));

  for (const body of [
    { type: "click", name: "x" },
    { type: "funnel", name: "quote_shown", email: "rider@example.test" },
    { type: "funnel", name: "" },
    { events: [] },
    { events: Array.from({ length: 11 }, () => ({ type: "funnel", name: "quote_shown" })) },
  ]) {
    const bad = await worker.fetch(apiRequest("/api/client-events", { method: "POST", body }), env);
    assert.equal(bad.status, 400, JSON.stringify(body));
    assert.equal((await bad.json()).error.code, "invalid_client_event");
  }

  const noOrigin = await worker.fetch(new Request(`${APP_ORIGIN}/api/client-events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "funnel", name: "quote_shown" }),
  }), env);
  assert.equal(noOrigin.status, 403);
  assert.equal((await noOrigin.json()).error.code, "origin_required");

  limiterSuccess = false;
  const limited = await worker.fetch(apiRequest("/api/client-events", {
    method: "POST",
    body: { type: "funnel", name: "quote_shown" },
  }), env);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error.code, "rate_limit_exceeded");

  installFetchMock(t, async () => { assert.fail("An http alert URL must never be called."); });
  const plainEnv = makeEnv({ ALERT_WEBHOOK_URL: "http://alerts.example.test/hook" });
  const insecureAlert = await worker.fetch(apiRequest("/api/client-events", {
    method: "POST",
    body: { type: "error", name: "ReferenceError" },
  }), plainEnv);
  assert.equal(insecureAlert.status, 202);
});

test("account export returns only the caller's profile and bookings without failing on a source outage", async (t) => {
  let failSources = false;
  installFetchMock(t, async (url, init = {}) => {
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${USER_TOKEN}`);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      if (failSources) return jsonResponse({ message: "down" }, 500);
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Rider Name", phone: "+15135550101", created_at: "2026-12-01T00:00:00.000Z" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      if (failSources) return jsonResponse({ message: "down" }, 500);
      assert.equal(url.searchParams.get("limit"), "1000");
      return jsonResponse([{ ...bookingRow(), passenger_id: USER_ID }]);
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });
  const env = makeEnv();

  const anonymous = await worker.fetch(apiRequest("/api/account/export"), env);
  assert.equal(anonymous.status, 401);

  const exported = await worker.fetch(apiRequest("/api/account/export", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  const payload = await exported.json();
  assert.equal(exported.status, 200);
  assert.equal(exported.headers.get("cache-control"), "no-store");
  assert.equal(exported.headers.get("content-disposition"), 'attachment; filename="steadlane-data-export.json"');
  assert.equal(payload.account.email, "rider@example.test");
  assert.equal(payload.account.profile.full_name, "Rider Name");
  assert.equal(payload.bookings.length, 1);
  assert.equal(payload.bookings[0].id, BOOKING_ID);
  assert.equal(payload.bookings[0].passenger_id, undefined);
  assert.ok(Number.isFinite(Date.parse(payload.exportedAt)));

  failSources = true;
  const degraded = await worker.fetch(apiRequest("/api/account/export", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  const degradedPayload = await degraded.json();
  assert.equal(degraded.status, 200);
  assert.deepEqual(degradedPayload.bookings, []);
  assert.equal(degradedPayload.account.profile, null);
  assert.equal(degradedPayload.account.email, "rider@example.test");
});

function operationsFetchMock(t, { ownerIsAdmin = false, failAll = false } = {}) {
  const tipUpdatedAt = "2026-12-27T12:00:00.000Z";
  installFetchMock(t, async (url, init = {}) => {
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      const user = authUserFor(init.headers);
      return user ? jsonResponse(user) : jsonResponse({}, 401);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: OWNER_ID, role: "passenger", full_name: "Owner Name", phone: "+15135550100", created_at: "2026-12-01T00:00:00.000Z" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      const user = authUserFor(init.headers);
      return jsonResponse(ownerIsAdmin && user?.id === OWNER_ID);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      if (failAll) return jsonResponse({ message: "down" }, 500);
      const headers = new Headers(init.headers);
      assert.equal(headers.get("authorization"), null, "owner operations must not read bookings with the owner's user token");
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY, "owner operations read bookings with the server key");
      const status = url.searchParams.get("status") || "";
      if (status.startsWith("in.")) {
        return jsonResponse([{
          id: BOOKING_ID, status: "in_progress", pickup_label: "CVG", destination_label: "Union Terminal",
          pickup_at: "2026-12-27T18:00:00.000Z", payment_status: "authorized", payment_method: "card",
        }]);
      }
      if (status === "eq.pending") {
        return jsonResponse([{
          id: ATTEMPT_ID, status: "pending", pickup_label: "Findlay Market", destination_label: "CVG",
          pickup_at: "2026-12-27T19:00:00.000Z", payment_status: "authorized", dispatch_status: "waiting",
        }]);
      }
      if (url.searchParams.get("payment_status") === "eq.reconciliation_required") {
        return jsonResponse([{
          id: BOOKING_ID, pickup_label: "CVG", destination_label: "Union Terminal", fare_total_cents: 2400,
          currency: "USD", created_at: "2026-12-27T11:00:00.000Z",
        }]);
      }
      if (url.searchParams.get("extra_time_failed") === "eq.true") {
        return jsonResponse([{
          id: ATTEMPT_ID, pickup_label: "Union Terminal", destination_label: "CVG", extra_time_cents: 750,
          currency: "USD", created_at: "2026-12-27T11:30:00.000Z",
        }]);
      }
      if (url.searchParams.get("payment_method") === "in.(cash_app,zelle,venmo_manual)") {
        assert.equal(url.searchParams.get("status"), "eq.cancelled");
        const reasonFilter = /^ilike\.\*(.+)\*$/.exec(url.searchParams.get("cancellation_reason") || "");
        assert.ok(reasonFilter, "Cash App refund review uses an ilike filter");
        const needle = reasonFilter[1].toLowerCase();
        const reviewReasons = [
          "No fee. Cash App refund review required.",
          "Cancellation fee retained from Cash App payment. Review any remaining balance for refund.",
        ];
        assert.ok(reviewReasons.every((reason) => reason.toLowerCase().includes(needle)), `filter ${reasonFilter[0]} must match every Cash App refund-review reason`);
        return jsonResponse([{
          id: ATTEMPT_ID, pickup_label: "Union Terminal", destination_label: "Findlay Market",
          amount_due_cents: 1100, currency: "USD", created_at: "2026-12-27T13:00:00.000Z",
          cancellation_reason: reviewReasons[1],
        }]);
      }
      return jsonResponse([]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/list_payment_risk_events") {
      if (failAll) return jsonResponse({ message: "down" }, 500);
      return jsonResponse([{
        kind: "dispute", sourceId: "dp_e2edispute001", bookingId: BOOKING_ID, paymentIntentId: "pi_steadlane001",
        chargeId: "ch_steadlane001", amountCents: 2400, currency: "usd", status: "needs_response",
        reason: "fraudulent", evidenceDueBy: "2027-01-05T12:00:00.000Z", openedAt: "2026-12-29T12:00:00.000Z",
        updatedAt: "2026-12-29T12:05:00.000Z",
      }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_list_ride_tip_reconciliations") {
      if (failAll) return jsonResponse({ message: "down" }, 500);
      return jsonResponse({
        items: [{
          bookingId: BOOKING_ID,
          paymentAttemptId: ATTEMPT_ID,
          paymentIntentId: "pi_steadlane001",
          transferId: null,
          amountCents: 500,
          status: "reconciliation_required",
          lastError: null,
          updatedAt: tipUpdatedAt,
        }],
      });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });
  return { tipUpdatedAt };
}

test("owner operations returns bounded queues to the owner only", async (t) => {
  operationsFetchMock(t, { ownerIsAdmin: false });
  const env = makeEnv();

  const anonymous = await worker.fetch(apiRequest("/api/admin/operations"), env);
  assert.equal(anonymous.status, 401);

  const nonOwner = await worker.fetch(apiRequest("/api/admin/operations", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(nonOwner.status, 403);
  assert.equal((await nonOwner.json()).error.code, "pricing_admin_required");

  const { tipUpdatedAt } = operationsFetchMock(t, { ownerIsAdmin: true });
  const owner = await worker.fetch(apiRequest("/api/admin/operations", {
    headers: { authorization: `Bearer ${OWNER_TOKEN}` },
  }), env);
  const payload = await owner.json();
  assert.equal(owner.status, 200, JSON.stringify(payload));
  const { operations } = payload;
  assert.ok(Number.isFinite(Date.parse(operations.generatedAt)));
  assert.deepEqual(operations.counts, {
    activeRides: 1, pendingRequests: 1, paymentReview: 2, failedExtraTime: 1, tipReconciliations: 1, paymentRiskEvents: 1,
  });
  assert.deepEqual(operations.activeRides, [{
    id: BOOKING_ID, status: "in_progress", pickupLabel: "CVG", destinationLabel: "Union Terminal",
    pickupAt: "2026-12-27T18:00:00.000Z", paymentStatus: "authorized", paymentMethod: "card",
  }]);
  assert.deepEqual(operations.pendingRequests, [{
    id: ATTEMPT_ID, pickupLabel: "Findlay Market", destinationLabel: "CVG",
    pickupAt: "2026-12-27T19:00:00.000Z", paymentStatus: "authorized", dispatchStatus: "waiting",
  }]);
  assert.deepEqual(operations.paymentReview, [{
    id: BOOKING_ID, bookingId: BOOKING_ID, kind: "card_payment", label: "CVG to Union Terminal",
    amountCents: 2400, currency: "USD", createdAt: "2026-12-27T11:00:00.000Z",
  }, {
    id: ATTEMPT_ID, bookingId: ATTEMPT_ID, kind: "cash_app_refund_review", label: "Union Terminal to Findlay Market",
    amountCents: 1100, currency: "USD", createdAt: "2026-12-27T13:00:00.000Z",
  }]);
  assert.deepEqual(operations.failedExtraTime, [{
    id: ATTEMPT_ID, bookingId: ATTEMPT_ID, label: "Union Terminal to CVG",
    amountCents: 750, currency: "USD", createdAt: "2026-12-27T11:30:00.000Z",
  }]);
  assert.deepEqual(operations.tipReconciliations, [{
    id: ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 500, currency: "USD",
    status: "reconciliation_required", createdAt: tipUpdatedAt,
  }]);
  assert.deepEqual(operations.paymentRiskEvents, [{
    id: "dp_e2edispute001", kind: "dispute", bookingId: BOOKING_ID, status: "needs_response",
    reason: "fraudulent", amountCents: 2400, currency: "USD",
    evidenceDueBy: "2027-01-05T12:00:00.000Z", updatedAt: "2026-12-29T12:05:00.000Z",
  }]);
  assert.doesNotMatch(JSON.stringify(payload), /rider@example\.test|passenger@example\.test|Owner Name/);
});

test("owner operations reports 502 only when every source is unavailable", async (t) => {
  operationsFetchMock(t, { ownerIsAdmin: true, failAll: true });
  const response = await worker.fetch(apiRequest("/api/admin/operations", {
    headers: { authorization: `Bearer ${OWNER_TOKEN}` },
  }), makeEnv());
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "operations_unavailable");
});

test("owner operation retries validate jobs and respect closed gates", async (t) => {
  operationsFetchMock(t, { ownerIsAdmin: true });
  const env = makeEnv();
  const send = (body) => worker.fetch(apiRequest("/api/admin/operations/retry", {
    method: "POST",
    headers: { authorization: `Bearer ${OWNER_TOKEN}` },
    body,
  }), env);

  const invalid = await send({ job: "delete_everything" });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, "invalid_operation_job");

  const tips = await send({ job: "tip_transfers" });
  assert.equal(tips.status, 200);
  assert.deepEqual(await tips.json(), { result: { job: "tip_transfers", skipped: true, processed: 0 } });

  const cards = await send({ job: "card_releases" });
  assert.equal(cards.status, 200);
  assert.deepEqual(await cards.json(), { result: { job: "card_releases", skipped: true, processed: null } });

  const refunds = await send({ job: "refunds" });
  assert.equal(refunds.status, 200);
  assert.deepEqual(await refunds.json(), { result: { job: "refunds", skipped: true, processed: null } });

  const nonOwner = await worker.fetch(apiRequest("/api/admin/operations/retry", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { job: "refunds" },
  }), env);
  assert.equal(nonOwner.status, 403);
});

test("scheduled job failures log a structured alert and post to the alert webhook", async (t) => {
  const webhookRequests = [];
  const originalLog = console.log;
  const originalError = console.error;
  const logs = [];
  const errors = [];
  console.log = (...args) => { logs.push(args.join(" ")); };
  console.error = (...args) => { errors.push(args.join(" ")); };
  t.after(() => { console.log = originalLog; console.error = originalError; });
  installFetchMock(t, async (url, init = {}) => {
    if (url.href === "https://alerts.example.test/hook") {
      webhookRequests.push(JSON.parse(init.body));
      return jsonResponse({ ok: true });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_pending_ride_tip_transfers") {
      return jsonResponse({ message: "down" }, 500);
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });
  await worker.scheduled({}, makeEnv({
    STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY: "sk_test_steadlane_test_worker_key_001",
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001",
    STRIPE_WEBHOOK_SECRET: "whsec_steadlane_test_worker_secret_001",
    ALERT_WEBHOOK_URL: "https://alerts.example.test/hook",
  }), {});
  assert.equal(webhookRequests.length, 1);
  assert.match(webhookRequests[0].text, /tip_transfers/);
  assert.ok(logs.some((line) => line.includes('"event":"steadlane_scheduled_job"') && line.includes('"ok":false') && line.includes('"job":"tip_transfers"')));
  assert.ok(errors.some((line) => line.includes('"event":"steadlane_alert"') && line.includes("scheduled_jobs_failed")));
});

function fakeCaches() {
  const store = new Map();
  const cache = {
    async match(request) {
      const key = typeof request === "string" ? request : request.url;
      const stored = store.get(key);
      return stored ? stored.clone() : undefined;
    },
    async put(request, response) {
      const key = typeof request === "string" ? request : request.url;
      store.set(key, response.clone());
    },
  };
  return { store, cache };
}

function installFakeCaches(t) {
  const priorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const { store, cache } = fakeCaches();
  Object.defineProperty(globalThis, "caches", { value: { default: cache }, configurable: true, writable: true });
  t.after(() => {
    if (priorDescriptor) Object.defineProperty(globalThis, "caches", priorDescriptor);
    else delete globalThis.caches;
  });
  return store;
}

function googleCincinnatiMock(t) {
  let upstreamCalls = 0;
  installFetchMock(t, async (url, init = {}) => {
    upstreamCalls += 1;
    assert.equal(url.origin, "https://places.googleapis.com");
    assert.equal(url.pathname, "/v1/places:autocomplete");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("X-Goog-Api-Key"), "test_google_maps_server_key");
    const input = JSON.parse(init.body).input || "";
    const suggestion = /louisville/i.test(input)
      ? { placeId: "kentucky_louisville_001", text: { text: "Louisville, KY" } }
      : { placeId: "ohio_cincinnati_001", text: { text: "Cincinnati, OH" } };
    return jsonResponse({ suggestions: [{ placePrediction: suggestion }] });
  });
  return () => upstreamCalls;
}

test("address search cache skips upstream calls and cache hits do not use the daily budget", async (t) => {
  installFakeCaches(t);
  const upstreamCalls = googleCincinnatiMock(t);
  const env = makeEnv({ ADDRESS_DAILY_LIMIT: "1" });

  const first = await worker.fetch(apiRequest("/api/address?q=Cincinnati"), env);
  assert.equal(first.status, 200);
  const firstPayload = await first.json();
  assert.deepEqual(firstPayload.suggestions.map(({ placeId }) => placeId), ["gp_ohio_cincinnati_001"]);
  assert.equal(upstreamCalls(), 1);

  const cached = await worker.fetch(apiRequest("/api/address?q=cincinnati"), env);
  assert.equal(cached.status, 200);
  assert.deepEqual((await cached.json()).suggestions.map(({ placeId }) => placeId), ["gp_ohio_cincinnati_001"]);
  assert.equal(upstreamCalls(), 1);

  const overBudget = await worker.fetch(apiRequest("/api/address?q=Louisville"), env);
  assert.equal(overBudget.status, 503);
  assert.deepEqual(await overBudget.json(), {
    error: { code: "address_search_limit", message: "Address search is busy right now. Try again later." },
  });
  assert.equal(upstreamCalls(), 1);
});

test("address budget can be disabled and the limiter is configured for production and preview", async (t) => {
  installFakeCaches(t);
  const upstreamCalls = googleCincinnatiMock(t);
  const env = makeEnv({ ADDRESS_DAILY_LIMIT: "0" });
  assert.equal((await worker.fetch(apiRequest("/api/address?q=Cincinnati"), env)).status, 200);
  assert.equal((await worker.fetch(apiRequest("/api/address?q=Louisville"), env)).status, 200);
  assert.equal(upstreamCalls(), 2);

  const wrangler = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  const productionLimiter = wrangler.ratelimits.find(({ name }) => name === "EVENT_RATE_LIMITER");
  const previewLimiter = wrangler.previews.ratelimits.find(({ name }) => name === "EVENT_RATE_LIMITER");
  assert.deepEqual(productionLimiter?.simple, { limit: 30, period: 60 });
  assert.deepEqual(previewLimiter?.simple, { limit: 30, period: 60 });
  assert.equal(productionLimiter?.namespace_id, "84001905");
  assert.equal(previewLimiter?.namespace_id, "84002905");
  assert.notEqual(productionLimiter?.namespace_id, previewLimiter?.namespace_id);
});
