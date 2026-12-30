import assert from "node:assert/strict";
import test from "node:test";
import { createBookingApi } from "../src/booking-api.js";
import worker from "../src/worker.js";

const SUPABASE_URL = "https://steadlane-test.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_public_key";
const SUPABASE_SECRET_KEY = "sb_secret_test_server_key";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const COUPON_ID = "33333333-3333-4333-8333-333333333333";
const QUOTE_ID = "44444444-4444-4444-8444-444444444444";
const BOOKING_ID = "55555555-5555-4555-8555-555555555555";
const ENTRY_ID = "66666666-6666-4666-8666-666666666666";
const USER_TOKEN = `${"a".repeat(30)}.${"b".repeat(30)}.${"c".repeat(30)}`;
const APP_ORIGIN = "https://steadlane.example";

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function apiRequest(path, { method = "GET", body, headers = {} } = {}) {
  const requestHeaders = new Headers({
    origin: APP_ORIGIN, authorization: `Bearer ${USER_TOKEN}`, ...headers,
  });
  if (body !== undefined) requestHeaders.set("content-type", "application/json");
  return new Request(`${APP_ORIGIN}${path}`, {
    method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY: "sk_test_steadlane_test_worker_key_001",
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001",
    STRIPE_WEBHOOK_SECRET: "whsec_steadlane_test_worker_secret_001",
    STRIPE_REFUNDS_ENABLED: "true",
    BOOKING_ENABLED: "true",
    WALLET_ENABLED: "true",
    LOYALTY_ENABLED: "true",
    CASH_RIDES_ENABLED: "true",
    ADDRESS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    BOOKING_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: { fetch() { throw new Error("No assets in test."); } },
    ...overrides,
  };
}

function installFetch(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

function workerHarness(t, { role = "passenger", pricingAdmin = false, supabase = {} } = {}) {
  const calls = [];
  installFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const raw = typeof init.body === "string" ? init.body : "";
    let body = null;
    if (raw) { try { body = JSON.parse(raw); } catch { body = raw; } }
    calls.push({ url, method, body, raw, headers: new Headers(init.headers) });
    if (url.origin !== SUPABASE_URL) throw new Error(`Unexpected fetch ${method} ${url.href}`);
    if (url.pathname === "/auth/v1/user") return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role, full_name: "Test Rider", phone: null, created_at: "2026-01-01T00:00:00.000Z" }]);
    }
    if (url.pathname === "/rest/v1/rpc/get_my_pricing_admin") return jsonResponse(pricingAdmin);
    if (url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([{ booking_id: BOOKING_ID, passenger_name: "Test Rider", passenger_phone: null }]);
    }
    if (url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: [] });
    }
    if (url.pathname === "/rest/v1/rpc/record_booking_terms_consent") {
      const handler = supabase.record_booking_terms_consent;
      if (handler !== undefined) {
        return jsonResponse(typeof handler === "function" ? handler(body, calls) : handler);
      }
      return jsonResponse({ recorded: true, firstAcceptance: true });
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.slice("/rest/v1/rpc/".length);
      if (Object.hasOwn(supabase, name)) {
        const result = typeof supabase[name] === "function" ? supabase[name](body, calls) : supabase[name];
        if (result instanceof Response) return result;
        return jsonResponse(result);
      }
    }
    throw new Error(`Unexpected Supabase request ${method} ${url.pathname}`);
  });
  return calls;
}

const ledgerEntry = {
  id: ENTRY_ID, kind: "owner_grant", amountCents: 500, balanceAfterCents: 500,
  note: "Welcome bonus", bookingId: null, createdAt: "2026-12-28T12:00:00.000Z",
};
const riderCoupon = {
  id: COUPON_ID, code: "STEADY-ABC123", title: "20% off ride", percentOff: 20,
  maxDiscountCents: 500, minFareCents: 1000, expiresAt: "2027-01-05T00:00:00.000Z", status: "active",
};
const adminCoupon = {
  ...riderCoupon, riderId: USER_ID, riderName: "Test Rider", redemptionCount: 1,
  createdAt: "2026-12-28T11:00:00.000Z",
};
const loyaltyPayload = {
  bucksBalanceCents: 500, lifetimeEarnedCents: 500, lifetimeRedeemedCents: 0,
  earnRateBps: 500, ledger: [ledgerEntry], coupons: [riderCoupon],
};
const previewPayload = {
  fareCents: 2000, couponDiscountCents: 400, couponPercent: 20,
  coupon: { id: COUPON_ID, code: "STEADY-ABC123", title: "20% off ride" },
  bucksAppliedCents: 500, discountCents: 900, amountDueCents: 1100,
  bucksBalanceCents: 500, minimumDueCents: 100,
};

test("loyalty endpoints stay closed until enabled and return validated rider rewards", async (t) => {
  installFetch(t, async () => { throw new Error("Disabled rewards must not call upstream services."); });
  const disabled = await worker.fetch(apiRequest("/api/loyalty"), makeEnv({ LOYALTY_ENABLED: "false" }));
  assert.equal(disabled.status, 503);
  assert.equal((await disabled.json()).error.code, "loyalty_not_enabled");
  const configOff = await worker.fetch(apiRequest("/api/config"), makeEnv({ LOYALTY_ENABLED: undefined }));
  assert.equal((await configOff.json()).loyaltyEnabled, false);
  const configOn = await worker.fetch(apiRequest("/api/config"), makeEnv({ LOYALTY_ENABLED: "true" }));
  assert.equal((await configOn.json()).loyaltyEnabled, true);

  const calls = workerHarness(t, { supabase: { get_my_loyalty: loyaltyPayload } });
  const response = await worker.fetch(apiRequest("/api/loyalty"), makeEnv());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.loyalty, loyaltyPayload);
  assert.equal(calls.some((call) => call.url.pathname === "/rest/v1/rpc/get_my_loyalty"), true);
  const rpc = calls.find((call) => call.url.pathname === "/rest/v1/rpc/get_my_loyalty");
  assert.equal(rpc.headers.get("authorization"), `Bearer ${USER_TOKEN}`);

  const unauthorized = await worker.fetch(
    new Request(`${APP_ORIGIN}/api/loyalty`, { headers: { origin: APP_ORIGIN } }),
    makeEnv(),
  );
  assert.equal(unauthorized.status, 401);

  workerHarness(t, { supabase: { get_my_loyalty: { ...loyaltyPayload, bucksBalanceCents: -1 } } });
  const invalid = await worker.fetch(apiRequest("/api/loyalty"), makeEnv());
  assert.equal(invalid.status, 502);
  assert.equal((await invalid.json()).error.code, "loyalty_invalid_response");
});

test("loyalty preview validates input and forwards the normalized coupon code", async (t) => {
  const calls = workerHarness(t, { supabase: { preview_booking_loyalty: previewPayload } });
  const response = await worker.fetch(apiRequest("/api/loyalty/preview", {
    method: "POST", body: { fareCents: 2000, bucksCents: 500, couponCode: " steady-abc123 " },
  }), makeEnv());
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).preview, previewPayload);
  const rpc = calls.find((call) => call.url.pathname === "/rest/v1/rpc/preview_booking_loyalty");
  assert.deepEqual(rpc.body, { p_fare_cents: 2000, p_bucks_cents: 500, p_coupon_code: "STEADY-ABC123" });

  const badFare = await worker.fetch(apiRequest("/api/loyalty/preview", {
    method: "POST", body: { fareCents: 50 },
  }), makeEnv());
  assert.equal(badFare.status, 400);
  assert.equal((await badFare.json()).error.code, "invalid_loyalty_preview");
  const badCode = await worker.fetch(apiRequest("/api/loyalty/preview", {
    method: "POST", body: { fareCents: 2000, couponCode: "x" },
  }), makeEnv());
  assert.equal(badCode.status, 400);
  assert.equal((await badCode.json()).error.code, "invalid_coupon_code");
  const extraKey = await worker.fetch(apiRequest("/api/loyalty/preview", {
    method: "POST", body: { fareCents: 2000, creditCents: 100 },
  }), makeEnv());
  assert.equal(extraKey.status, 400);

  workerHarness(t, {
    supabase: {
      preview_booking_loyalty: () => jsonResponse({ code: "P0001", message: "Coupon was already used" }, 400),
    },
  });
  const used = await worker.fetch(apiRequest("/api/loyalty/preview", {
    method: "POST", body: { fareCents: 2000, couponCode: "STEADY-ABC123" },
  }), makeEnv());
  assert.equal(used.status, 409);
  assert.equal((await used.json()).error.code, "coupon_already_used");

  workerHarness(t, {
    supabase: { preview_booking_loyalty: { ...previewPayload, amountDueCents: 1000 } },
  });
  const invalid = await worker.fetch(apiRequest("/api/loyalty/preview", {
    method: "POST", body: { fareCents: 2000 },
  }), makeEnv());
  assert.equal(invalid.status, 502);
  assert.equal((await invalid.json()).error.code, "loyalty_invalid_response");
});

test("booking requests forward Steadlane Bucks and coupon codes and map reward errors", async (t) => {
  let calls = workerHarness(t, {
    supabase: {
      create_booking_with_dispatch: {
        booking: {
          id: BOOKING_ID, passenger_id: USER_ID, status: "pending", payment_method: "wallet",
          payment_status: "authorized", fare_total_cents: 2000, amount_due_cents: 1100,
          loyalty_discount_cents: 900, loyalty_coupon_discount_cents: 400,
          loyalty_bucks_applied_cents: 500, loyalty_coupon_percent: 20,
        },
      },
    },
  });
  const created = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: {
      quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet",
      loyaltyBucksCents: 500, couponCode: " steady-abc123 ",
      termsAccepted: true, termsVersion: "2026-12-28",
    },
  }), makeEnv());
  assert.equal(created.status, 201);
  const rpc = calls.find((call) => call.url.pathname === "/rest/v1/rpc/create_booking_with_dispatch");
  assert.equal(rpc.body.p_loyalty_bucks_cents, 500);
  assert.equal(rpc.body.p_coupon_code, "STEADY-ABC123");
  const consent = calls.find((call) => call.url.pathname === "/rest/v1/rpc/record_booking_terms_consent");
  assert.deepEqual(consent.body, {
    p_booking_id: BOOKING_ID, p_terms_version: "2026-12-28", p_ip: null, p_email: "rider@example.test",
  });
  const createdBody = await created.json();
  assert.equal(createdBody.booking.amount_due_cents, 1100);
  assert.equal(createdBody.booking.loyalty_discount_cents, 900);

  calls = workerHarness(t, {
    supabase: {
      create_booking_with_dispatch: { booking: { id: BOOKING_ID, status: "pending", payment_method: "wallet" } },
    },
  });
  const closed = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", loyaltyBucksCents: 100, termsAccepted: true, termsVersion: "2026-12-28" },
  }), makeEnv({ LOYALTY_ENABLED: "false" }));
  assert.equal(closed.status, 503);
  assert.equal((await closed.json()).error.code, "loyalty_not_enabled");
  assert.equal(calls.some((call) => call.url.pathname === "/rest/v1/rpc/create_booking_with_dispatch"), false);

  const badBucks = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", loyaltyBucksCents: -5, termsAccepted: true, termsVersion: "2026-12-28" },
  }), makeEnv());
  assert.equal(badBucks.status, 400);
  assert.equal((await badBucks.json()).error.code, "invalid_loyalty");
  const badCode = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", couponCode: "bad code!", termsAccepted: true, termsVersion: "2026-12-28" },
  }), makeEnv());
  assert.equal(badCode.status, 400);
  assert.equal((await badCode.json()).error.code, "invalid_coupon_code");

  for (const [message, status, code] of [
    ["Coupon not found", 409, "coupon_invalid"],
    ["Coupon has expired", 409, "coupon_expired"],
    ["Coupon was already used", 409, "coupon_already_used"],
    ["Coupon requires a higher fare", 409, "coupon_min_fare"],
    ["Steadlane Bucks balance is too low", 409, "loyalty_balance_low"],
    ["Ride fare is too low to apply rewards", 409, "loyalty_fare_too_low"],
  ]) {
    workerHarness(t, {
      supabase: {
        create_booking_with_dispatch: () => jsonResponse({ code: "P0001", message }, 400),
      },
    });
    const failure = await worker.fetch(apiRequest("/api/bookings", {
      method: "POST",
      body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", couponCode: "STEADY-ABC123", termsAccepted: true, termsVersion: "2026-12-28" },
    }), makeEnv());
    assert.equal(failure.status, status, message);
    assert.equal((await failure.json()).error.code, code, message);
  }

  const missingTerms = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet" },
  }), makeEnv());
  assert.equal(missingTerms.status, 400);
  assert.equal((await missingTerms.json()).error.code, "terms_not_accepted");
  const staleTerms = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", termsAccepted: true, termsVersion: "2025-01-01" },
  }), makeEnv());
  assert.equal(staleTerms.status, 400);
  assert.equal((await staleTerms.json()).error.code, "terms_not_accepted");

  const consentFailureCalls = workerHarness(t, {
    supabase: {
      create_booking_with_dispatch: { booking: { id: BOOKING_ID, status: "pending", payment_method: "wallet" } },
      record_booking_terms_consent: () => jsonResponse({ message: "down" }, 500),
    },
  });
  const consentFailure = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST",
    body: { quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", termsAccepted: true, termsVersion: "2026-12-28" },
  }), makeEnv());
  assert.equal(consentFailure.status, 502);
  assert.equal((await consentFailure.json()).error.code, "terms_storage_unavailable");
  assert.equal(consentFailureCalls.some((call) => call.url.pathname === "/rest/v1/rpc/record_booking_terms_consent"), true);
});

test("owner loyalty endpoints require owner access and validate rewards management", async (t) => {
  const adminResults = {
    admin_get_loyalty: {
      earnRateBps: 500,
      accounts: [{
        userId: USER_ID, displayName: "Test Rider", email: "rider@example.test",
        bucksBalanceCents: 500, lifetimeEarnedCents: 500, lifetimeRedeemedCents: 0,
        updatedAt: "2026-12-28T12:00:00.000Z",
      }],
      coupons: [adminCoupon],
      rider: {
        userId: USER_ID, displayName: "Test Rider", email: "rider@example.test",
        bucksBalanceCents: 500, lifetimeEarnedCents: 500, lifetimeRedeemedCents: 0,
        ledger: [ledgerEntry],
      },
    },
    admin_grant_loyalty_bucks: {
      userId: USER_ID, bucksBalanceCents: 1000, lifetimeEarnedCents: 1000, lifetimeRedeemedCents: 0,
      ledgerEntry: { ...ledgerEntry, amountCents: 500, balanceAfterCents: 1000 },
    },
    admin_set_loyalty_earn_rate: { earnRateBps: 800 },
    admin_create_loyalty_coupon: adminCoupon,
    admin_revoke_loyalty_coupon: { revoked: true, couponId: COUPON_ID },
  };

  const deniedCalls = workerHarness(t, { pricingAdmin: false, supabase: adminResults });
  for (const [path, method, body] of [
    ["/api/admin/loyalty", "GET", undefined],
    ["/api/admin/loyalty/bucks", "POST", { userId: USER_ID, amountCents: 500, note: "Bonus" }],
    ["/api/admin/loyalty/settings", "PATCH", { earnRateBps: 800 }],
    ["/api/admin/loyalty/coupons", "POST", { title: "20% off", percentOff: 20 }],
    [`/api/admin/loyalty/coupons/${COUPON_ID}/revoke`, "POST", {}],
  ]) {
    const response = await worker.fetch(apiRequest(path, { method, body }), makeEnv());
    assert.equal(response.status, 403, path);
    assert.equal((await response.json()).error.code, "pricing_admin_required", path);
  }
  assert.equal(deniedCalls.some((call) => call.url.pathname.startsWith("/rest/v1/rpc/admin_")), false);

  const calls = workerHarness(t, { pricingAdmin: true, supabase: adminResults });
  const list = await worker.fetch(apiRequest(`/api/admin/loyalty?userId=${USER_ID}`), makeEnv());
  assert.equal(list.status, 200);
  const listBody = await list.json();
  assert.equal(listBody.rider.bucksBalanceCents, 500);
  assert.equal(listBody.coupons[0].redemptionCount, 1);
  assert.equal(calls.find((call) => call.url.pathname === "/rest/v1/rpc/admin_get_loyalty").body.p_user_id, USER_ID);

  const grant = await worker.fetch(apiRequest("/api/admin/loyalty/bucks", {
    method: "POST", body: { userId: USER_ID, amountCents: 500, note: "  Welcome bonus  " },
  }), makeEnv());
  assert.equal(grant.status, 201);
  assert.equal((await grant.json()).account.ledgerEntry.amountCents, 500);
  const grantRpc = calls.find((call) => call.url.pathname === "/rest/v1/rpc/admin_grant_loyalty_bucks");
  assert.deepEqual(grantRpc.body, {
    p_user_id: USER_ID, p_amount_cents: 500, p_note: "Welcome bonus", p_created_by: USER_ID,
  });

  const settings = await worker.fetch(apiRequest("/api/admin/loyalty/settings", {
    method: "PATCH", body: { earnRateBps: 800 },
  }), makeEnv());
  assert.equal(settings.status, 200);
  assert.equal((await settings.json()).earnRateBps, 800);
  assert.deepEqual(
    calls.find((call) => call.url.pathname === "/rest/v1/rpc/admin_set_loyalty_earn_rate").body,
    { p_earn_rate_bps: 800, p_updated_by: USER_ID },
  );

  const coupon = await worker.fetch(apiRequest("/api/admin/loyalty/coupons", {
    method: "POST",
    body: {
      riderId: USER_ID, title: "20% off ride", percentOff: 20, maxDiscountCents: 500,
      minFareCents: 1000, expiresAt: "2027-01-05T00:00:00.000Z", code: "steady-abc123",
    },
  }), makeEnv());
  assert.equal(coupon.status, 201);
  assert.equal((await coupon.json()).coupon.code, "STEADY-ABC123");
  const couponRpc = calls.find((call) => call.url.pathname === "/rest/v1/rpc/admin_create_loyalty_coupon");
  assert.equal(couponRpc.body.p_code, "STEADY-ABC123");
  assert.equal(couponRpc.body.p_rider_id, USER_ID);
  assert.equal(couponRpc.body.p_created_by, USER_ID);

  const revoked = await worker.fetch(apiRequest(`/api/admin/loyalty/coupons/${COUPON_ID}/revoke`, {
    method: "POST", body: {},
  }), makeEnv());
  assert.equal(revoked.status, 200);
  assert.deepEqual((await revoked.json()).coupon, { id: COUPON_ID, status: "revoked" });
  assert.deepEqual(
    calls.find((call) => call.url.pathname === "/rest/v1/rpc/admin_revoke_loyalty_coupon").body,
    { p_coupon_id: COUPON_ID, p_revoked_by: USER_ID },
  );

  for (const [path, method, body, code] of [
    ["/api/admin/loyalty?userId=bad", "GET", undefined, "invalid_account_id"],
    ["/api/admin/loyalty/bucks", "POST", { userId: USER_ID, amountCents: 0, note: "Bonus" }, "invalid_loyalty_grant"],
    ["/api/admin/loyalty/bucks", "POST", { userId: USER_ID, amountCents: 500, note: "x" }, "invalid_loyalty_grant"],
    ["/api/admin/loyalty/settings", "PATCH", { earnRateBps: 3000 }, "invalid_loyalty_settings"],
    ["/api/admin/loyalty/coupons", "POST", { title: "Bad", percentOff: 0 }, "invalid_coupon"],
    ["/api/admin/loyalty/coupons", "POST", { title: "Past", percentOff: 10, expiresAt: "2020-01-01T00:00:00.000Z" }, "invalid_coupon_expiry"],
    ["/api/admin/loyalty/coupons", "POST", { title: "Bad code", percentOff: 10, code: "x" }, "invalid_coupon_code"],
  ]) {
    const response = await worker.fetch(apiRequest(path, { method, body }), makeEnv());
    assert.equal(response.status, 400, `${path} ${JSON.stringify(body)}`);
    assert.equal((await response.json()).error.code, code, `${path} ${JSON.stringify(body)}`);
  }

  workerHarness(t, {
    pricingAdmin: true,
    supabase: {
      ...adminResults,
      admin_revoke_loyalty_coupon: { revoked: false, couponId: COUPON_ID },
      admin_create_loyalty_coupon: () => jsonResponse({ code: "P0001", message: "Coupon code is already in use" }, 400),
    },
  });
  const notActive = await worker.fetch(apiRequest(`/api/admin/loyalty/coupons/${COUPON_ID}/revoke`, {
    method: "POST", body: {},
  }), makeEnv());
  assert.equal(notActive.status, 409);
  assert.equal((await notActive.json()).error.code, "coupon_not_active");
  const duplicate = await worker.fetch(apiRequest("/api/admin/loyalty/coupons", {
    method: "POST", body: { title: "20% off", percentOff: 20, code: "STEADY-ABC123" },
  }), makeEnv());
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error.code, "coupon_code_taken");
});

function installBrowser(t) {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { origin: APP_ORIGIN } };
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
}

test("booking client normalizes rewards and calls the loyalty endpoints", async (t) => {
  installBrowser(t);
  const requests = [];
  installFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({ url, method, body });
    switch (url.pathname) {
      case "/api/bookings":
        return jsonResponse({
          booking: {
            id: BOOKING_ID, status: "pending", payment_method: "wallet", fare_total_cents: 2000,
            amount_due_cents: 1100, loyalty_discount_cents: 900, loyalty_coupon_discount_cents: 400,
            loyalty_bucks_applied_cents: 500, loyalty_coupon_percent: 20,
          },
        }, 201);
      case "/api/loyalty":
        return jsonResponse({ loyalty: loyaltyPayload });
      case "/api/loyalty/preview":
        return jsonResponse({ preview: previewPayload });
      case "/api/admin/loyalty":
        return jsonResponse({
          earnRateBps: 500,
          accounts: [{
            userId: USER_ID, displayName: "Test Rider", email: "rider@example.test",
            bucksBalanceCents: 500, lifetimeEarnedCents: 500, lifetimeRedeemedCents: 0,
            updatedAt: "2026-12-28T12:00:00.000Z",
          }],
          coupons: [adminCoupon],
          rider: {
            userId: USER_ID, displayName: "Test Rider", email: "rider@example.test",
            bucksBalanceCents: 500, lifetimeEarnedCents: 500, lifetimeRedeemedCents: 0, ledger: [ledgerEntry],
          },
        });
      case "/api/admin/loyalty/bucks":
        return jsonResponse({
          account: {
            userId: USER_ID, bucksBalanceCents: 1000, lifetimeEarnedCents: 1000, lifetimeRedeemedCents: 0,
            ledgerEntry: { ...ledgerEntry, id: OTHER_ID, amountCents: 500, balanceAfterCents: 1000 },
          },
        }, 201);
      case "/api/admin/loyalty/settings":
        return jsonResponse({ earnRateBps: 800 });
      case "/api/admin/loyalty/coupons":
        return jsonResponse({ coupon: adminCoupon }, 201);
      case `/api/admin/loyalty/coupons/${COUPON_ID}/revoke`:
        return jsonResponse({ coupon: { id: COUPON_ID, status: "revoked" } });
      default:
        throw new Error(`Unexpected request ${method} ${url.pathname}`);
    }
  });
  const api = createBookingApi({ getAccessToken: async () => USER_TOKEN });

  const booking = await api.createBooking({
    quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet",
    loyaltyBucksCents: 500, couponCode: " steady-abc123 ",
    termsAccepted: true, termsVersion: "2026-12-28",
  });
  assert.equal(booking.booking.amountDueCents, 1100);
  assert.equal(booking.booking.amountDue, 11);
  assert.equal(booking.booking.loyaltyDiscountCents, 900);
  assert.equal(booking.booking.loyaltyCouponDiscountCents, 400);
  assert.equal(booking.booking.loyaltyBucksAppliedCents, 500);
  assert.equal(booking.booking.loyaltyCouponPercent, 20);
  assert.deepEqual(requests.at(-1).body, {
    quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet",
    loyaltyBucksCents: 500, couponCode: "STEADY-ABC123",
    termsAccepted: true, termsVersion: "2026-12-28",
  });

  const plain = await api.createBooking({ quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", termsAccepted: true, termsVersion: "2026-12-28" });
  assert.equal(plain.booking.amountDueCents, 1100);
  assert.deepEqual(requests.at(-1).body, {
    quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", termsAccepted: true, termsVersion: "2026-12-28",
  });
  await assert.rejects(
    api.createBooking({ quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", loyaltyBucksCents: -1, termsAccepted: true, termsVersion: "2026-12-28" }),
    TypeError,
  );
  await assert.rejects(
    api.createBooking({ quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet", couponCode: "x", termsAccepted: true, termsVersion: "2026-12-28" }),
    TypeError,
  );
  await assert.rejects(
    api.createBooking({ quoteId: QUOTE_ID, idempotencyKey: ENTRY_ID, paymentMethod: "wallet" }),
    /Agree to the Service terms/,
  );

  const loyalty = await api.getLoyalty();
  assert.deepEqual(loyalty.loyalty, loyaltyPayload);
  const preview = await api.previewLoyalty({ fareCents: 2000, bucksCents: 500, couponCode: " steady-abc123 " });
  assert.deepEqual(preview.preview, previewPayload);
  assert.deepEqual(requests.at(-1).body, { fareCents: 2000, bucksCents: 500, couponCode: "STEADY-ABC123" });
  await assert.rejects(api.previewLoyalty({ fareCents: 2000, couponCode: "x" }), TypeError);

  const admin = await api.adminGetLoyalty({ userId: USER_ID });
  assert.equal(requests.at(-1).url.searchParams.get("userId"), USER_ID);
  assert.equal(admin.loyalty.rider.bucksBalanceCents, 500);
  assert.equal(admin.loyalty.coupons[0].redemptionCount, 1);
  const all = await api.adminGetLoyalty();
  assert.equal(requests.at(-1).url.search, "");
  assert.equal(all.loyalty.accounts.length, 1);

  const grant = await api.adminGrantLoyaltyBucks({ userId: USER_ID, amountCents: 500, note: " Welcome bonus " });
  assert.equal(grant.account.bucksBalanceCents, 1000);
  assert.equal(grant.account.ledgerEntry.id, OTHER_ID);
  assert.deepEqual(requests.at(-1).body, { userId: USER_ID, amountCents: 500, note: "Welcome bonus" });
  await assert.rejects(api.adminGrantLoyaltyBucks({ userId: USER_ID, amountCents: 0, note: "x" }), TypeError);

  assert.deepEqual(await api.adminUpdateLoyaltySettings({ earnRateBps: 800 }), { earnRateBps: 800 });
  assert.equal(requests.at(-1).method, "PATCH");
  assert.deepEqual(requests.at(-1).body, { earnRateBps: 800 });

  const coupon = await api.adminCreateLoyaltyCoupon({
    riderId: USER_ID, title: " 20% off ride ", percentOff: 20, maxDiscountCents: 500,
    minFareCents: 1000, expiresAt: "2027-01-05T00:00:00.000Z", code: "steady-abc123",
  });
  assert.equal(coupon.coupon.code, "STEADY-ABC123");
  assert.equal(coupon.coupon.riderName, "Test Rider");
  assert.equal(requests.at(-1).body.title, "20% off ride");
  assert.equal(requests.at(-1).body.code, "STEADY-ABC123");
  await assert.rejects(api.adminCreateLoyaltyCoupon({ title: "Bad", percentOff: 0 }), TypeError);

  assert.deepEqual(await api.adminRevokeLoyaltyCoupon({ couponId: COUPON_ID }), {
    coupon: { id: COUPON_ID, status: "revoked" },
  });
  await assert.rejects(api.adminRevokeLoyaltyCoupon({ couponId: "bad" }), TypeError);
});

test("booking client rejects invalid loyalty responses", async (t) => {
  installBrowser(t);
  let handler = async () => jsonResponse({ loyalty: { ...loyaltyPayload, ledger: [{ ...ledgerEntry, kind: "mystery" }] } });
  installFetch(t, (input, init) => handler(input, init));
  const api = createBookingApi({ getAccessToken: async () => USER_TOKEN });
  await assert.rejects(api.getLoyalty(), /invalid response/);

  handler = async () => jsonResponse({ preview: { ...previewPayload, discountCents: 1 } });
  await assert.rejects(api.previewLoyalty({ fareCents: 2000 }), /invalid response/);

  handler = async () => jsonResponse({ earnRateBps: 500, accounts: [], coupons: [], rider: { userId: USER_ID } });
  await assert.rejects(api.adminGetLoyalty(), /invalid response/);
});
