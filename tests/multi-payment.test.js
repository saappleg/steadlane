import assert from "node:assert/strict";
import test from "node:test";
import {
  authorizePayPalOrder,
  capturePayPalAuthorization,
  capturePayPalOrder,
  cashAppDetails,
  createPayPalOrder,
  getPayPalOrder,
  paypalConfigured,
  venmoConfigured,
  verifyPayPalWebhook,
  voidPayPalAuthorization,
} from "../src/payments.js";
import worker from "../src/worker.js";

const SUPABASE_URL = "https://steadlane-test.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_public_key";
const SUPABASE_SECRET_KEY = "sb_secret_test_server_key";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_TOKEN = `${"a".repeat(30)}.${"b".repeat(30)}.${"c".repeat(30)}`;
const APP_ORIGIN = "https://steadlane.example";
const TOPUP_ID = "22222222-2222-4222-8222-222222222222";
const BOOKING_ID = "33333333-3333-4333-8333-333333333333";
const PAYMENT_ID = "44444444-4444-4444-8444-444444444444";
const METHOD_ID = "55555555-5555-4555-8555-555555555555";
const VERIFICATION_ID = "66666666-6666-4666-8666-666666666666";

const STRIPE_SECRET_KEY = "sk_test_steadlane_test_worker_key_001";
const STRIPE_PUBLISHABLE_KEY = "pk_test_steadlane_test_worker_publishable_key_001";
const STRIPE_WEBHOOK_SECRET = "whsec_steadlane_test_worker_secret_001";

const PAYPAL_ENV = {
  PAYPAL_CLIENT_ID: "ClientIdSteadlane123",
  PAYPAL_CLIENT_SECRET: "SecretSteadlane123456",
  PAYPAL_WEBHOOK_ID: "WH-1234567890ABCDEF",
  PAYPAL_API_BASE: "https://api-m.sandbox.paypal.com",
  PAYPAL_VENMO_ENABLED: "true",
};

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function installFetch(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

async function bodyText(init) {
  if (typeof init.body === "string") return init.body;
  if (init.body === undefined) return "";
  return JSON.stringify(init.body);
}

test("PayPal, Venmo, and Cash App helpers keep funds in the platform owner account", async (t) => {
  assert.equal(paypalConfigured(PAYPAL_ENV), true);
  assert.equal(venmoConfigured(PAYPAL_ENV), true);
  assert.equal(venmoConfigured({ ...PAYPAL_ENV, PAYPAL_VENMO_ENABLED: "false" }), false);
  assert.equal(paypalConfigured({ ...PAYPAL_ENV, PAYPAL_API_BASE: "https://evil.example" }), false);
  assert.deepEqual(cashAppDetails({ CASH_APP_CASHTAG: "steadlane" }), { cashtag: "$steadlane", paymentLink: null });
  assert.deepEqual(cashAppDetails({ CASH_APP_PAYMENT_LINK: "https://cash.app/$steadlane" }), {
    cashtag: null, paymentLink: "https://cash.app/$steadlane",
  });
  assert.equal(cashAppDetails({ CASH_APP_PAYMENT_LINK: "http://cash.app/insecure" }), null);

  const calls = [];
  let orderStatus = "CREATED";
  installFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    calls.push({ url, method, headers: new Headers(init.headers), body: await bodyText(init) });
    if (url.pathname === "/v1/oauth2/token") {
      assert.equal(new Headers(init.headers).get("authorization"), `Basic ${btoa(`${PAYPAL_ENV.PAYPAL_CLIENT_ID}:${PAYPAL_ENV.PAYPAL_CLIENT_SECRET}`)}`);
      return jsonResponse({ access_token: "PayPalAccessToken1234567890", token_type: "Bearer", expires_in: 32400 });
    }
    if (method === "POST" && url.pathname === "/v2/checkout/orders") {
      return jsonResponse({
        id: "ORDER12345", status: "CREATED",
        links: [{ rel: "approve", href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER12345" }],
      });
    }
    if (method === "GET" && url.pathname === "/v2/checkout/orders/ORDER12345") {
      return jsonResponse({ id: "ORDER12345", status: orderStatus });
    }
    if (method === "POST" && url.pathname === "/v2/checkout/orders/ORDER12345/authorize") {
      return jsonResponse({
        id: "ORDER12345", status: "COMPLETED",
        purchase_units: [{ payments: { authorizations: [{ id: "AUTH12345", status: "CREATED" }] } }],
      });
    }
    if (method === "POST" && url.pathname === "/v2/checkout/orders/ORDER12345/capture") {
      return jsonResponse({
        id: "ORDER12345", status: "COMPLETED",
        purchase_units: [{ payments: { captures: [{ id: "CAPTURE12345", status: "COMPLETED" }] } }],
      });
    }
    if (method === "POST" && url.pathname === "/v2/payments/authorizations/AUTH12345/capture") {
      return jsonResponse({ id: "CAPTURE12345", status: "COMPLETED", amount: { currency_code: "USD", value: "12.00" } });
    }
    if (method === "POST" && url.pathname === "/v2/payments/authorizations/AUTH12345/void") {
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && url.pathname === "/v1/notifications/verify-webhook-signature") {
      const body = JSON.parse(await bodyText(init));
      assert.equal(body.webhook_id, PAYPAL_ENV.PAYPAL_WEBHOOK_ID);
      assert.equal(body.webhook_event.id, "WH-EVENT-12345");
      return jsonResponse({ verification_status: "SUCCESS" });
    }
    throw new Error(`Unexpected PayPal request ${method} ${url.pathname}`);
  });

  const rideOrder = await createPayPalOrder(PAYPAL_ENV, {
    provider: "venmo", purpose: "ride", referenceId: PAYMENT_ID, amountCents: 2000,
    returnUrl: `${APP_ORIGIN}/?ride=${BOOKING_ID}`, cancelUrl: `${APP_ORIGIN}/?ride=${BOOKING_ID}&direct=cancel`,
    description: "Steadlane scheduled ride",
  });
  assert.equal(rideOrder.orderId, "ORDER12345");
  assert.equal(rideOrder.approvalUrl, "https://www.sandbox.paypal.com/checkoutnow?token=ORDER12345");
  const rideRequest = calls.find((call) => call.method === "POST" && call.url.pathname === "/v2/checkout/orders");
  const rideBody = JSON.parse(rideRequest.body);
  assert.equal(rideBody.intent, "AUTHORIZE");
  assert.equal(rideBody.purchase_units[0].amount.value, "20.00");
  assert.equal(rideBody.payment_source.venmo.experience_context.return_url, `${APP_ORIGIN}/?ride=${BOOKING_ID}`);
  assert.equal(rideRequest.headers.get("paypal-request-id"), `steadlane-ride-${PAYMENT_ID}`);

  await createPayPalOrder(PAYPAL_ENV, {
    provider: "paypal", purpose: "wallet_topup", referenceId: TOPUP_ID, amountCents: 2500,
    returnUrl: `${APP_ORIGIN}/?wallet=return`, cancelUrl: `${APP_ORIGIN}/?wallet=cancel`,
    description: "Steadlane Wallet top-up",
  });
  const topupBody = JSON.parse(calls.filter((call) => call.method === "POST" && call.url.pathname === "/v2/checkout/orders").at(-1).body);
  assert.equal(topupBody.intent, "CAPTURE");
  assert.equal(topupBody.payment_source.paypal.experience_context.user_action, "PAY_NOW");

  assert.equal((await getPayPalOrder(PAYPAL_ENV, "ORDER12345")).status, "CREATED");
  orderStatus = "APPROVED";
  const authorized = await authorizePayPalOrder(PAYPAL_ENV, "ORDER12345");
  assert.equal(authorized.authorizationId, "AUTH12345");
  const capturedOrder = await capturePayPalOrder(PAYPAL_ENV, "ORDER12345");
  assert.equal(capturedOrder.captureId, "CAPTURE12345");
  const captured = await capturePayPalAuthorization(PAYPAL_ENV, {
    authorizationId: "AUTH12345", amountCents: 1200, finalCapture: true,
  });
  assert.equal(captured.captureId, "CAPTURE12345");
  assert.equal((await voidPayPalAuthorization(PAYPAL_ENV, "AUTH12345")).voided, true);

  const rawEvent = JSON.stringify({
    id: "WH-EVENT-12345", event_type: "CHECKOUT.ORDER.APPROVED",
    resource: { id: "ORDER12345", status: "APPROVED" },
  });
  const headers = new Headers({
    "paypal-transmission-id": "transmission-1",
    "paypal-transmission-time": "2026-12-28T12:00:00Z",
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-transmission-sig": "signature-value",
    "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-123",
  });
  assert.equal((await verifyPayPalWebhook(PAYPAL_ENV, headers, rawEvent)).id, "WH-EVENT-12345");
  await assert.rejects(
    verifyPayPalWebhook(PAYPAL_ENV, new Headers({ ...Object.fromEntries(headers), "paypal-cert-url": "https://evil.example/cert" }), rawEvent),
    /headers are invalid/,
  );
});

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_WEBHOOK_SECRET,
    STRIPE_REFUNDS_ENABLED: "true",
    BOOKING_ENABLED: "true",
    WALLET_ENABLED: "true",
    CASH_RIDES_ENABLED: "true",
    DIRECT_PAYMENTS_ENABLED: "true",
    ...PAYPAL_ENV,
    CASH_APP_CASHTAG: "steadlane",
    CASH_APP_PAYMENT_LINK: "https://cash.app/$steadlane",
    ADDRESS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    BOOKING_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides,
  };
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

function workerHarness(t, { role = "passenger", pricingAdmin = false, supabase = {}, stripe = null, paypal = null } = {}) {
  const calls = [];
  installFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const raw = await bodyText(init);
    let body = null;
    if (raw) { try { body = JSON.parse(raw); } catch { body = raw; } }
    calls.push({ url, method, body, raw, headers: new Headers(init.headers) });
    if (url.origin === SUPABASE_URL) {
      if (url.pathname === "/auth/v1/user") return jsonResponse({ id: USER_ID, email: "rider@example.test" });
      if (url.pathname === "/rest/v1/profiles") {
        return jsonResponse([{ id: USER_ID, role, full_name: "Test Rider", phone: null, created_at: "2026-01-01T00:00:00.000Z" }]);
      }
      if (url.pathname === "/rest/v1/rpc/get_my_pricing_admin") return jsonResponse(pricingAdmin);
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const name = url.pathname.slice("/rest/v1/rpc/".length);
        if (Object.hasOwn(supabase, name)) {
          const result = typeof supabase[name] === "function" ? supabase[name](body, calls) : supabase[name];
          if (result instanceof Response) return result;
          return jsonResponse(result);
        }
      }
      throw new Error(`Unexpected Supabase request ${method} ${url.pathname}`);
    }
    if (url.origin === "https://api.stripe.com" && stripe) {
      const result = stripe(url.pathname, method, body, calls);
      return result instanceof Response ? result : jsonResponse(result);
    }
    if (url.origin === "https://api-m.sandbox.paypal.com" && paypal) {
      if (url.pathname === "/v1/oauth2/token") {
        return jsonResponse({ access_token: "PayPalAccessToken1234567890", token_type: "Bearer", expires_in: 32400 });
      }
      const result = paypal(url.pathname, method, body, calls);
      if (result === null) return new Response(null, { status: 204 });
      return result instanceof Response ? result : jsonResponse(result);
    }
    throw new Error(`Unexpected fetch ${method} ${url.href}`);
  });
  return calls;
}

function rpcCall(calls, name) {
  const found = calls.filter((call) => call.url.origin === SUPABASE_URL && call.url.pathname === `/rest/v1/rpc/${name}`);
  return found.at(-1);
}

test("GET /api/config exposes multi-method flags only when fully configured", async (t) => {
  installFetch(t, async () => { throw new Error("Config must not call upstream services."); });
  const disabled = await worker.fetch(apiRequest("/api/config"), {
    SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY, SUPABASE_SECRET_KEY,
    ASSETS: { fetch() { throw new Error("No assets in test."); } },
  });
  const disabledBody = await disabled.json();
  assert.equal(disabledBody.walletEnabled, false);
  assert.equal(disabledBody.cashRidesEnabled, false);
  assert.equal(disabledBody.directPaymentsEnabled, false);
  assert.equal(disabledBody.paypalEnabled, false);
  assert.equal(disabledBody.cashAppEnabled, false);
  assert.equal(disabledBody.cashAppCashtag, null);

  const enabled = await worker.fetch(apiRequest("/api/config"), makeEnv());
  const enabledBody = await enabled.json();
  assert.equal(enabledBody.walletEnabled, true);
  assert.equal(enabledBody.cashRidesEnabled, true);
  assert.equal(enabledBody.directPaymentsEnabled, true);
  assert.equal(enabledBody.paypalEnabled, true);
  assert.equal(enabledBody.venmoEnabled, true);
  assert.equal(enabledBody.cashAppEnabled, true);
  assert.equal(enabledBody.cashAppCashtag, "$steadlane");
  assert.equal(enabledBody.cashAppPaymentLink, "https://cash.app/$steadlane");
  assert.equal(JSON.stringify(enabledBody).includes(PAYPAL_ENV.PAYPAL_CLIENT_SECRET), false);
  assert.equal(JSON.stringify(enabledBody).includes(SUPABASE_SECRET_KEY), false);

  const walletWithoutStripe = await worker.fetch(apiRequest("/api/config"), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "false", WALLET_ENABLED: "true", CASH_RIDES_ENABLED: "true",
  }));
  const walletBody = await walletWithoutStripe.json();
  assert.equal(walletBody.walletEnabled, false);
  assert.equal(walletBody.cashRidesEnabled, false);
  assert.equal(walletBody.directPaymentsEnabled, true);
});

test("wallet top-ups create Stripe intents and confirm completed card payments", async (t) => {
  const calls = workerHarness(t, {
    supabase: {
      prepare_wallet_topup: { topupId: TOPUP_ID, amountCents: 5000, provider: "stripe", status: "pending", receiptCode: "SLW-ABCDEFGHIJ" },
      record_wallet_topup_provider: { recorded: true, topupId: TOPUP_ID, providerOrderId: "pi_wallettopup1" },
      get_wallet_topup_context: {
        found: true, topupId: TOPUP_ID, userId: USER_ID, amountCents: 5000, provider: "stripe",
        status: "pending", providerOrderId: "pi_wallettopup1", receiptCode: "SLW-ABCDEFGHIJ",
      },
      complete_wallet_topup: { recorded: true, duplicate: false, topupId: TOPUP_ID, balanceCents: 5000, availableCents: 5000 },
      get_my_wallet: {
        wallet: { balanceCents: 5000, heldCents: 0, availableCents: 5000, currency: "USD" },
        transactions: [{
          id: "77777777-7777-4777-8777-777777777777", kind: "topup", amountCents: 5000,
          balanceAfterCents: 5000, bookingId: null, provider: "stripe", note: "Wallet top-up", createdAt: "2026-12-28T12:00:00.000Z",
        }],
        topups: [{
          id: TOPUP_ID, amountCents: 5000, provider: "stripe", status: "paid",
          receiptCode: "SLW-ABCDEFGHIJ", paymentLink: null, createdAt: "2026-12-28T12:00:00.000Z",
        }],
      },
      list_rider_payment_methods: [{
        id: METHOD_ID, provider: "stripe", brand: "visa", last4: "4242",
        expMonth: 12, expYear: 2030, funding: "credit", isDefault: true, verifiedAt: "2026-12-28T12:00:00.000Z",
      }],
    },
    stripe: (path, method, rawBody) => {
      const body = rawBody instanceof URLSearchParams ? rawBody : new URLSearchParams(rawBody || "");
      if (method === "POST" && path === "/v1/payment_intents") {
        assert.equal(body.get("amount"), "5000");
        assert.equal(body.get("capture_method"), "automatic");
        assert.equal(body.get("metadata[steadlane_wallet_topup_id]"), TOPUP_ID);
        return {
          id: "pi_wallettopup1", client_secret: "pi_wallettopup1_secret_abc123", amount: 5000,
          currency: "usd", capture_method: "automatic", status: "requires_payment_method",
          livemode: false, metadata: { steadlane_wallet_topup_id: TOPUP_ID, steadlane_user_id: USER_ID },
        };
      }
      if (method === "GET" && path === "/v1/payment_intents/pi_wallettopup1") {
        return {
          id: "pi_wallettopup1", amount: 5000, amount_received: 5000, currency: "usd",
          capture_method: "automatic", status: "succeeded", livemode: false,
        };
      }
      throw new Error(`Unexpected Stripe request ${method} ${path}`);
    },
  });

  const created = await worker.fetch(apiRequest("/api/wallet/topups", {
    method: "POST", body: { amountCents: 5000, provider: "stripe" },
  }), makeEnv());
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.topup.topupId, TOPUP_ID);
  assert.equal(createdBody.payment.paymentIntentId, "pi_wallettopup1");
  assert.equal(createdBody.payment.clientSecret, "pi_wallettopup1_secret_abc123");
  assert.equal(rpcCall(calls, "prepare_wallet_topup").body.p_provider, "stripe");
  assert.equal(rpcCall(calls, "record_wallet_topup_provider").body.p_provider_order_id, "pi_wallettopup1");

  const confirmed = await worker.fetch(apiRequest(`/api/wallet/topups/${TOPUP_ID}/confirm`, {
    method: "POST", body: {},
  }), makeEnv());
  assert.equal(confirmed.status, 200);
  const confirmedBody = await confirmed.json();
  assert.equal(confirmedBody.topup.status, "paid");
  assert.equal(confirmedBody.balanceCents, 5000);
  assert.equal(rpcCall(calls, "complete_wallet_topup").body.p_provider, "stripe");
  assert.equal(rpcCall(calls, "complete_wallet_topup").body.p_amount_cents, 5000);

  const wallet = await worker.fetch(apiRequest("/api/wallet"), makeEnv());
  assert.equal(wallet.status, 200);
  const walletBody = await wallet.json();
  assert.equal(walletBody.wallet.availableCents, 5000);
  assert.equal(walletBody.transactions.length, 1);
  assert.equal(walletBody.topups[0].status, "paid");

  const methods = await worker.fetch(apiRequest("/api/payment-methods"), makeEnv());
  assert.equal(methods.status, 200);
  assert.equal((await methods.json()).methods[0].last4, "4242");
});

test("PayPal and Cash App ride payments authorize through direct merchant routes", async (t) => {
  const calls = workerHarness(t, {
    supabase: {
      prepare_direct_payment: (body) => body.p_provider === "paypal"
        ? { paymentId: PAYMENT_ID, receiptCode: "SL-ABCDEFGHIJ", amountCents: 2000, provider: "paypal", status: "pending", providerOrderId: null, paymentLink: null }
        : { paymentId: PAYMENT_ID, receiptCode: "SL-ABCDEFGHIJ", amountCents: 2000, provider: "cash_app", status: "pending", providerOrderId: null, paymentLink: "https://cash.app/$steadlane" },
      record_direct_payment_order: { recorded: true },
      get_direct_payment_for_booking: (() => {
        let reads = 0;
        return () => {
          reads += 1;
          return reads === 1
            ? { found: true, paymentId: PAYMENT_ID, provider: "paypal", status: "pending", amountCents: 2000, receiptCode: "SL-ABCDEFGHIJ", providerReference: null, paymentLink: null }
            : { found: true, paymentId: PAYMENT_ID, provider: "cash_app", status: "pending", amountCents: 2000, receiptCode: "SL-ABCDEFGHIJ", providerReference: null, paymentLink: "https://cash.app/$steadlane" };
        };
      })(),
      get_direct_payment_context: {
        found: true, paymentId: PAYMENT_ID, purpose: "ride", provider: "paypal", status: "pending",
        amountCents: 2000, userId: USER_ID, bookingId: BOOKING_ID, topupId: null, providerOrderId: "ORDER-RIDE12345",
        providerAuthorizationId: null, providerReference: null, receiptCode: "SL-ABCDEFGHIJ",
      },
      confirm_direct_payment: { recorded: true, duplicate: false, paymentId: PAYMENT_ID, bookingId: BOOKING_ID, userId: USER_ID, provider: "paypal", receiptCode: "SL-ABCDEFGHIJ" },
      submit_direct_payment_reference: { paymentId: PAYMENT_ID, status: "pending_verification", reference: "CA-REF-1234", receiptCode: "SL-ABCDEFGHIJ" },
    },
    paypal: (path, method, body) => {
      if (method === "POST" && path === "/v2/checkout/orders") {
        assert.equal(body.intent, "AUTHORIZE");
        assert.equal(body.payment_source.paypal.experience_context.return_url, `${APP_ORIGIN}/?ride=${BOOKING_ID}&direct=return`);
        return {
          id: "ORDER-RIDE12345", status: "CREATED",
          links: [{ rel: "approve", href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-RIDE12345" }],
        };
      }
      if (method === "GET" && path === "/v2/checkout/orders/ORDER-RIDE12345") {
        return { id: "ORDER-RIDE12345", status: "APPROVED" };
      }
      if (method === "POST" && path === "/v2/checkout/orders/ORDER-RIDE12345/authorize") {
        return {
          id: "ORDER-RIDE12345", status: "COMPLETED",
          purchase_units: [{ payments: { authorizations: [{ id: "AUTH-RIDE12345", status: "CREATED" }] } }],
        };
      }
      throw new Error(`Unexpected PayPal request ${method} ${path}`);
    },
  });

  const started = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/direct-payment`, {
    method: "POST", body: { provider: "paypal" },
  }), makeEnv());
  assert.equal(started.status, 201);
  const startedBody = await started.json();
  assert.equal(startedBody.payment.approvalUrl, "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-RIDE12345");
  assert.equal(rpcCall(calls, "record_direct_payment_order").body.p_provider_order_id, "ORDER-RIDE12345");

  const confirmed = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/direct-payment/confirm`, {
    method: "POST", body: {},
  }), makeEnv());
  assert.equal(confirmed.status, 200);
  const confirmedBody = await confirmed.json();
  assert.equal(confirmedBody.payment.status, "authorized");
  assert.equal(confirmedBody.payment.providerReference, "AUTH-RIDE12345");
  assert.equal(rpcCall(calls, "confirm_direct_payment").body.p_provider_authorization_id, "AUTH-RIDE12345");

  const cashAppStart = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/direct-payment`, {
    method: "POST", body: { provider: "cash_app" },
  }), makeEnv());
  assert.equal(cashAppStart.status, 201);
  const cashAppBody = await cashAppStart.json();
  assert.equal(cashAppBody.payment.paymentLink, "https://cash.app/$steadlane");
  assert.equal(cashAppBody.payment.cashtag, "$steadlane");

  const submitted = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/direct-payment/confirm`, {
    method: "POST", body: { reference: "CA-REF-1234" },
  }), makeEnv());
  assert.equal(submitted.status, 200);
  const submittedBody = await submitted.json();
  assert.equal(submittedBody.payment.status, "pending_verification");
  assert.equal(rpcCall(calls, "submit_direct_payment_reference").body.p_reference, "CA-REF-1234");

  const badReference = await worker.fetch(apiRequest(`/api/bookings/${BOOKING_ID}/direct-payment/confirm`, {
    method: "POST", body: { reference: "x" },
  }), makeEnv());
  assert.equal(badReference.status, 400);
  assert.equal((await badReference.json()).error.code, "invalid_cash_app_reference");
});

test("cash backup card setup, Cash App owner verification, and driver ledger routes", async (t) => {
  const calls = workerHarness(t, {
    role: "passenger",
    pricingAdmin: true,
    supabase: {
      get_rider_stripe_customer: { customerId: "cus_existing123" },
      list_rider_payment_methods: [{
        id: METHOD_ID, provider: "stripe", brand: "visa", last4: "4242",
        expMonth: 12, expYear: 2030, funding: "credit", isDefault: true, verifiedAt: null,
      }],
      save_rider_payment_method: {
        id: METHOD_ID, provider: "stripe", brand: "visa", last4: "4242",
        expMonth: 12, expYear: 2030, funding: "credit", isDefault: true, verifiedAt: "2026-12-28T12:00:00.000Z",
      },
      remove_rider_payment_method: { removed: true, id: METHOD_ID },
      list_pending_direct_verifications: [{
        kind: "ride", id: VERIFICATION_ID, userId: USER_ID, amountCents: 2000,
        reference: "CA-REF-1234", receiptCode: "SL-ABCDEFGHIJ", bookingId: BOOKING_ID,
        topupId: null, createdAt: "2026-12-28T12:00:00.000Z",
      }],
      resolve_cash_app_verification: {
        resolved: true, kind: "ride", id: VERIFICATION_ID, approved: true,
        bookingId: BOOKING_ID, userId: USER_ID, amountCents: 2000, receiptCode: "SL-ABCDEFGHIJ",
      },
    },
    stripe: (path, method, rawBody) => {
      const body = rawBody instanceof URLSearchParams ? rawBody : new URLSearchParams(rawBody || "");
      if (method === "POST" && path === "/v1/setup_intents") {
        assert.equal(body.get("customer"), "cus_existing123");
        assert.equal(body.get("usage"), "off_session");
        return {
          id: "seti_backup1", client_secret: "seti_backup1_secret_abc123", customer: "cus_existing123",
          livemode: false, status: "requires_payment_method",
        };
      }
      if (method === "GET" && path === "/v1/setup_intents/seti_backup1") {
        return { id: "seti_backup1", customer: "cus_existing123", payment_method: "pm_card123", livemode: false, status: "succeeded" };
      }
      if (method === "GET" && path === "/v1/payment_methods/pm_card123") {
        return {
          id: "pm_card123", livemode: false, type: "card",
          card: { brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030, funding: "credit" },
        };
      }
      throw new Error(`Unexpected Stripe request ${method} ${path}`);
    },
  });

  const setup = await worker.fetch(apiRequest("/api/payment-methods/setup-intent", {
    method: "POST", body: {},
  }), makeEnv());
  assert.equal(setup.status, 201);
  const setupBody = await setup.json();
  assert.equal(setupBody.setup.setupIntentId, "seti_backup1");
  assert.equal(setupBody.setup.testMode, true);

  const saved = await worker.fetch(apiRequest("/api/payment-methods", {
    method: "POST", body: { setupIntentId: "seti_backup1" },
  }), makeEnv());
  assert.equal(saved.status, 201);
  assert.equal((await saved.json()).method.last4, "4242");
  const saveBody = rpcCall(calls, "save_rider_payment_method").body;
  assert.equal(saveBody.p_user_id, USER_ID);
  assert.equal(saveBody.p_payment_method_id, "pm_card123");
  assert.equal(saveBody.p_funding, "credit");

  const removed = await worker.fetch(apiRequest(`/api/payment-methods/${METHOD_ID}`, { method: "DELETE" }), makeEnv());
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).removed, true);

  const pending = await worker.fetch(apiRequest("/api/admin/direct-payments"), makeEnv());
  assert.equal(pending.status, 200);
  assert.equal((await pending.json()).verifications[0].reference, "CA-REF-1234");

  const verified = await worker.fetch(apiRequest(`/api/admin/direct-payments/${VERIFICATION_ID}/verify`, {
    method: "POST", body: { kind: "ride", approve: true },
  }), makeEnv());
  assert.equal(verified.status, 200);
  assert.equal((await verified.json()).verification.approved, true);
  const verifyBody = rpcCall(calls, "resolve_cash_app_verification").body;
  assert.equal(verifyBody.p_kind, "ride");
  assert.equal(verifyBody.p_approve, true);
  assert.equal(verifyBody.p_verified_by, USER_ID);
});

test("driver ledger route requires a driver profile and returns commission entries", async (t) => {
  const supabase = {
    get_driver_ledger: {
      balanceOwedCents: 300,
      entries: [{
        id: "88888888-8888-4888-8888-888888888888", bookingId: BOOKING_ID,
        entryType: "cash_commission", amountCents: -300, fareCents: 2000,
        commissionRateBps: 1500, description: "Platform commission on cash fare collected by driver",
        createdAt: "2026-12-28T12:00:00.000Z",
      }],
    },
  };
  workerHarness(t, { role: "driver", supabase });

  const ledger = await worker.fetch(apiRequest("/api/driver/ledger"), makeEnv());
  assert.equal(ledger.status, 200);
  const ledgerBody = await ledger.json();
  assert.equal(ledgerBody.ledger.balanceOwedCents, 300);
  assert.equal(ledgerBody.ledger.entries[0].amountCents, -300);

  const passengerCalls = workerHarness(t, { role: "passenger", supabase });
  const forbidden = await worker.fetch(apiRequest("/api/driver/ledger"), makeEnv());
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error.code, "driver_required");
  assert.equal(passengerCalls.some((call) => call.url.pathname === "/rest/v1/rpc/get_driver_ledger"), false);

  const adminOnly = workerHarness(t, { role: "passenger", pricingAdmin: false, supabase });
  const denied = await worker.fetch(apiRequest("/api/admin/direct-payments"), makeEnv());
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, "pricing_admin_required");
  assert.equal(adminOnly.some((call) => call.url.pathname === "/rest/v1/rpc/list_pending_direct_verifications"), false);
});

test("PayPal webhook verifies the signature and completes a wallet top-up", async (t) => {
  const calls = workerHarness(t, {
    supabase: {
      record_direct_payment_event: { recorded: true, duplicate: false },
      get_direct_payment_context_by_order: (body) => body.p_provider === "paypal"
        ? {
          found: true, purpose: "wallet_topup", paymentId: null, topupId: TOPUP_ID, bookingId: null,
          userId: USER_ID, provider: "paypal", status: "pending", amountCents: 2500,
          providerOrderId: "ORDER-TOPUP12345", providerAuthorizationId: null, receiptCode: "SLW-ABCDEFGHIJ",
        }
        : { found: false },
      complete_wallet_topup: { recorded: true, duplicate: false, topupId: TOPUP_ID, balanceCents: 2500, availableCents: 2500 },
    },
    paypal: (path, method) => {
      if (method === "POST" && path === "/v1/notifications/verify-webhook-signature") {
        return { verification_status: "SUCCESS" };
      }
      if (method === "GET" && path === "/v2/checkout/orders/ORDER-TOPUP12345") {
        return { id: "ORDER-TOPUP12345", status: "APPROVED" };
      }
      if (method === "POST" && path === "/v2/checkout/orders/ORDER-TOPUP12345/capture") {
        return {
          id: "ORDER-TOPUP12345", status: "COMPLETED",
          purchase_units: [{ payments: { captures: [{ id: "CAP-TOPUP12345", status: "COMPLETED" }] } }],
        };
      }
      throw new Error(`Unexpected PayPal request ${method} ${path}`);
    },
  });

  const rawBody = JSON.stringify({
    id: "WH-TOPUP-EVENT-1", event_type: "CHECKOUT.ORDER.APPROVED",
    resource: { id: "ORDER-TOPUP12345", status: "APPROVED" },
  });
  const headers = {
    "content-type": "application/json",
    "paypal-transmission-id": "transmission-1",
    "paypal-transmission-time": "2026-12-28T12:00:00Z",
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-transmission-sig": "signature-value",
    "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-123",
  };
  const response = await worker.fetch(new Request(`${APP_ORIGIN}/api/paypal/webhook`, {
    method: "POST", headers, body: rawBody,
  }), makeEnv());
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.received, true);
  assert.equal(rpcCall(calls, "complete_wallet_topup").body.p_topup_id, TOPUP_ID);
  assert.equal(rpcCall(calls, "complete_wallet_topup").body.p_provider, "paypal");
  assert.equal(rpcCall(calls, "complete_wallet_topup").body.p_provider_reference, "CAP-TOPUP12345");
  assert.equal(rpcCall(calls, "record_direct_payment_event").body.p_event_type, "CHECKOUT.ORDER.APPROVED");

  workerHarness(t, {
    paypal: (path) => path === "/v1/notifications/verify-webhook-signature"
      ? { verification_status: "FAILURE" } : null,
    supabase: {},
  });
  const rejected = await worker.fetch(new Request(`${APP_ORIGIN}/api/paypal/webhook`, {
    method: "POST", headers, body: rawBody,
  }), makeEnv());
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).error.code, "invalid_paypal_webhook");
});
