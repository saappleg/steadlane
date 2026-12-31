import assert from "node:assert/strict";
import test from "node:test";
import {
  createStripeConnectAccount,
  createStripeConnectOnboardingLink,
  createStripeRidePaymentIntent,
  confirmSavedStripeRidePayment,
  createStripeTipPaymentIntent,
  createStripeTipTransfer,
  createStripeWalletTopupIntent,
  retrieveStripePaymentIntentFee,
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
    assert.equal(form.get("description"), "Steadlane ride: Findlay Market to CVG");
    assert.equal(form.get("statement_descriptor_suffix"), "RIDE");
    assert.equal(form.get("metadata[steadlane_user_id]"), DRIVER_ID);
    assert.equal(form.get("metadata[steadlane_rider_email]"), "rider@example.test");
    assert.equal(form.get("metadata[steadlane_rider_ip]"), "203.0.113.9");
    assert.equal(form.get("metadata[steadlane_pickup_at]"), "2026-12-31T18:00:00.000Z");
    assert.equal(form.get("receipt_email"), "rider@example.test");
    assert.equal(form.has("application_fee_amount"), false);
    assert.equal(headers.get("idempotency-key"), `steadlane-ride-${PAYMENT_ATTEMPT_ID}`);
    return stripeResponse({
      id: "pi_steadlaneride001", client_secret: "pi_steadlaneride001_secret_test001",
      livemode: false, currency: "usd", amount: 2_800, capture_method: "manual",
    });
  });
  const payment = await createStripeRidePaymentIntent({ STRIPE_SECRET_KEY: SECRET_KEY }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 2_800,
    receiptEmail: "rider@example.test", accountId: DRIVER_ID, riderIp: "203.0.113.9",
    description: "Steadlane ride: Findlay Market to CVG", pickupAt: "2026-12-31T18:00:00.000Z",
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
    assert.equal(form.get("description"), "Steadlane driver tip");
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

test("wallet top-up intents include the rider receipt email and account metadata", async (t) => {
  installStripeFetch(t, async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/v1/payment_intents");
    const form = new URLSearchParams(init.body);
    assert.equal(form.get("description"), "Steadlane Wallet top-up");
    assert.equal(form.get("receipt_email"), "rider@example.test");
    assert.equal(form.get("metadata[steadlane_rider_email]"), "rider@example.test");
    assert.equal(form.get("metadata[steadlane_user_id]"), DRIVER_ID);
    return stripeResponse({
      id: "pi_steadlanetopup001", client_secret: "pi_steadlanetopup001_secret_test001",
      livemode: false, currency: "usd", amount: 2500, capture_method: "automatic", status: "requires_payment_method",
      metadata: { steadlane_wallet_topup_id: "99999999-9999-4999-8999-999999999999" },
    });
  });
  const payment = await createStripeWalletTopupIntent({ STRIPE_SECRET_KEY: SECRET_KEY }, {
    topupId: "99999999-9999-4999-8999-999999999999", userId: DRIVER_ID, amountCents: 2500, receiptEmail: "rider@example.test",
  });
  assert.equal(payment.paymentIntentId, "pi_steadlanetopup001");
  assert.equal(payment.amountCents, 2500);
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

test("ride fee lookup reads the expanded captured charge and rejects unusual fees", async (t) => {
  let calls = 0;
  let fee = 113;
  let livemode = true;
  installStripeFetch(t, async (input, init = {}) => {
    calls += 1;
    const url = new URL(input);
    assert.equal(url.origin, "https://api.stripe.com");
    assert.equal(url.pathname, "/v1/payment_intents/pi_steadlane001");
    assert.equal(url.searchParams.get("expand[]"), "latest_charge.balance_transaction");
    assert.equal(init.method || "GET", "GET");
    return stripeResponse({
      id: "pi_steadlane001", livemode, currency: "usd", capture_method: "manual",
      status: "succeeded", amount: 2_800, amount_received: 2_800,
      latest_charge: {
        id: "ch_steadlane001", livemode, currency: "usd", payment_intent: "pi_steadlane001",
        amount: 2_800, amount_captured: 2_800, captured: true, paid: true, status: "succeeded",
        balance_transaction: { id: "txn_steadlane001", currency: "usd", fee, amount: 2_800, net: 2_800 - fee },
      },
    });
  });
  const env = { STRIPE_MODE: "live", STRIPE_SECRET_KEY: "sk_live_steadlane_test_worker_key_001" };
  assert.deepEqual(
    await retrieveStripePaymentIntentFee(env, { paymentIntentId: "pi_steadlane001", amountCents: 2_800 }),
    { chargeId: "ch_steadlane001", stripeFeeCents: 113 },
  );
  fee = 2_801;
  await assert.rejects(
    () => retrieveStripePaymentIntentFee(env, { paymentIntentId: "pi_steadlane001", amountCents: 2_800 }),
    /valid processing fee/,
  );
  fee = 113;
  livemode = false;
  await assert.rejects(
    () => retrieveStripePaymentIntentFee(env, { paymentIntentId: "pi_steadlane001", amountCents: 2_800 }),
    /expected captured ride charge/,
  );
  assert.equal(calls, 3);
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

test("saved ride card is recorded before confirmation and rejects mismatched Stripe responses", async (t) => {
  const savedCard = { customerId: "cus_rider001", paymentMethodId: "pm_rider001" };
  let customer = savedCard.customerId;
  installStripeFetch(t, async (input, init) => {
    const path = new URL(input).pathname;
    const form = new URLSearchParams(init.body);
    if (path === "/v1/payment_intents") {
      assert.equal(form.get("customer"), savedCard.customerId);
      assert.equal(form.get("payment_method"), savedCard.paymentMethodId);
      assert.equal(form.has("confirm"), false);
      assert.equal(form.get("payment_method_types[0]"), "card");
      assert.equal(form.has("automatic_payment_methods[enabled]"), false);
    } else {
      assert.equal(path, "/v1/payment_intents/pi_saved001/confirm");
      assert.equal(form.get("use_stripe_sdk"), "true");
    }
    return stripeResponse({
      id: "pi_saved001", client_secret: "pi_saved001_secret_example",
      livemode: false, currency: "usd", amount: 2800, capture_method: "manual",
      customer, payment_method: savedCard.paymentMethodId,
      status: path === "/v1/payment_intents" ? "requires_confirmation" : "requires_action",
    });
  });
  const env = { STRIPE_SECRET_KEY: SECRET_KEY };
  const input = { paymentAttemptId: PAYMENT_ATTEMPT_ID, bookingId: BOOKING_ID, amountCents: 2800, savedCard };
  const created = await createStripeRidePaymentIntent(env, input);
  assert.equal(created.status, "requires_confirmation");
  const payment = await confirmSavedStripeRidePayment(env, { paymentIntentId: created.paymentIntentId, amountCents: 2800, savedCard });
  assert.equal(payment.savedPaymentMethodSelected, true);
  assert.equal(payment.status, "requires_action");
  customer = "cus_other001";
  await assert.rejects(() => confirmSavedStripeRidePayment(env, { paymentIntentId: created.paymentIntentId, amountCents: 2800, savedCard }), /selected saved card/);
});

test("saved ride card retries reject a different Stripe payment method", async (t) => {
  installStripeFetch(t, async () => stripeResponse({
    id: "pi_saved001", client_secret: "pi_saved001_secret_example",
    livemode: false, currency: "usd", amount: 2800, capture_method: "manual",
    customer: "cus_rider001", payment_method: "pm_other001", status: "requires_capture",
  }));
  await assert.rejects(() => retrieveStripeRidePaymentIntent({ STRIPE_SECRET_KEY: SECRET_KEY },
    "pi_saved001", 2800, { customerId: "cus_rider001", paymentMethodId: "pm_rider001" }), /does not match/);
});
