import assert from "node:assert/strict";
import test from "node:test";
import {
  createStripeConnectAccount,
  createStripeConnectOnboardingLink,
  createStripeRidePaymentIntent,
  adjustableDeadline, settleAuthorization,
  createStripeTipPaymentIntent,
  createStripeTipTransfer,
  retrieveStripeRidePaymentIntent,
} from "../src/stripe.js";

const SECRET_KEY = "sk_test_steadlane_test_worker_key_001";
const PAYMENT_ATTEMPT_ID = "77777777-7777-4777-8777-777777777777";
const BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const DRIVER_ID = "55555555-5555-4555-8555-555555555555";
const TIP_ID = "88888888-8888-4888-8888-888888888888";

function installStripeFetch(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => { globalThis.fetch = originalFetch; });
}

function stripeResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("ride PaymentIntents use test-mode manual card authorization and idempotency", async (t) => {
  const calls = [];
  installStripeFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    calls.push({ url, method: init.method, headers, body: init.body });
    assert.equal(url.origin, "https://api.stripe.com");
    assert.equal(url.pathname, "/v1/payment_intents");
    assert.equal(headers.get("authorization"), `Bearer ${SECRET_KEY}`);
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("amount"), "2800");
    assert.equal(form.get("currency"), "usd");
    assert.equal(form.get("capture_method"), "manual");
    assert.equal(form.get("automatic_payment_methods[enabled]"), "true");
    assert.equal(form.get("automatic_payment_methods[allow_redirects]"), "never");
    assert.equal(form.has("payment_method_types[0]"), false);
    assert.equal(form.get("metadata[steadlane_booking_id]"), BOOKING_ID);
    assert.equal(form.get("metadata[steadlane_payment_attempt_id]"), PAYMENT_ATTEMPT_ID);
    assert.equal(form.has("application_fee_amount"), false);
    assert.equal(headers.get("idempotency-key"), `steadlane-ride-${PAYMENT_ATTEMPT_ID}`);
    return stripeResponse({
      id: "pi_steadlaneride001", client_secret: "pi_steadlaneride001_secret_test001",
      livemode: false, currency: "usd", amount: 2_800, capture_method: "manual",
    });
  });
  const payment = await createStripeRidePaymentIntent({ STRIPE_SECRET_KEY: SECRET_KEY }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 2_800,
  });
  assert.deepEqual(payment, {
    paymentIntentId: "pi_steadlaneride001", clientSecret: "pi_steadlaneride001_secret_test001",
    amountCents: 2_800, currency: "usd",
  });
  assert.equal(calls.length, 1);
});

test("tip PaymentIntents automatically charge one optional card tip with no platform fee", async (t) => {
  installStripeFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    assert.equal(url.pathname, "/v1/payment_intents");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("amount"), "500");
    assert.equal(form.get("capture_method"), "automatic");
    assert.equal(form.get("automatic_payment_methods[enabled]"), "true");
    assert.equal(form.get("automatic_payment_methods[allow_redirects]"), "never");
    assert.equal(form.has("payment_method_types[0]"), false);
    assert.equal(form.get("metadata[steadlane_tip_id]"), TIP_ID);
    assert.equal(form.get("metadata[steadlane_booking_id]"), BOOKING_ID);
    assert.equal(form.has("application_fee_amount"), false);
    assert.equal(headers.get("idempotency-key"), `steadlane-tip-${PAYMENT_ATTEMPT_ID}`);
    return stripeResponse({
      id: "pi_steadlanetip001", client_secret: "pi_steadlanetip001_secret_test001",
      livemode: false, currency: "usd", amount: 500, capture_method: "automatic",
    });
  });
  const payment = await createStripeTipPaymentIntent({ STRIPE_SECRET_KEY: SECRET_KEY }, {
    tipId: TIP_ID, paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 500,
  });
  assert.equal(payment.paymentIntentId, "pi_steadlanetip001");
  assert.equal(payment.amountCents, 500);
});

test("tip transfers send the full tip to Connect with no application fee", async (t) => {
  installStripeFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    assert.equal(url.pathname, "/v1/transfers");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("amount"), "500");
    assert.equal(form.get("destination"), "acct_steadlane001");
    assert.equal(form.get("transfer_group"), `steadlane-${BOOKING_ID}`);
    assert.equal(form.has("application_fee_amount"), false);
    assert.equal(headers.get("idempotency-key"), `steadlane-tip-transfer-${PAYMENT_ATTEMPT_ID}`);
    return stripeResponse({
      id: "tr_steadlane001", livemode: false, amount: 500, currency: "usd", destination: "acct_steadlane001",
    });
  });
  const transfer = await createStripeTipTransfer({ STRIPE_SECRET_KEY: SECRET_KEY }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID,
    connectedAccountId: "acct_steadlane001", amountCents: 500,
  });
  assert.deepEqual(transfer, { transferId: "tr_steadlane001", amountCents: 500, currency: "usd" });
});

test("Stripe Connect account and onboarding links must be test-mode and on approved hosts", async (t) => {
  const paths = [];
  installStripeFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    paths.push(url.pathname);
    if (url.pathname === "/v1/accounts") {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("country"), "US");
      assert.equal(form.get("capabilities[transfers][requested]"), "true");
      assert.equal(form.get("metadata[steadlane_driver_id]"), DRIVER_ID);
      return stripeResponse({ id: "acct_steadlane001", livemode: false, details_submitted: false, payouts_enabled: false, capabilities: { transfers: "pending" } });
    }
    if (url.pathname === "/v1/account_links") {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("account"), "acct_steadlane001");
      assert.equal(form.get("type"), "account_onboarding");
      assert.equal(form.get("refresh_url"), "https://steadlane.example/?connect=refresh");
      return stripeResponse({ url: "https://connect.stripe.com/setup/e/acct_steadlane001", expires_at: 1_800_000_000 });
    }
    assert.fail(`Unexpected Stripe API path: ${url.pathname}`);
  });
  const env = { STRIPE_SECRET_KEY: SECRET_KEY };
  const account = await createStripeConnectAccount(env, { driverId: DRIVER_ID, email: "driver@example.test" });
  assert.deepEqual(account, {
    accountId: "acct_steadlane001", detailsSubmitted: false, payoutsEnabled: false, transfersActive: false,
  });
  const link = await createStripeConnectOnboardingLink(env, {
    accountId: account.accountId,
    refreshUrl: "https://steadlane.example/?connect=refresh",
    returnUrl: "https://steadlane.example/?connect=return",
  });
  assert.equal(link.url, "https://connect.stripe.com/setup/e/acct_steadlane001");
  assert.deepEqual(paths, ["/v1/accounts", "/v1/account_links"]);
  await assert.rejects(() => createStripeConnectOnboardingLink(env, {
    accountId: account.accountId, refreshUrl: "http://evil.example/refresh", returnUrl: "https://steadlane.example/return",
  }), /return addresses are invalid/);
});

test("live Stripe secrets and live PaymentIntents are rejected", async (t) => {
  let fetchCalls = 0;
  installStripeFetch(t, async () => {
    fetchCalls += 1;
    return stripeResponse({});
  });
  await assert.rejects(() => createStripeRidePaymentIntent({ STRIPE_SECRET_KEY: "sk_live_not_allowed" }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 2_800,
  }), /test credentials/);
  await assert.rejects(() => retrieveStripeRidePaymentIntent({ STRIPE_SECRET_KEY: SECRET_KEY }, "pi_steadlane001", 2_800), /payment outside the expected test authorization/);
  assert.equal(fetchCalls, 1);
});

test("solo card authorization requires explicit mode, matching key and matching response", async t => {
  const env = { STRIPE_MODE: "live", STRIPE_SECRET_KEY: SECRET_KEY.replace("_test_", "_live_") };
  const input = { paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 2000 };
  let calls = 0;
  installStripeFetch(t, async (url, init) => {
    calls++;
    assert.equal(new URL(url).pathname, "/v1/payment_intents");
    assert.equal(new URLSearchParams(init.body).get("capture_method"), "manual");
    return stripeResponse({id:"pi_solo",client_secret:"pi_solo_secret_example",amount:2000,currency:"usd",capture_method:"manual",livemode:calls===1});
  });
  await assert.rejects(createStripeRidePaymentIntent({...env, STRIPE_MODE: "test"}, input));
  await assert.rejects(createStripeRidePaymentIntent({...env, STRIPE_SECRET_KEY: SECRET_KEY}, input));
  await assert.rejects(createStripeTipPaymentIntent(env, input));
  assert.equal(calls, 0);
  assert.equal((await createStripeRidePaymentIntent(env, input)).paymentIntentId, "pi_solo");
  await assert.rejects(createStripeRidePaymentIntent(env, input));
  assert.equal(calls, 2);
});

for (const scenario of ["increase", "decline", "timeout", "partial", "free", "unchanged"]) {
  test("adjustable hold settlement and replay " + scenario, async t => {
    const env = { STRIPE_SECRET_KEY: SECRET_KEY };
    const target = ({ partial: 1000, free: 0, unchanged: 2000 })[scenario] ?? 2300;
    const plan = { booking: BOOKING_ID, attempt: PAYMENT_ATTEMPT_ID, intent: "pi_hold", base: 2000, target, completed: target >= 2000 };
    const pi = { id: plan.intent, amount: 2000, amount_capturable: 2000, currency: "usd", livemode: false,
      client_secret: "pi_hold_secret_card", capture_method: "manual", status: "requires_capture",
      metadata: { steadlane_adjustable: "v1", steadlane_booking_id: BOOKING_ID, steadlane_payment_attempt_id: PAYMENT_ATTEMPT_ID },
      latest_charge: { payment_method_details: { card: { capture_before: 2000000000, incremental_authorization: { status: "available" } } } } };
    const writes = [];
    installStripeFetch(t, async (url, init) => {
      const form = new URLSearchParams(init.body);
      if (url.pathname.endsWith("/payment_intents")) {
        assert.equal(form.get("payment_method_options[card][request_incremental_authorization]"), "if_available");
        assert.equal(form.get("amount"), "2000");
      } else if (init.method === "POST") {
        const action = url.pathname.split("/").pop();
        writes.push(action);
        assert.ok(init.headers.get("idempotency-key").includes(plan.attempt));
        if (action === "increment_authorization") {
          assert.equal(form.get("amount"), "2300");
          if (scenario === "decline") return stripeResponse({ error: { code: "card_declined" } }, 402);
          pi.amount = pi.amount_capturable = 2300;
          if (scenario === "timeout") throw Error("lost response");
        } else if (action === "cancel") pi.status = "canceled";
        else {
          pi.status = "succeeded";
          pi.amount_received = Number(form.get("amount_to_capture"));
        }
      }
      return stripeResponse(pi);
    });
    await createStripeRidePaymentIntent(env, { paymentAttemptId: plan.attempt, bookingId: plan.booking, amountCents: 2000, adjustable: true });
    assert.ok(await adjustableDeadline(env, plan.intent, plan.booking, plan.attempt, 2000));
    if (scenario === "timeout") await assert.rejects(settleAuthorization(env, plan));
    await settleAuthorization(env, plan);
    await settleAuthorization(env, plan);
    assert.deepEqual(writes, target > 2000 ? ["increment_authorization","capture"] : [target ? "capture" : "cancel"]);
    assert.equal(pi.amount_received ?? 0, scenario === "decline" ? 2000 : target);
  });
}
