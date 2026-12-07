import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelStripePaymentIntent,
  captureStripePaymentIntent,
  createStripeCheckoutSession,
} from "../src/stripe.js";
import { createBookingApi } from "../src/booking-api.js";

const STRIPE_SECRET = "sk_test_steadlane_payments_test_001";
const PAYMENT_ATTEMPT_ID = "77777777-7777-4777-8777-777777777777";
const BOOKING_ID = "88888888-8888-4888-8888-888888888888";
const PAYMENT_INTENT_ID = "pi_steadlanetestauthorization001";
const ORIGIN = "https://steadlane.example";

function installFetchMock(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

function checkoutArgs() {
  return {
    paymentAttemptId: PAYMENT_ATTEMPT_ID,
    bookingId: BOOKING_ID,
    amountCents: 2_800,
    currency: "usd",
    pickupAt: "2027-01-15T16:30:00.000Z",
    successUrl: ORIGIN + "/?checkout=return&booking_id=" + BOOKING_ID,
    cancelUrl: ORIGIN + "/?checkout=return&booking_id=" + BOOKING_ID,
  };
}

function paymentIntent(overrides = {}) {
  return {
    id: PAYMENT_INTENT_ID,
    object: "payment_intent",
    livemode: false,
    capture_method: "manual",
    status: "requires_capture",
    currency: "usd",
    amount: 2_800,
    amount_received: 0,
    amount_capturable: 2_800,
    ...overrides,
  };
}

test("card Checkout creates a manual authorization instead of capturing at booking", async (t) => {
  let request;
  installFetchMock(t, async (input, init = {}) => {
    request = { url: new URL(input), init };
    return new Response(JSON.stringify({
      id: "cs_test_steadlaneauth001",
      url: "https://checkout.stripe.com/c/pay/cs_test_steadlaneauth001",
      status: "open",
      payment_status: "unpaid",
      livemode: false,
      expires_at: Math.floor(Date.now() / 1000) + 1_800,
    }), { status: 200, headers: { "content-type": "application/json" } });
  });

  const result = await createStripeCheckoutSession({ STRIPE_SECRET_KEY: STRIPE_SECRET }, checkoutArgs());
  const body = new URLSearchParams(request.init.body);

  assert.equal(result.livemode, false);
  assert.equal(body.get("payment_intent_data[capture_method]"), "manual");
  assert.equal(body.get("payment_method_types[0]"), "card");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "2800");
  assert.equal(body.get("payment_intent_data[metadata][steadlane_booking_id]"), BOOKING_ID);
});

test("Checkout returns an expired idempotent session for safe recovery", async (t) => {
  const sessionId = "cs_test_expiredretry001";
  installFetchMock(t, async () => new Response(JSON.stringify({
    id: sessionId,
    url: null,
    status: "expired",
    payment_status: "unpaid",
    livemode: false,
    expires_at: Math.floor(Date.now() / 1000) - 1,
  }), { status: 200, headers: { "content-type": "application/json" } }));

  const result = await createStripeCheckoutSession({ STRIPE_SECRET_KEY: STRIPE_SECRET }, checkoutArgs());

  assert.equal(result.id, sessionId);
  assert.equal(result.status, "expired");
  assert.equal(result.url, null);
});

test("Checkout accepts Stripe session URLs with a fragment and exact session path", async (t) => {
  const sessionId = "cs_test_fragment001";
  const sessionUrl = `https://checkout.stripe.com/c/pay/${sessionId}?client=mobile#return-token`;
  installFetchMock(t, async () => new Response(JSON.stringify({
    id: sessionId,
    url: sessionUrl,
    status: "open",
    payment_status: "unpaid",
    livemode: false,
    expires_at: Math.floor(Date.now() / 1000) + 1_800,
  }), { status: 200, headers: { "content-type": "application/json" } }));

  const result = await createStripeCheckoutSession({ STRIPE_SECRET_KEY: STRIPE_SECRET }, checkoutArgs());

  assert.equal(result.url, sessionUrl);
});

test("driver acceptance captures exactly the authorized fare with a stable idempotency key", async (t) => {
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    requests.push({ url, method, init });
    if (method === "GET") {
      return new Response(JSON.stringify(paymentIntent()), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    assert.equal(url.pathname, "/v1/payment_intents/" + PAYMENT_INTENT_ID + "/capture");
    return new Response(JSON.stringify(paymentIntent({
      status: "succeeded",
      amount_received: 2_800,
      amount_capturable: 0,
    })), { status: 200, headers: { "content-type": "application/json" } });
  });

  const result = await captureStripePaymentIntent({ STRIPE_SECRET_KEY: STRIPE_SECRET }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID,
    paymentIntentId: PAYMENT_INTENT_ID,
    amountCents: 2_800,
  });

  assert.equal(result.status, "succeeded");
  assert.deepEqual(requests.map(({ method }) => method), ["GET", "POST"]);
  assert.equal(new URLSearchParams(requests[1].init.body).get("amount_to_capture"), "2800");
  assert.equal(
    new Headers(requests[1].init.headers).get("idempotency-key"),
    "steadlane-capture-" + PAYMENT_ATTEMPT_ID,
  );
});

test("capture refuses a different stored fare and a live-mode authorization", async (t) => {
  let calls = 0;
  installFetchMock(t, async () => {
    calls += 1;
    return new Response(JSON.stringify(paymentIntent()), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  await assert.rejects(() => captureStripePaymentIntent({ STRIPE_SECRET_KEY: STRIPE_SECRET }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID,
    paymentIntentId: PAYMENT_INTENT_ID,
    amountCents: 2_801,
  }));
  assert.equal(calls, 1);

  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify(paymentIntent({ livemode: true })), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  await assert.rejects(() => captureStripePaymentIntent({ STRIPE_SECRET_KEY: STRIPE_SECRET }, {
    paymentAttemptId: PAYMENT_ATTEMPT_ID,
    paymentIntentId: PAYMENT_INTENT_ID,
    amountCents: 2_800,
  }));
  assert.equal(calls, 2);
});

test("cancel releases only an open manual test authorization", async (t) => {
  const methods = [];
  installFetchMock(t, async (_input, init = {}) => {
    const method = (init.method || "GET").toUpperCase();
    methods.push(method);
    return new Response(JSON.stringify(paymentIntent({
      status: method === "POST" ? "canceled" : "requires_capture",
      amount_capturable: method === "POST" ? 0 : 2_800,
    })), { status: 200, headers: { "content-type": "application/json" } });
  });

  const result = await cancelStripePaymentIntent({ STRIPE_SECRET_KEY: STRIPE_SECRET }, PAYMENT_INTENT_ID);

  assert.equal(result.status, "canceled");
  assert.deepEqual(methods, ["GET", "POST"]);
});

test("booking API sends selected methods and records driver-reported arrival receipts", async (t) => {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { origin: ORIGIN } };
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    requests.push({ url: new URL(input), init });
    return new Response(JSON.stringify({ booking: { id: BOOKING_ID, payment_method: "tap_to_pay", payment_status: "received" } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const api = createBookingApi({ getAccessToken: async () => "signed-in-token" });
  await api.createBooking({ quoteId: BOOKING_ID, idempotencyKey: PAYMENT_ATTEMPT_ID, paymentMethod: "tap_to_pay" });
  await api.markPaymentReceived({ bookingId: BOOKING_ID });
  await api.createRecurringBooking({
    quoteId: BOOKING_ID,
    idempotencyKey: PAYMENT_ATTEMPT_ID,
    weekdays: [1],
    startDate: "2027-01-04",
    endDate: "2027-01-25",
    pickupTime: "09:00",
    paymentMethod: "venmo",
  });

  assert.deepEqual(JSON.parse(requests[0].init.body), {
    quoteId: BOOKING_ID,
    idempotencyKey: PAYMENT_ATTEMPT_ID,
    paymentMethod: "tap_to_pay",
  });
  assert.equal(requests[1].url.pathname, "/api/bookings/" + BOOKING_ID + "/payment-received");
  assert.deepEqual(JSON.parse(requests[2].init.body), {
    quoteId: BOOKING_ID,
    idempotencyKey: PAYMENT_ATTEMPT_ID,
    weekdays: [1],
    startDate: "2027-01-04",
    endDate: "2027-01-25",
    pickupTime: "09:00",
    paymentMethod: "venmo",
  });
});
