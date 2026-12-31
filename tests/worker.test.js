import assert from "node:assert/strict";
import { createDecipheriv, createHmac, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createBookingApi } from "../src/booking-api.js";
import { DEFAULT_RATES } from "../src/pricing.js";
import worker from "../src/worker.js";

const SUPABASE_URL = "https://steadlane-test.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_public_key";
const SUPABASE_SECRET_KEY = "sb_secret_test_server_key";
const GOOGLE_MAPS_API_KEY = "test_google_maps_server_key";
const STRIPE_SECRET_KEY = "sk_test_steadlane_test_worker_key_001";
const STRIPE_WEBHOOK_SECRET = "whsec_steadlane_test_worker_secret_001";
const STRIPE_PUBLISHABLE_KEY = "pk_test_steadlane_test_worker_publishable_key_001";
const RESEND_API_KEY = "re_test_steadlane_support_alert_key_001";
const SUPPORT_ALERT_TO = "owner-support@example.test";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_TOKEN = `${"a".repeat(30)}.${"b".repeat(30)}.${"c".repeat(30)}`;
const APP_ORIGIN = "https://steadlane.example";

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    GOOGLE_MAPS_API_KEY,
    RESEND_API_KEY,
    SUPPORT_ALERT_TO,
    ADDRESS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ROUTE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    MAP_TILE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    SUPPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    BOOKING_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: {
      fetch() {
        throw new Error("Unexpected static asset request in Worker API test.");
      },
    },
    ...overrides,
  };
}

function makeSupportEnabledTestEnv(overrides = {}) {
  return makeEnv({
    SUPPORT_TICKETS_ENABLED: "true",
    SUPPORT_AI_ENABLED: "true",
    AI: { run: async () => ({ response: "Try refreshing the ride screen." }) },
    ...overrides,
  });
}

function makeBookingEnabledTestEnv(overrides = {}) {
  return makeEnv({
    BOOKING_ENABLED: "true",
    STRIPE_REFUNDS_ENABLED: "true",
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_WEBHOOK_SECRET,
    ...overrides,
  });
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function googlePlaceDetailsResponse({ address, latitude, longitude, state = "OH", country = "US" }) {
  return jsonResponse({
    formattedAddress: address,
    location: { latitude, longitude },
    addressComponents: [
      { types: ["country"], shortText: country },
      { types: ["administrative_area_level_1"], shortText: state },
    ],
  });
}

function googleRouteResponse(distanceMeters, durationSeconds, coordinates) {
  return jsonResponse({
    routes: [{
      distanceMeters: Math.round(distanceMeters),
      duration: `${durationSeconds}s`,
      polyline: { geoJsonLinestring: { type: "LineString", coordinates } },
    }],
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

function installFetchMock(t, handler, { handlePricingSchedule = false, handleDispatchMetadata = false } = {}) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => {
    const url = new URL(input);
    if (
      !handlePricingSchedule && url.origin === SUPABASE_URL &&
      url.pathname === "/rest/v1/rpc/get_pricing_schedule"
    ) {
      return Promise.resolve(jsonResponse({ currency: "USD", provisional: true, pricingVersion: "sample-v1", rates: DEFAULT_RATES }));
    }
    if (
      !handleDispatchMetadata && url.origin === SUPABASE_URL &&
      url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata"
    ) {
      return Promise.resolve(jsonResponse({ metadata: [] }));
    }
    return handler(input, init);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

test("booking client preserves the server-owned request marker for queue filtering", async (t) => {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { origin: APP_ORIGIN } };
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/api/bookings");
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${USER_TOKEN}`);
    return jsonResponse({ bookings: [
      { id: "22222222-2222-4222-8222-222222222222", status: "pending", isOwnRequest: true },
      { id: "33333333-3333-4333-8333-333333333333", status: "pending", isOwnRequest: false },
    ] });
  });

  const api = createBookingApi({ getAccessToken: async () => USER_TOKEN });
  const bookings = await api.listBookings();

  assert.deepEqual(bookings.map(({ id, isOwnRequest }) => ({ id, isOwnRequest })), [
    { id: "22222222-2222-4222-8222-222222222222", isOwnRequest: true },
    { id: "33333333-3333-4333-8333-333333333333", isOwnRequest: false },
  ]);
});

test("GET /api/config exposes only the public Supabase URL and publishable key", async () => {
  const response = await worker.fetch(apiRequest("/api/config"), makeEnv());
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    supabaseUrl: SUPABASE_URL,
    supabasePublishableKey: PUBLISHABLE_KEY,
    bookingRequestsEnabled: false,
    rideLifecycleEnabled: false,
    rideMessagesEnabled: false,
    driverTrackingEnabled: false,
    driverEarningsEnabled: false,
    supportTicketsEnabled: false,
    stripePaymentsEnabled: false,
    stripeTestMode: false,
    stripePublishableKey: null,
    driverProfilesEnabled: false,
    driverRouteEstimatesEnabled: false,
    driverFeedbackEnabled: false,
    driverTipsEnabled: false,
    weeklyBookingsEnabled: false,
    walletEnabled: false,
    loyaltyEnabled: false,
    cashRidesEnabled: false,
    directPaymentsEnabled: false,
    paypalEnabled: false,
    venmoEnabled: false,
    venmoManualEnabled: false,
    venmoRecipient: null,
    cashAppEnabled: false,
    zelleEnabled: false,
    cashAppCashtag: null,
    cashAppPaymentLink: null,
    supportAssistantEnabled: false,
    webPushPublicKey: null,
  });
  assert.equal(JSON.stringify(payload).includes(SUPABASE_SECRET_KEY), false);
  assert.equal(JSON.stringify(payload).includes(GOOGLE_MAPS_API_KEY), false);

  const bookingReady = await worker.fetch(apiRequest("/api/config"), makeEnv({ BOOKING_ENABLED: "true" }));
  assert.equal((await bookingReady.json()).bookingRequestsEnabled, false);
  const bookingFlagNotExact = await worker.fetch(apiRequest("/api/config"), makeEnv({ BOOKING_ENABLED: "TRUE" }));
  assert.equal((await bookingFlagNotExact.json()).bookingRequestsEnabled, false);

  const liveRideFlags = await worker.fetch(apiRequest("/api/config"), makeSupportEnabledTestEnv({
    RIDE_LIFECYCLE_ENABLED: "true",
    DRIVER_TRACKING_ENABLED: "true",
    DRIVER_EARNINGS_ENABLED: "true",
    SUPPORT_TICKETS_ENABLED: "true",
  }));
  assert.deepEqual(
    (({ rideLifecycleEnabled, driverTrackingEnabled, driverEarningsEnabled, supportTicketsEnabled }) => ({
      rideLifecycleEnabled, driverTrackingEnabled, driverEarningsEnabled, supportTicketsEnabled,
    }))(await liveRideFlags.json()),
    { rideLifecycleEnabled: true, driverTrackingEnabled: true, driverEarningsEnabled: true, supportTicketsEnabled: true },
  );

  const paymentsReady = await worker.fetch(apiRequest("/api/config"), makeEnv({
    BOOKING_ENABLED: "true",
    STRIPE_REFUNDS_ENABLED: "true",
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001",
    STRIPE_WEBHOOK_SECRET,
  }));
  const paymentsPayload = await paymentsReady.json();
  assert.equal(paymentsPayload.stripePaymentsEnabled, true);
  assert.equal(paymentsPayload.bookingRequestsEnabled, true);
  const tipsReady = await worker.fetch(apiRequest("/api/config"), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_TIPS_ENABLED: "true",
    STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001",
    STRIPE_WEBHOOK_SECRET,
  }));
  assert.equal((await tipsReady.json()).driverTipsEnabled, true);
  const settlementClosed = await worker.fetch(apiRequest("/api/config"), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_TIPS_ENABLED: "true",
    STRIPE_TIP_SETTLEMENT_ENABLED: "false",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001",
    STRIPE_WEBHOOK_SECRET,
  }));
  assert.equal((await settlementClosed.json()).driverTipsEnabled, true);
  const taxEnabled = await worker.fetch(apiRequest("/api/config"), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001",
    STRIPE_WEBHOOK_SECRET,
    STRIPE_AUTOMATIC_TAX_ENABLED: "true",
  }));
  assert.equal((await taxEnabled.json()).stripePaymentsEnabled, false);
});

test("support is advertised only when AI, Supabase service access, and Resend alert settings are ready", async () => {
  const unavailable = [
    { SUPPORT_AI_ENABLED: "false" },
    { AI: undefined },
    { SUPABASE_SECRET_KEY: undefined },
    { RESEND_API_KEY: "invalid-test-key" },
    { SUPPORT_ALERT_TO: "not-an-email" },
  ];
  for (const missingSetting of unavailable) {
    const response = await worker.fetch(
      apiRequest("/api/config"),
      makeSupportEnabledTestEnv(missingSetting),
    );
    const payload = await response.json();
    assert.equal(payload.supportTicketsEnabled, false, JSON.stringify(missingSetting));
    assert.equal(payload.supportAssistantEnabled, false, JSON.stringify(missingSetting));
  }
  const ready = await worker.fetch(apiRequest("/api/config"), makeSupportEnabledTestEnv());
  const payload = await ready.json();
  assert.equal(payload.supportTicketsEnabled, true);
  assert.equal(payload.supportAssistantEnabled, true);
  assert.equal(JSON.stringify(payload).includes(SUPABASE_SECRET_KEY), false);
  assert.equal(JSON.stringify(payload).includes(RESEND_API_KEY), false);
  assert.equal(JSON.stringify(payload).includes(SUPPORT_ALERT_TO), false);
});

test("HTTP requests redirect to HTTPS and keep the original URL", async () => {
  const response = await worker.fetch(
    new Request("http://steadlane.example/ride?pickup=CVG"),
    makeEnv(),
  );

  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), "https://steadlane.example/ride?pickup=CVG");
  assert.equal(response.headers.get("strict-transport-security"), null);
  assert.equal(response.headers.get("content-security-policy") !== null, true);
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
});

test("HTTPS Worker responses include HSTS while local HTTP remains usable", async () => {
  const secureResponse = await worker.fetch(apiRequest("/api/config"), makeEnv());
  assert.equal(secureResponse.headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal(secureResponse.headers.get("x-content-type-options"), "nosniff");
  assert.equal(secureResponse.headers.get("x-frame-options"), "DENY");
  assert.equal(secureResponse.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(secureResponse.headers.get("permissions-policy"), "geolocation=(self), camera=(), microphone=()");
  const policy = secureResponse.headers.get("content-security-policy");
  assert.match(policy, /default-src 'self'/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /connect-src 'self' https:\/\/steadlane-test\.supabase\.co/);
  assert.match(policy, /upgrade-insecure-requests/);

  const localResponse = await worker.fetch(
    new Request("http://127.0.0.1:8787/"),
    makeEnv({ ASSETS: { fetch: async () => new Response("local") } }),
  );
  assert.equal(localResponse.status, 200);
  assert.equal(localResponse.headers.get("strict-transport-security"), null);
  assert.equal(localResponse.headers.get("x-content-type-options"), "nosniff");
  assert.equal(localResponse.headers.get("x-frame-options"), "DENY");
  assert.equal(localResponse.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.doesNotMatch(localResponse.headers.get("content-security-policy"), /upgrade-insecure-requests/);
});

test("robots and sitemap expose only the canonical public root with response security headers", async () => {
  let assetCalls = 0;
  const env = makeEnv({ ASSETS: { fetch: async () => { assetCalls += 1; return new Response("unexpected"); } } });
  const robotsResponse = await worker.fetch(apiRequest("/robots.txt"), env);
  const robotsBody = await robotsResponse.text();

  assert.equal(robotsResponse.status, 200);
  assert.equal(robotsResponse.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(robotsResponse.headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal(robotsResponse.headers.get("x-content-type-options"), "nosniff");
  assert.match(robotsBody, /^User-agent: \*\nDisallow: \/api\/\nSitemap: https:\/\/steadlane\.now\/sitemap\.xml\n$/);

  const sitemapResponse = await worker.fetch(apiRequest("/sitemap.xml"), env);
  const sitemapBody = await sitemapResponse.text();
  const indexedLocations = [...sitemapBody.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, location]) => location);

  assert.equal(sitemapResponse.status, 200);
  assert.equal(sitemapResponse.headers.get("content-type"), "application/xml; charset=utf-8");
  assert.equal(sitemapResponse.headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal(sitemapResponse.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(indexedLocations, ["https://steadlane.now/"]);
  assert.equal(assetCalls, 0);
});

test("missing static paths return the branded asset with status 404 and common security headers", async () => {
  const assetCalls = [];
  const brandedBody = "<!doctype html><html><title>Steadlane</title><body>Page not found</body></html>";
  const env = makeEnv({
    ASSETS: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        assetCalls.push(path);
        if (path === "/404") {
          return new Response(brandedBody, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
        return new Response("asset not found", { status: 404 });
      },
    },
  });
  const response = await worker.fetch(apiRequest("/missing-asset.js"), env);

  assert.equal(response.status, 404);
  assert.equal(response.statusText, "Not Found");
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await response.text(), brandedBody);
  assert.deepEqual(assetCalls, ["/missing-asset.js", "/404"]);
});

test("clean privacy and terms routes are served directly without redirecting to themselves", async () => {
  const assetCalls = [];
  const env = makeEnv({
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        assetCalls.push(path);
        return ["/privacy", "/terms"].includes(path)
          ? new Response(`<html><body>${path}</body></html>`, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          })
          : new Response("not found", { status: 404 });
      },
    },
  });

  for (const path of ["/privacy", "/terms"]) {
    const response = await worker.fetch(apiRequest(path), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("location"), null);
    assert.match(await response.text(), new RegExp(path.slice(1)));
  }

  assert.deepEqual(assetCalls, ["/privacy", "/terms"]);
});

test("support limiter is configured separately for production and preview", async () => {
  const wrangler = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(wrangler.assets.run_worker_first, true);
  const productionLimiter = wrangler.ratelimits.find(({ name }) => name === "SUPPORT_RATE_LIMITER");
  const previewLimiter = wrangler.previews.ratelimits.find(({ name }) => name === "SUPPORT_RATE_LIMITER");

  assert.deepEqual(productionLimiter?.simple, { limit: 5, period: 60 });
  assert.deepEqual(previewLimiter?.simple, { limit: 5, period: 60 });
  assert.notEqual(productionLimiter?.namespace_id, previewLimiter?.namespace_id);
});

test("support creation routes enforce a per-IP limit before authentication or database calls", async (t) => {
  let upstreamCalls = 0;
  const keys = [];
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Rate-limited support requests must not reach Supabase.");
  });
  const responseLimiter = {
    limit: async ({ key }) => {
      keys.push(key);
      return { success: false };
    },
  };
  const env = makeSupportEnabledTestEnv({
    SUPPORT_RATE_LIMITER: responseLimiter,
  });
  const requestOptions = {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}`, "cf-connecting-ip": "203.0.113.8" },
    body: { category: "account", message: "Please help" },
  };
  const responses = [
    await worker.fetch(apiRequest("/api/support", requestOptions), env),
    await worker.fetch(apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/support", requestOptions), env),
  ];

  for (const response of responses) {
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, "rate_limit_exceeded");
  }
  assert.deepEqual(keys, ["ip:203.0.113.8", "ip:203.0.113.8"]);
  assert.equal(upstreamCalls, 0);
});

test("support creation fails closed when its limiter binding is unavailable", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Support must not be accepted without its rate limiter.");
  });
  const response = await worker.fetch(apiRequest("/api/support", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { category: "account", message: "Please help" },
  }), makeSupportEnabledTestEnv({ SUPPORT_RATE_LIMITER: undefined }));

  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "rate_limit_unavailable");
  assert.equal(upstreamCalls, 0);
});

test("GET /api/rates reports the known schedule and includes the approved stop price", async (t) => {
  installFetchMock(t, async (input) => {
    assert.fail(`Unexpected request other than the legacy pricing RPC fallback: ${input}`);
  });
  const response = await worker.fetch(
    apiRequest("/api/rates"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload, {
    currency: "USD",
    provisional: true,
    rates: {
      baseFare: 3,
      perMile: 1,
      perMinute: 0.1,
      minimumFare: 5,
      bookingFee: 1,
      stopFeePerStop: 2,
      stopWaitPerMinute: 0.3,
    },
  });
  const pricedStopResponse = await worker.fetch(
    apiRequest("/api/rates"),
    makeEnv({ STOP_FEE_CENTS: "275", SUPABASE_URL: "" }),
  );
  const pricedStopPayload = await pricedStopResponse.json();
  assert.equal(pricedStopPayload.rates.stopFeePerStop, 2.75);
});

test("customer directory, favorites, and driver profile APIs return only agreed public fields", async (t) => {
  const driverId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ path: url.pathname, method, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/list_customer_drivers") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_pickup_at: pickupAt });
      return jsonResponse({ drivers: [{
        id: driverId, displayName: "Taylor", available: true, isFavorite: true, favoritePosition: 1,
        hometown: "Cincinnati, Ohio", languages: ["English"], vehicle: { make: "Honda", model: "Accord", color: "Blue" },
        drivingStory: "Saving for nursing school.", hasPhoto: true, rating: { average: 0, count: 0 },
      }] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_customer_favorites") {
      return jsonResponse({ driverIds: [driverId] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/set_customer_favorites") {
      assert.deepEqual(JSON.parse(init.body), { p_driver_ids: [driverId] });
      return jsonResponse({ driverIds: [driverId] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_directory_profile") {
      return jsonResponse({ profile: {
        visible: false, displayName: null, hometown: null, languages: [],
        vehicle: { make: null, model: null, color: null }, drivingStory: null,
        licensePlate: null, photoAvailable: false,
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_driver_directory_profile") {
      assert.deepEqual(JSON.parse(init.body), {
        p_visible: true, p_display_name: "Taylor", p_hometown: "Cincinnati, Ohio", p_languages: ["English"],
        p_vehicle_make: "Honda", p_vehicle_model: "Accord", p_vehicle_color: "Blue",
        p_driving_story: "Saving for nursing school.", p_license_plate: "ABC1234",
      });
      return jsonResponse({ profile: {
        visible: true, displayName: "Taylor", hometown: "Cincinnati, Ohio", languages: ["English"],
        vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: "Saving for nursing school.",
        licensePlate: "ABC1234", photoAvailable: false,
      } });
    }
    assert.fail(`Unexpected request: ${method} ${url.href}`);
  });
  const pickupAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const drivers = await worker.fetch(apiRequest(`/api/customer/drivers?pickupAt=${encodeURIComponent(pickupAt)}`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv({ DRIVER_PROFILES_ENABLED: "true" }));
  const driverPayload = await drivers.json();
  assert.deepEqual(driverPayload, {
    drivers: [{ id: driverId, displayName: "Taylor", available: true, isFavorite: true, favoritePosition: 1,
      hometown: "Cincinnati, Ohio", languages: ["English"], vehicle: { make: "Honda", model: "Accord", color: "Blue" },
      drivingStory: "Saving for nursing school.", hasPhoto: true, rating: { average: 0, count: 0 } }],
  });
  const driverProfilesEnv = makeEnv({ DRIVER_PROFILES_ENABLED: "true" });
  const favorites = await worker.fetch(apiRequest("/api/customer/favorites", { headers: { authorization: `Bearer ${USER_TOKEN}` } }), driverProfilesEnv);
  assert.deepEqual(await favorites.json(), { driverIds: [driverId] });
  const savedFavorites = await worker.fetch(apiRequest("/api/customer/favorites", {
    method: "PUT", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { driverIds: [driverId] },
  }), driverProfilesEnv);
  assert.deepEqual(await savedFavorites.json(), { driverIds: [driverId] });
  const directoryProfile = await worker.fetch(apiRequest("/api/driver/directory-profile", { headers: { authorization: `Bearer ${USER_TOKEN}` } }), driverProfilesEnv);
  assert.deepEqual(await directoryProfile.json(), { profile: {
    visible: false, displayName: null, hometown: null, languages: [], vehicle: { make: null, model: null, color: null },
    drivingStory: null, licensePlate: null, photoAvailable: false,
  } });
  const updatedProfile = await worker.fetch(apiRequest("/api/driver/directory-profile", {
    method: "PATCH", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: {
      visible: true, displayName: "Taylor", hometown: "Cincinnati, Ohio", languages: ["English"],
      vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: "Saving for nursing school.", licensePlate: "abc1234",
    },
  }), driverProfilesEnv);
  assert.deepEqual(await updatedProfile.json(), { profile: {
    visible: true, displayName: "Taylor", hometown: "Cincinnati, Ohio", languages: ["English"],
    vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: "Saving for nursing school.",
    licensePlate: "ABC1234", photoAvailable: false,
  } });

  assert.equal(calls.filter(({ path }) => path === "/rest/v1/rpc/list_customer_drivers").length, 1);
  assert.equal(JSON.stringify(driverPayload).includes("phone"), false);
  assert.equal(JSON.stringify(driverPayload).includes("licensePlate"), false);
  assert.equal(JSON.stringify(driverPayload).includes("photoUrl"), false);
});

test("pricing admin comes from the database and rate changes version future quotes", async (t) => {
  const rates = { baseFare: 3, perMile: 2, perMinute: 0.4, minimumFare: 9, bookingFee: 1.25, stopFeePerStop: 2.5 };
  const schedule = { currency: "USD", provisional: true, pricingVersion: "sample-v7", rates };
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    calls.push({ path: url.pathname, method, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Owner", phone: "+1 555 0100", created_at: "2026-01-01T00:00:00Z" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") return jsonResponse(true);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_pricing_schedule") {
      assert.deepEqual(JSON.parse(init.body), { p_rates: rates });
      return jsonResponse(schedule);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_pricing_schedule") return jsonResponse(schedule);
    assert.fail(`Unexpected request: ${method} ${url.href}`);
  }, { handlePricingSchedule: true });

  const profileResponse = await worker.fetch(apiRequest("/api/me", { headers: { authorization: `Bearer ${USER_TOKEN}` } }), makeEnv());
  assert.equal((await profileResponse.json()).profile.pricingAdmin, true);
  const updateResponse = await worker.fetch(apiRequest("/api/admin/rates", {
    method: "PATCH", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { rates },
  }), makeEnv());
  assert.deepEqual(await updateResponse.json(), {
    currency: "USD", provisional: true,
    rates: { baseFare: 3, perMile: 2, perMinute: 0.4, minimumFare: 9, bookingFee: 1.25, stopFeePerStop: 2.5, stopWaitPerMinute: 0.3 },
  });
  const publicResponse = await worker.fetch(apiRequest("/api/rates"), makeEnv());
  assert.deepEqual((await publicResponse.json()).rates, { ...rates, stopWaitPerMinute: 0.3 });
  assert.equal(calls.filter(({ path }) => path === "/rest/v1/rpc/update_pricing_schedule").length, 1);
});

test("pricing validation accepts real cents and rejects fractional cents", async (t) => {
  const rates = {
    baseFare: 1.15,
    perMile: 0.29,
    perMinute: 0.4,
    minimumFare: 8,
    bookingFee: 1,
    stopFeePerStop: null,
  };
  let scheduledRates = { ...rates };
  let updateCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "driver" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_pricing_schedule") {
      updateCalls += 1;
      assert.deepEqual(JSON.parse(init.body), { p_rates: rates });
      return jsonResponse({
        currency: "USD",
        provisional: true,
        pricingVersion: "sample-v2",
        rates: scheduledRates,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_pricing_schedule") {
      return jsonResponse({
        currency: "USD",
        provisional: true,
        pricingVersion: "sample-v2",
        rates: scheduledRates,
      });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  }, { handlePricingSchedule: true });

  const updateResponse = await worker.fetch(apiRequest("/api/admin/rates", {
    method: "PATCH",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { rates },
  }), makeEnv());
  assert.equal(updateResponse.status, 200);
  assert.deepEqual((await updateResponse.json()).rates, { ...rates, stopWaitPerMinute: 0.3 });

  const publicResponse = await worker.fetch(apiRequest("/api/rates"), makeEnv());
  assert.equal(publicResponse.status, 200);
  assert.deepEqual((await publicResponse.json()).rates, { ...rates, stopWaitPerMinute: 0.3 });

  const fractionalUpdateResponse = await worker.fetch(apiRequest("/api/admin/rates", {
    method: "PATCH",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { rates: { ...rates, baseFare: 1.001 } },
  }), makeEnv());
  assert.equal(fractionalUpdateResponse.status, 400);
  assert.equal((await fractionalUpdateResponse.json()).error.code, "invalid_rates");
  assert.equal(updateCalls, 1);

  scheduledRates = { ...rates, baseFare: 1.001 };
  const invalidScheduleResponse = await worker.fetch(apiRequest("/api/rates"), makeEnv());
  assert.equal(invalidScheduleResponse.status, 502);
  assert.equal((await invalidScheduleResponse.json()).error.code, "pricing_invalid_response");
});

test("rate changes require the database pricing_admin field", async (t) => {
  let writes = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") return jsonResponse(false);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_pricing_schedule") writes += 1;
    assert.fail(`Non-admin accounts must not reach the rate write: ${url.href}`);
  });

  const response = await worker.fetch(apiRequest("/api/admin/rates", {
    method: "PATCH",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { rates: { baseFare: 3, perMile: 1.8, perMinute: 0.3, minimumFare: 8, bookingFee: 1, stopFeePerStop: null } },
  }), makeEnv());
  const payload = await response.json();

  assert.equal(response.status, 403);
  assert.equal(payload.error.code, "pricing_admin_required");
  assert.equal(writes, 0);
});

test("admin account search is owner-only, bounded, and returns a stable cursor", async (t) => {
  const afterCreatedAt = "2026-01-15T00:00:00.000Z";
  const afterId = "88888888-8888-4888-8888-888888888888";
  const accounts = Array.from({ length: 26 }, (_, index) => ({
    id: "77777777-7777-4777-8777-" + String(index + 1).padStart(12, "0"),
    email: "passenger-" + (index + 1) + "@example.test",
    full_name: "Passenger " + (index + 1),
    role: "passenger",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
    created_at: new Date(Date.UTC(2026, 0, 26 - index)).toISOString(),
  }));
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Owner" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_list_accounts") {
      calls.push({ method, headers, body: JSON.parse(init.body) });
      return jsonResponse(accounts);
    }
    assert.fail("Unexpected request: " + method + " " + url.href);
  });

  const path = "/api/admin/accounts?search=" + encodeURIComponent("passenger%") +
    "&afterCreatedAt=" + encodeURIComponent(afterCreatedAt) + "&afterId=" + afterId;
  const response = await worker.fetch(apiRequest(path, {
    headers: { authorization: "Bearer " + USER_TOKEN },
  }), makeEnv());
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.accounts.length, 25);
  assert.deepEqual(payload.accounts[0], {
    id: accounts[0].id,
    email: accounts[0].email,
    fullName: accounts[0].full_name,
    role: "passenger",
    emailConfirmedAt: accounts[0].email_confirmed_at,
    createdAt: accounts[0].created_at,
  });
  assert.deepEqual(payload.nextCursor, {
    createdAt: accounts[24].created_at,
    id: accounts[24].id,
  });
  assert.equal(JSON.stringify(payload).includes("phone"), false);
  assert.equal(JSON.stringify(payload).includes(SUPABASE_SECRET_KEY), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.get("apikey"), PUBLISHABLE_KEY);
  assert.equal(calls[0].headers.get("authorization"), "Bearer " + USER_TOKEN);
  assert.deepEqual(calls[0].body, {
    p_search: "passenger%",
    p_after_created_at: afterCreatedAt,
    p_after_id: afterId,
    p_limit: 26,
  });
});

test("admin account search rejects anonymous and non-owner requests", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async (input) => {
    upstreamCalls += 1;
    const url = new URL(input);
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(false);
    }
    assert.fail("A non-owner must not reach account-list RPCs: " + url.href);
  });

  const anonymousResponse = await worker.fetch(apiRequest("/api/admin/accounts"), makeEnv());
  assert.equal(anonymousResponse.status, 401);
  assert.equal((await anonymousResponse.json()).error.code, "sign_in_required");
  assert.equal(upstreamCalls, 0);

  const ownerResponse = await worker.fetch(apiRequest("/api/admin/accounts", {
    headers: { authorization: "Bearer " + USER_TOKEN },
  }), makeEnv());
  assert.equal(ownerResponse.status, 403);
  assert.equal((await ownerResponse.json()).error.code, "pricing_admin_required");
  assert.equal(upstreamCalls, 3);
});

test("admin role updates validate choices and require verified target accounts", async (t) => {
  const targetId = "22222222-2222-4222-8222-222222222222";
  const activeDriverId = "55555555-5555-4555-8555-555555555555";
  const updateCalls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Owner" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_set_account_role") {
      const body = JSON.parse(init.body);
      updateCalls.push(body);
      if (body.p_account_id === "33333333-3333-4333-8333-333333333333") {
        return jsonResponse({ code: "P0001", message: "Account email not confirmed" }, 400);
      }
      if (body.p_account_id === "44444444-4444-4444-8444-444444444444") {
        return jsonResponse({ code: "P0002", message: "Account not found" }, 400);
      }
      if (body.p_account_id === activeDriverId) {
        return jsonResponse({ code: "P0001", message: "Driver has an active ride" }, 400);
      }
      return jsonResponse([{
        id: targetId,
        email: "driver@example.test",
        full_name: "Driver Example",
        role: body.p_role,
        email_confirmed_at: "2026-01-01T00:00:00.000Z",
        created_at: "2025-12-31T00:00:00.000Z",
      }]);
    }
    assert.fail("Unexpected request: " + method + " " + url.href);
  });

  const baseHeaders = { authorization: "Bearer " + USER_TOKEN };
  const invalidRole = await worker.fetch(apiRequest("/api/admin/accounts/" + targetId + "/role", {
    method: "PATCH",
    headers: baseHeaders,
    body: { role: "both" },
  }), makeEnv());
  assert.equal(invalidRole.status, 400);
  assert.equal((await invalidRole.json()).error.code, "invalid_account_role");
  assert.equal(updateCalls.length, 0);

  const missingAttestation = await worker.fetch(apiRequest("/api/admin/accounts/" + targetId + "/role", {
    method: "PATCH",
    headers: baseHeaders,
    body: { role: "driver" },
  }), makeEnv());
  assert.equal(missingAttestation.status, 400);
  assert.equal((await missingAttestation.json()).error.code, "driver_checks_attestation_required");
  assert.equal(updateCalls.length, 0);

  const selfPromotion = await worker.fetch(apiRequest("/api/admin/accounts/" + USER_ID + "/role", {
    method: "PATCH",
    headers: baseHeaders,
    body: { role: "driver", checksAttested: true },
  }), makeEnv());
  assert.equal(selfPromotion.status, 403);
  assert.equal((await selfPromotion.json()).error.code, "driver_self_promotion_not_allowed");
  assert.equal(updateCalls.length, 0);

  const driverResponse = await worker.fetch(apiRequest("/api/admin/accounts/" + targetId + "/role", {
    method: "PATCH",
    headers: baseHeaders,
    body: { role: "driver", checksAttested: true },
  }), makeEnv());
  assert.equal(driverResponse.status, 200);
  assert.deepEqual((await driverResponse.json()).account, {
    id: targetId,
    email: "driver@example.test",
    fullName: "Driver Example",
    role: "driver",
    emailConfirmedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2025-12-31T00:00:00.000Z",
  });

  const unconfirmedResponse = await worker.fetch(apiRequest(
    "/api/admin/accounts/33333333-3333-4333-8333-333333333333/role",
    { method: "PATCH", headers: baseHeaders, body: { role: "driver", checksAttested: true } },
  ), makeEnv());
  assert.equal(unconfirmedResponse.status, 409);
  assert.equal((await unconfirmedResponse.json()).error.code, "account_email_unconfirmed");

  const missingResponse = await worker.fetch(apiRequest(
    "/api/admin/accounts/44444444-4444-4444-8444-444444444444/role",
    { method: "PATCH", headers: baseHeaders, body: { role: "driver", checksAttested: true } },
  ), makeEnv());
  assert.equal(missingResponse.status, 404);
  assert.equal((await missingResponse.json()).error.code, "account_not_found");
  const activeRideResponse = await worker.fetch(apiRequest("/api/admin/accounts/" + activeDriverId + "/role", {
    method: "PATCH",
    headers: baseHeaders,
    body: { role: "passenger" },
  }), makeEnv());
  assert.equal(activeRideResponse.status, 409);
  assert.equal((await activeRideResponse.json()).error.code, "driver_has_active_ride");
  assert.deepEqual(updateCalls, [
    { p_account_id: targetId, p_role: "driver", p_checks_attested: true },
    { p_account_id: "33333333-3333-4333-8333-333333333333", p_role: "driver", p_checks_attested: true },
    { p_account_id: "44444444-4444-4444-8444-444444444444", p_role: "driver", p_checks_attested: true },
    { p_account_id: activeDriverId, p_role: "passenger", p_checks_attested: false },
  ]);
});

test("API requests reject a mismatched origin before doing upstream work", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("The mocked fetch should not run for a cross-origin request.");
  });

  const request = new Request(`${APP_ORIGIN}/api/config`, {
    headers: { origin: "https://another-site.example" },
  });
  const response = await worker.fetch(request, makeEnv());
  const payload = await response.json();

  assert.equal(response.status, 403);
  assert.equal(payload.error.code, "origin_not_allowed");
  assert.equal(upstreamCalls, 0);
});

test("protected API routes reject missing authentication without contacting services", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Unauthenticated requests must not reach an upstream service.");
  });

  const response = await worker.fetch(apiRequest("/api/me"), makeEnv());
  const payload = await response.json();

  assert.equal(response.status, 401);
  assert.equal(payload.error.code, "sign_in_required");
  assert.equal(upstreamCalls, 0);
});

test("PATCH /api/me rejects malformed phone numbers before the profile update", async (t) => {
  const invalidPhones = [
    undefined,
    "123-45",
    "1234567890123456",
    "000 0000",
    "++15555550100",
    "555+5550100",
    "+ 15555550100",
    "555 (555-0100",
    "555)555-0100",
    "(555)(555)0100",
    "((555))5550100",
    "(555-0100)",
    "555-555-0100 ext 2",
  ];
  let authCalls = 0;
  let profileWrites = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      authCalls += 1;
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") profileWrites += 1;
    assert.fail(`Invalid phone input must not be written to the profile: ${url.pathname} ${init.method || "GET"}`);
  });

  for (const phone of invalidPhones) {
    const body = { fullName: "Passenger Example" };
    if (phone !== undefined) body.phone = phone;
    const response = await worker.fetch(apiRequest("/api/me", {
      method: "PATCH",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body,
    }), makeEnv());
    const payload = await response.json();

    assert.equal(response.status, 400, JSON.stringify(payload));
    assert.equal(payload.error.code, "invalid_phone");
  }
  assert.equal(authCalls, invalidPhones.length);
  assert.equal(profileWrites, 0);
});

test("PATCH /api/me accepts formatted phone numbers and preserves the trimmed formatting", async (t) => {
  const receivedPhones = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles" && method === "PATCH") {
      const profile = JSON.parse(init.body);
      receivedPhones.push(profile.phone);
      return jsonResponse([{
        id: USER_ID,
        role: "passenger",
        full_name: profile.full_name,
        phone: profile.phone,
        created_at: "2026-01-01T00:00:00.000Z",
      }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(false);
    }
    assert.fail(`Unexpected profile update request: ${method} ${url.href}`);
  });

  const inputs = [
    { phone: "  +1 (555) 555-0100  ", expected: "+1 (555) 555-0100" },
    { phone: "555.555.0100", expected: "555.555.0100" },
    { phone: "555-0101", expected: "555-0101" },
  ];
  for (const { phone, expected } of inputs) {
    const response = await worker.fetch(apiRequest("/api/me", {
      method: "PATCH",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { fullName: "Passenger Example", phone },
    }), makeEnv());
    const payload = await response.json();

    assert.equal(response.status, 200, JSON.stringify(payload));
    assert.equal(payload.profile.phone, expected);
  }
  assert.deepEqual(receivedPhones, inputs.map(({ expected }) => expected));
});

test("booking mutations fail closed before authentication or upstream calls", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Disabled booking mutations must not reach an upstream service.");
  });

  const requests = [
    { request: () => apiRequest("/api/bookings", { method: "POST", body: {} }), code: "booking_not_enabled", status: 503 },
    { request: () => apiRequest("/api/recurring-bookings", { method: "POST", body: {} }), code: "weekly_bookings_not_enabled", status: 503 },
    { request: () => apiRequest("/api/driver-response", { method: "POST", body: {} }), code: "booking_not_enabled", status: 503 },
    { request: () => apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/payment-received", { method: "POST", body: {} }), code: "card_payment_only", status: 410 },
  ];
  const disabledEnvironments = [
    makeEnv(),
    makeEnv({ BOOKING_ENABLED: "false" }),
    makeEnv({ BOOKING_ENABLED: "TRUE" }),
    makeEnv({ BOOKING_ENABLED: true }),
  ];

  for (const env of disabledEnvironments) {
    for (const { request: createRequest, code, status } of requests) {
      const response = await worker.fetch(createRequest(), env);
      const payload = await response.json();
      assert.equal(response.status, status);
      assert.equal(payload.error.code, code);
    }
  }
  assert.equal(upstreamCalls, 0);
});

test("route quotes use provider metrics and server rates, then store the trusted snapshot", async (t) => {
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });

    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      assert.equal(method, "GET");
      assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }

    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      assert.equal(method, "GET");
      assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse([{
        id: USER_ID,
        role: "passenger",
        full_name: "Passenger Example",
        phone: "+1 555 0100",
      }]);
    }

    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_pricing_schedule") {
      assert.equal(method, "POST");
      assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
      return jsonResponse({
        currency: "USD",
        provisional: true,
        pricingVersion: "sample-v4",
        rates: { baseFare: 3, perMile: 1.8, perMinute: 0.3, minimumFare: 8, bookingFee: 1, stopFeePerStop: null },
      });
    }

    if (url.hostname === "places.googleapis.com") {
      assert.equal(method, "GET");
      assert.equal(headers.get("X-Goog-Api-Key"), GOOGLE_MAPS_API_KEY);
      assert.equal(headers.has("authorization"), false);
      const placeId = url.pathname.split("/").at(-1);
      return placeId === "pickup_place_001"
        ? googlePlaceDetailsResponse({ address: "Canonical Pickup, Cincinnati", latitude: 39.1, longitude: -84.5 })
        : googlePlaceDetailsResponse({ address: "Canonical Destination, Cincinnati", latitude: 39.2, longitude: -84.4 });
    }

    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      assert.equal(method, "POST");
      assert.equal(headers.get("X-Goog-Api-Key"), GOOGLE_MAPS_API_KEY);
      assert.equal(headers.has("authorization"), false);
      const routeBody = JSON.parse(init.body);
      assert.deepEqual(routeBody.origin, { placeId: "pickup_place_001" });
      assert.deepEqual(routeBody.destination, { placeId: "destination_place_002" });
      return googleRouteResponse(16_093.44, 1_200, [[-84.5, 39.1], [-84.45, 39.15], [-84.4, 39.2]]);
    }

    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/ride_quotes") {
      assert.equal(method, "POST");
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(headers.has("authorization"), false);
      return new Response(null, { status: 201 });
    }

    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  }, { handlePricingSchedule: true });

  const request = apiRequest("/api/route-quote", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: {
      pickup: {
        placeId: "gp_pickup_place_001",
        label: "Client supplied fake pickup",
        lat: 1,
        lon: 2,
      },
      destination: {
        placeId: "gp_destination_place_002",
        label: "Client supplied fake destination",
        lat: 3,
        lon: 4,
      },
      pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      passengerCount: 2,
      distanceMiles: 0.1,
      durationMinutes: 1,
      fare: 0,
    },
  });

  const response = await worker.fetch(request, makeBookingEnabledTestEnv());
  const payload = await response.json();
  const quoteInsert = calls.find((call) => call.url.pathname === "/rest/v1/ride_quotes");
  const storedQuote = JSON.parse(quoteInsert.body);

  assert.equal(response.status, 201);
  assert.ok(Math.abs(payload.quote.route.distanceMiles - 16093 / 1609.344) < 1e-9);
  assert.equal(payload.quote.route.durationMinutes, 20);
  assert.deepEqual(payload.quote.route.geometry, {
    type: "LineString",
    coordinates: [[-84.5, 39.1], [-84.45, 39.15], [-84.4, 39.2]],
  });
  assert.deepEqual(payload.quote.fare, {
    baseFare: 3,
    distanceCharge: 18,
    durationCharge: 6,
    minimumAdjustment: 0,
    bookingFee: 1,
    stopCount: 0,
    stopCharge: 0,
    knownSubtotal: 28,
    bookable: true,
    total: 28,
  });
  assert.equal(payload.quote.bookingEligible, true);
  assert.equal(storedQuote.passenger_id, USER_ID);
  assert.equal(storedQuote.pickup_label, "Canonical Pickup, Cincinnati");
  assert.equal(storedQuote.destination_label, "Canonical Destination, Cincinnati");
  assert.equal(storedQuote.fare_total_cents, 2_800);
  assert.ok(Math.abs(storedQuote.distance_miles - 16093 / 1609.344) < 1e-9);
  assert.equal(storedQuote.duration_minutes, 20);
  assert.equal(storedQuote.provisional, true);
  assert.equal(storedQuote.pricing_version, "sample-v4");
  assert.equal(storedQuote.route_geometry.type, "LineString");
  assert.equal(calls.filter((call) => call.url.hostname === "places.googleapis.com" || call.url.hostname === "routes.googleapis.com").length, 3);
  assert.equal(calls.filter((call) => call.url.pathname === "/rest/v1/ride_quotes").length, 1);
});

test("driver profiles can get authenticated route estimates while booking is disabled", async (t) => {
  const calls = [];
  let quoteWrites = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    calls.push({ url, method });

    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "driver" }]);
    }
    if (url.hostname === "places.googleapis.com") {
      const pickup = url.pathname.endsWith("disabled_pickup_001");
      return googlePlaceDetailsResponse({
        address: pickup ? "Pickup, Cincinnati" : "Destination, Cincinnati",
        latitude: pickup ? 39.1 : 39.2,
        longitude: pickup ? -84.5 : -84.4,
      });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      return googleRouteResponse(16_093.44, 1_200, [[-84.5, 39.1], [-84.4, 39.2]]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/ride_quotes") {
      quoteWrites += 1;
      assert.fail("A disabled booking feature must not persist route quotes.");
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {
        pickup: { placeId: "gp_disabled_pickup_001" },
        destination: { placeId: "gp_disabled_destination_002" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv({ BOOKING_ENABLED: "false" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.quote.id, null);
  assert.equal(payload.quote.expiresAt, null);
  assert.equal(payload.quote.bookingEligible, false);
  assert.equal(payload.quote.fare.bookable, true);
  assert.equal(quoteWrites, 0);
  assert.equal(calls.filter(({ url }) => url.hostname === "places.googleapis.com" || url.hostname === "routes.googleapis.com").length, 3);
});

test("anonymous route estimates work without Supabase and never persist a quote", async (t) => {
  const calls = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    calls.push(url);
    if (url.hostname === "places.googleapis.com") {
      const pickup = url.pathname.endsWith("guest_pickup_001");
      return googlePlaceDetailsResponse({
        address: pickup ? "Guest pickup, Cincinnati" : "Guest destination, Cincinnati",
        latitude: pickup ? 39.1 : 39.2,
        longitude: pickup ? -84.5 : -84.4,
      });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      return googleRouteResponse(1_609.344, 60, [[-84.5, 39.1], [-84.4, 39.2]]);
    }
    assert.fail(`Anonymous estimates must not call Supabase: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      body: {
        pickup: { placeId: "gp_guest_pickup_001" },
        destination: { placeId: "gp_guest_destination_002" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.quote.id, null);
  assert.equal(payload.quote.expiresAt, null);
  assert.equal(payload.quote.bookingEligible, false);
  assert.equal(payload.quote.fare.bookable, true);
  assert.equal(payload.quote.fare.total, 6);
  assert.equal(calls.length, 3);
  assert.equal(calls.some((url) => url.origin === SUPABASE_URL), false);
});

test("route quotes retry with coordinates when Google Routes returns no route for place IDs", async (t) => {
  const calls = [];
  let storedQuote;
  let routeCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });

    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Passenger Example", phone: "+1 555 0100" }]);
    }
    if (url.hostname === "places.googleapis.com") {
      const airport = url.pathname.endsWith("cvg_airport_place_001");
      return googlePlaceDetailsResponse(airport
        ? { address: "Cincinnati/Northern Kentucky International Airport, Hebron, KY", latitude: 39.0499064, longitude: -84.6651575, state: "KY" }
        : { address: "Cincinnati Union Terminal, Cincinnati, OH", latitude: 39.1099541, longitude: -84.5374729 });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      routeCalls += 1;
      const routeBody = JSON.parse(init.body);
      if (routeCalls === 1) {
        assert.deepEqual(routeBody.origin, { placeId: "cvg_airport_place_001" });
        assert.deepEqual(routeBody.destination, { placeId: "union_terminal_place_002" });
        return jsonResponse({ routes: [] });
      }
      assert.equal(routeCalls, 2);
      assert.deepEqual(routeBody.origin, { location: { latLng: { latitude: 39.0499064, longitude: -84.6651575 } } });
      assert.deepEqual(routeBody.destination, { location: { latLng: { latitude: 39.1099541, longitude: -84.5374729 } } });
      return googleRouteResponse(8_046.72, 600, [[-84.6651575, 39.0499064], [-84.5374729, 39.1099541]]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/ride_quotes") {
      assert.equal(method, "POST");
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      storedQuote = JSON.parse(init.body);
      return new Response(null, { status: 201 });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {
        pickup: { placeId: "gp_cvg_airport_place_001" },
        destination: { placeId: "gp_union_terminal_place_002" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeBookingEnabledTestEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 201);
  assert.equal(payload.quote.bookingEligible, true);
  assert.ok(Math.abs(payload.quote.route.distanceMiles - 8047 / 1609.344) < 1e-9);
  assert.equal(storedQuote.pickup_latitude, 39.0499064);
  assert.equal(storedQuote.pickup_longitude, -84.6651575);
  assert.equal(storedQuote.destination_latitude, 39.1099541);
  assert.equal(storedQuote.destination_longitude, -84.5374729);
  assert.equal(calls.filter(({ url }) => url.href === "https://routes.googleapis.com/directions/v2:computeRoutes").length, 2);
  assert.equal(calls.filter(({ url }) => url.hostname === "places.googleapis.com").length, 2);
});

test("route quotes do not retry coordinates when Google Routes returns an error", async (t) => {
  let routeCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.hostname === "places.googleapis.com") {
      const airport = url.pathname.endsWith("no_path_airport_001");
      return googlePlaceDetailsResponse(airport
        ? { address: "Airport, Hebron, KY", latitude: 39.0499, longitude: -84.6651, state: "KY" }
        : { address: "Cincinnati, OH", latitude: 39.1099, longitude: -84.5374 });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      routeCalls += 1;
      return jsonResponse({ error: { message: "No route could be found." } }, 400);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      body: {
        pickup: { placeId: "gp_no_path_airport_001" },
        destination: { placeId: "gp_no_path_destination_002" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 502);
  assert.equal(payload.error.code, "maps_unavailable");
  assert.equal(routeCalls, 1);
});

test("multi-stop route estimates preserve stops, flatten route legs, and include the stop fee without opening bookings", async (t) => {
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push(url);
    if (url.hostname === "places.googleapis.com") {
      const placeId = url.pathname.split("/").at(-1);
      const places = {
        guest_pickup_001: { address: "Pickup, Cincinnati", latitude: 39.1, longitude: -84.5, state: "OH" },
        middle_stop_002: { address: "Stop, Covington", latitude: 39.09, longitude: -84.51, state: "KY" },
        guest_destination_003: { address: "Destination, Lawrenceburg", latitude: 39.09, longitude: -84.86, state: "IN" },
      };
      return googlePlaceDetailsResponse(places[placeId]);
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      const routeBody = JSON.parse(init.body);
      assert.deepEqual(routeBody.origin, { placeId: "guest_pickup_001" });
      assert.deepEqual(routeBody.intermediates, [{ placeId: "middle_stop_002" }]);
      assert.deepEqual(routeBody.destination, { placeId: "guest_destination_003" });
      return googleRouteResponse(16_093.44, 1_200, [[-84.5, 39.1], [-84.51, 39.09], [-84.86, 39.09]]);
    }
    assert.fail(`Unpriced public stop estimates must not persist in Supabase: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      body: {
        pickup: { placeId: "gp_guest_pickup_001" },
        stops: [{ placeId: "gp_middle_stop_002" }],
        destination: { placeId: "gp_guest_destination_003" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.quote.stops.length, 1);
  assert.equal(payload.quote.stops[0].placeId, "gp_middle_stop_002");
  assert.equal(payload.quote.route.geometry.type, "LineString");
  assert.deepEqual(payload.quote.route.geometry.coordinates, [
    [-84.5, 39.1],
    [-84.51, 39.09],
    [-84.86, 39.09],
  ]);
  assert.equal(payload.quote.fare.stopCount, 1);
  assert.equal(payload.quote.fare.stopCharge, 2);
  assert.equal(payload.quote.fare.knownSubtotal, 16);
  assert.equal(payload.quote.fare.bookable, true);
  assert.equal(payload.quote.fare.total, 18);
  assert.equal(payload.quote.bookingEligible, false);
  assert.equal(calls.length, 4);
});

test("public address autocomplete uses Google Places without Supabase config and filters out-of-area labels", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    upstreamCalls += 1;
    const url = new URL(input);
    const headers = new Headers(init.headers);
    assert.equal(url.href, "https://places.googleapis.com/v1/places:autocomplete");
    assert.equal(init.method, "POST");
    assert.equal(headers.get("X-Goog-Api-Key"), GOOGLE_MAPS_API_KEY);
    assert.equal(headers.has("authorization"), false);
    const body = JSON.parse(init.body);
    assert.equal(body.input, "Cincinnati");
    assert.equal(body.languageCode, "en");
    assert.deepEqual(body.includedRegionCodes, ["us"]);
    assert.equal(body.locationRestriction.rectangle.low.latitude, 36);
    assert.equal(body.locationRestriction.rectangle.high.longitude, -80);
    return jsonResponse({
      suggestions: [
        { placePrediction: { placeId: "chicago12345", text: { text: "Chicago, IL, USA" } } },
        { placePrediction: { placeId: "cinci12345", text: { text: "Cincinnati, OH, USA" }, structuredFormat: { mainText: { text: "Cincinnati" }, secondaryText: { text: "OH, USA" } } } },
      ],
    });
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=Cincinnati"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions, [{ placeId: "gp_cinci12345", label: "Cincinnati, OH, USA" }]);
  assert.equal(upstreamCalls, 1);
});

test("reverse address lookup uses Google Geocoding and returns a prefixed service-area place", async (t) => {
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://maps.googleapis.com");
    assert.equal(url.pathname, "/maps/api/geocode/json");
    assert.equal(url.searchParams.get("latlng"), "39.109900,-84.537100");
    assert.equal(url.searchParams.get("language"), "en");
    assert.equal(url.searchParams.get("region"), "us");
    assert.equal(url.searchParams.get("key"), GOOGLE_MAPS_API_KEY);
    assert.equal(new Headers(init.headers).has("authorization"), false);
    return jsonResponse({
      status: "OK",
      results: [{
        place_id: "reverse_ohio_001",
        formatted_address: "1301 Western Ave, Cincinnati, OH 45203, USA",
        geometry: { location: { lat: 39.1099, lng: -84.5371 } },
        address_components: [
          { types: ["country"], short_name: "US" },
          { types: ["administrative_area_level_1"], short_name: "OH", long_name: "Ohio" },
        ],
      }],
    });
  });
  const response = await worker.fetch(apiRequest("/api/address/reverse?lat=39.1099&lon=-84.5371"), makeEnv());
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    place: {
      placeId: "gp_reverse_ohio_001",
      label: "1301 Western Ave, Cincinnati, OH 45203, USA",
      latitude: 39.1099,
      longitude: -84.5371,
    },
  });
});

test("reverse address lookup rejects bad coordinates and locations outside the service area", async (t) => {
  let calls = 0;
  installFetchMock(t, async (input) => {
    calls += 1;
    const url = new URL(input);
    assert.equal(url.hostname, "maps.googleapis.com");
    assert.equal(url.pathname, "/maps/api/geocode/json");
    return jsonResponse({
      status: "OK",
      results: [{
        place_id: "reverse_illinois_001",
        formatted_address: "233 S Wacker Dr, Chicago, IL 60606, USA",
        geometry: { location: { lat: 41.8789, lng: -87.6359 } },
        address_components: [
          { types: ["country"], short_name: "US" },
          { types: ["administrative_area_level_1"], short_name: "IL", long_name: "Illinois" },
        ],
      }],
    });
  });
  const bad = await worker.fetch(apiRequest("/api/address/reverse?lat=abc&lon=-84.5"), makeEnv());
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "invalid_location");
  assert.equal(calls, 0);
  const outside = await worker.fetch(apiRequest("/api/address/reverse?lat=41.8789&lon=-87.6359"), makeEnv());
  assert.equal(outside.status, 422);
  assert.equal((await outside.json()).error.code, "outside_service_area");
  assert.equal(calls, 1);
});

test("driver availability reads and saves normalized weekly windows through the caller token", async (t) => {
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "driver" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/driver_weekly_availability") {
      assert.equal(method, "GET");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse([
        { day_of_week: 1, start_time: "08:30:00", end_time: "12:00:00" },
        { day_of_week: 5, start_time: "13:15:00", end_time: "24:00:00" },
      ]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/set_driver_availability") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), {
        p_availability: [
          { day_of_week: 2, start_time: "09:00", end_time: "12:30" },
          { day_of_week: 6, start_time: "10:15", end_time: "24:00" },
        ],
      });
      return new Response(null, { status: 204 });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const getResponse = await worker.fetch(
    apiRequest("/api/driver/availability", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv(),
  );
  const getPayload = await getResponse.json();
  assert.equal(getResponse.status, 200);
  assert.deepEqual(getPayload, {
    availability: [
      { dayOfWeek: 1, startTime: "08:30", endTime: "12:00" },
      { dayOfWeek: 5, startTime: "13:15", endTime: "24:00" },
    ],
  });

  const saveResponse = await worker.fetch(
    apiRequest("/api/driver/availability", {
      method: "PUT",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {
        availability: [
          { dayOfWeek: 6, startTime: "10:15", endTime: "24:00" },
          { dayOfWeek: 2, startTime: "09:00", endTime: "12:30" },
        ],
      },
    }),
    makeEnv(),
  );
  const savePayload = await saveResponse.json();
  assert.equal(saveResponse.status, 200);
  assert.deepEqual(savePayload, {
    availability: [
      { dayOfWeek: 2, startTime: "09:00", endTime: "12:30" },
      { dayOfWeek: 6, startTime: "10:15", endTime: "24:00" },
    ],
  });
  assert.equal(calls.length, 6);
});

test("weekly bookings remain disabled even when one-time booking is enabled", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Disabled weekly rides must not reach Supabase or Stripe.");
  });
  const response = await worker.fetch(apiRequest("/api/recurring-bookings", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: {
      quoteId: "33333333-3333-4333-8333-333333333333",
      idempotencyKey: "44444444-4444-4444-8444-444444444444",
      weekdays: [1, 3], startDate: "2027-01-04", endDate: "2027-01-20", pickupTime: "10:30", paymentMethod: "card",
    },
  }), makeEnv({ BOOKING_ENABLED: "true", WEEKLY_BOOKINGS_ENABLED: "true" }));
  const payload = await response.json();
  assert.equal(response.status, 503);
  assert.equal(payload.error.code, "weekly_bookings_not_enabled");
  assert.equal(upstreamCalls, 0);
});

test("passengers can cancel a recurring series through the authorized RPC", async (t) => {
  const seriesId = "66666666-6666-4666-8666-666666666666";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/cancel_recurring_booking_series") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_series_id: seriesId });
      return jsonResponse({ id: seriesId, status: "cancelled", cancelled_at: "2027-01-01T15:00:00Z" });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/recurring-bookings/${seriesId}/cancel`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    series: { id: seriesId, status: "cancelled", cancelled_at: "2027-01-01T15:00:00Z" },
  });
});

test("public address, route, and map endpoints enforce their IP limiters", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Rate-limited public requests must not reach a provider.");
  });
  const keys = { address: [], route: [], map: [] };
  const blockedLimiter = (received) => ({
    limit: async ({ key }) => {
      received.push(key);
      return { success: false };
    },
  });
  const env = makeEnv({
    ADDRESS_RATE_LIMITER: blockedLimiter(keys.address),
    ROUTE_RATE_LIMITER: blockedLimiter(keys.route),
    MAP_TILE_RATE_LIMITER: blockedLimiter(keys.map),
  });
  const requests = [
    apiRequest("/api/address?q=Cincinnati", { headers: { "cf-connecting-ip": "203.0.113.8" } }),
    apiRequest("/api/route-quote", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.8" }, body: {} }),
    apiRequest("/api/map/static?lat=39.1&lng=-84.5&zoom=13&width=400&height=240", { headers: { "cf-connecting-ip": "203.0.113.8" } }),
  ];

  for (const request of requests) {
    const response = await worker.fetch(request, env);
    const payload = await response.json();
    assert.equal(response.status, 429);
    assert.equal(payload.error.code, "rate_limit_exceeded");
  }
  assert.deepEqual(keys, {
    address: ["ip:203.0.113.8"],
    route: ["ip:203.0.113.8"],
    map: ["ip:203.0.113.8"],
  });
  assert.equal(upstreamCalls, 0);
});

test("route quotes reject canonical addresses outside Ohio, Kentucky, and Indiana", async (t) => {
  let routeCalls = 0;
  let quoteWrites = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{
        id: USER_ID,
        role: "passenger",
        full_name: "Passenger Example",
        phone: "+1 555 0100",
      }]);
    }
    if (url.hostname === "places.googleapis.com") {
      const pickup = url.pathname.endsWith("outside_place_001");
      return googlePlaceDetailsResponse(pickup
        ? { address: "Chicago, IL", latitude: 41.88, longitude: -87.63, state: "IL" }
        : { address: "Cincinnati, OH", latitude: 39.2, longitude: -84.4 });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      routeCalls += 1;
      return jsonResponse({ routes: [] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/ride_quotes") {
      quoteWrites += 1;
      return new Response(null, { status: 201 });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {
        pickup: { placeId: "gp_outside_place_001" },
        destination: { placeId: "gp_inside_place_002" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 422);
  assert.equal(payload.error.code, "outside_service_area");
  assert.equal(routeCalls, 0);
  assert.equal(quoteWrites, 0);
});

test("booking creation atomically saves payment method and requested-driver dispatch", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const quoteId = "33333333-3333-4333-8333-333333333333";
  const idempotencyKey = "44444444-4444-4444-8444-444444444444";
  const requestedDriverId = "66666666-6666-4666-8666-666666666666";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/create_booking_with_dispatch") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      const { p_boarding_pin_sealed, ...bookingArgs } = JSON.parse(init.body);
      assert.deepEqual(bookingArgs, {
        p_quote_id: quoteId,
        p_idempotency_key: idempotencyKey,
        p_payment_method: "card",
        p_requested_driver_id: requestedDriverId,
        p_loyalty_bucks_cents: 0,
        p_coupon_code: null,
        p_boarding_pin_required: true,
        p_boarding_pin_token: createHmac("sha256", SUPABASE_SECRET_KEY).update("steadlane-boarding-token-v1:123456").digest("base64url"),
      });
      const sealed = Buffer.from(p_boarding_pin_sealed, "base64url");
      const key = createHmac("sha256", SUPABASE_SECRET_KEY).update("steadlane-boarding-encryption-v1").digest();
      const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
      decipher.setAAD(Buffer.from(`steadlane-boarding-v1:${USER_ID}`));
      decipher.setAuthTag(sealed.subarray(-16));
      assert.equal(Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]).toString(), "123456");
      return jsonResponse({ booking: {
        id: bookingId, passenger_id: USER_ID, status: "pending", payment_method: "card",
        payment_status: "authorization_pending", dispatch_status: "waiting",
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_terms_consent") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), {
        p_booking_id: bookingId,
        p_terms_version: "2026-12-28",
        p_ip: null,
        p_email: "passenger@example.test",
      });
      return jsonResponse({ recorded: true, firstAcceptance: true });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse([{ booking_id: bookingId, passenger_name: "Passenger Example", passenger_phone: "+1 555 0100" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: [{
        bookingId, isOwnRequest: true, requestedDriverName: "Taylor", driverName: null, dispatchEvents: [],
      }] });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  }, { handleDispatchMetadata: true });

  const response = await worker.fetch(
    apiRequest("/api/bookings", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { quoteId, idempotencyKey, paymentMethod: "card", requestedDriverId, termsAccepted: true, termsVersion: "2026-12-28", boardingPinRequired: true, boardingPin: "123456" },
    }),
    makeEnv({
      BOOKING_ENABLED: "true", STRIPE_REFUNDS_ENABLED: "true", STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY,
      STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001", STRIPE_WEBHOOK_SECRET,
    }),
  );
  const payload = await response.json();

  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.equal(payload.booking.id, bookingId);
  assert.equal(payload.booking.passenger_phone, "+1 555 0100");
  assert.equal(payload.booking.payment_method, "card");
  assert.equal(payload.booking.isOwnRequest, true);
  assert.equal(payload.booking.requestedDriverName, "Taylor");
  assert.equal(Object.hasOwn(payload.booking, "passenger_id"), false);
});

test("manual arrival-payment recording is permanently closed for cashless rides", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Manual payment marking must not reach Supabase or Stripe.");
  });
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/payment-received`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeBookingEnabledTestEnv(),
  );
  const payload = await response.json();
  assert.equal(response.status, 410);
  assert.equal(payload.error.code, "card_payment_only");
  assert.equal(upstreamCalls, 0);
});

test("pending card cancellation retries release for every stored payment attempt", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const oldAttemptId = "77777777-7777-4777-8777-777777777777";
  const currentAttemptId = "88888888-8888-4888-8888-888888888888";
  const oldPaymentIntentId = "pi_oldcancel001";
  const currentPaymentIntentId = "pi_currentcancel001";
  const checkoutSessionId = "cs_test_cancelrelease001";
  const cancelledPaymentIntents = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/cancel_booking") {
      return jsonResponse({ id: bookingId, status: "cancelled", payment_method: "card", payment_status: "cancelled" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_pending_booking_payment_releases") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      return jsonResponse({
        releases: [{
          id: "99999999-9999-4999-8999-999999999999",
          bookingId,
          claimToken: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          payments: [
            { paymentAttemptId: oldAttemptId, checkoutSessionId: null, paymentIntentId: oldPaymentIntentId },
            { paymentAttemptId: currentAttemptId, checkoutSessionId, paymentIntentId: null },
          ],
        }],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/checkout/sessions/${checkoutSessionId}`) {
      return jsonResponse({
        id: checkoutSessionId,
        url: `https://checkout.stripe.com/c/pay/${checkoutSessionId}`,
        status: "open",
        payment_status: "unpaid",
        livemode: false,
        payment_intent: currentPaymentIntentId,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/checkout/sessions/${checkoutSessionId}/expire`) {
      return jsonResponse({
        id: checkoutSessionId,
        url: null,
        status: "expired",
        payment_status: "unpaid",
        livemode: false,
        payment_intent: currentPaymentIntentId,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname.startsWith("/v1/payment_intents/")) {
      const cancelled = url.pathname.endsWith("/cancel");
      const paymentIntentId = url.pathname.split("/").at(-1) === "cancel"
        ? url.pathname.split("/").at(-2)
        : url.pathname.split("/").at(-1);
      if (cancelled) cancelledPaymentIntents.push(paymentIntentId);
      return jsonResponse({
        id: paymentIntentId,
        object: "payment_intent",
        livemode: false,
        capture_method: "manual",
        status: cancelled ? "canceled" : "requires_capture",
        currency: "usd",
        amount: 2_800,
        amount_received: 0,
        amount_capturable: cancelled ? 0 : 2_800,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/complete_booking_payment_release") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), {
        p_release_id: "99999999-9999-4999-8999-999999999999",
        p_claim_token: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      });
      return jsonResponse({ recorded: true });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(cancelledPaymentIntents, [oldPaymentIntentId, currentPaymentIntentId]);
  assert.equal(payload.booking.status, "cancelled");
});

test("a temporary Stripe release failure leaves a durable retry request", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const releaseId = "99999999-9999-4999-8999-999999999999";
  const claimToken = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let retryCalls = 0;
  let completedCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/cancel_booking") {
      return jsonResponse({ id: bookingId, status: "cancelled", payment_method: "card", payment_status: "cancelled" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_pending_booking_payment_releases") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      return jsonResponse({ releases: [{
        id: releaseId,
        bookingId,
        claimToken,
        payments: [{ paymentAttemptId: "77777777-7777-4777-8777-777777777777", checkoutSessionId: null, paymentIntentId: "pi_retry001" }],
      }] });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/payment_intents/pi_retry001") {
      return jsonResponse({ error: { message: "temporary outage" } }, 503);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/retry_booking_payment_release") {
      retryCalls += 1;
      assert.deepEqual(JSON.parse(init.body), { p_release_id: releaseId, p_claim_token: claimToken });
      return jsonResponse({ recorded: true });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/complete_booking_payment_release") {
      completedCalls += 1;
      return jsonResponse({ recorded: true });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") return jsonResponse([]);
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/cancel`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: {},
  }), makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }));
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.booking.status, "cancelled");
  assert.equal(retryCalls, 1);
  assert.equal(completedCalls, 0);
});

test("passenger ride history returns saved payment status without reading private attempts", async (t) => {
  const firstBookingId = "22222222-2222-4222-8222-222222222222";
  const secondBookingId = "33333333-3333-4333-8333-333333333333";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_pending_booking_payment_releases") {
      return jsonResponse({ releases: [] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      assert.match(url.searchParams.get("select"), /payment_status/);
      return jsonResponse([
        { id: firstBookingId, status: "assigned", payment_status: "paid" },
        { id: secondBookingId, status: "pending", payment_status: "due_on_arrival" },
      ]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([]);
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/bookings?limit=50", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.bookings.map(({ id, payment_status: status }) => ({ id, status })), [
    { id: firstBookingId, status: "paid" },
    { id: secondBookingId, status: "due_on_arrival" },
  ]);
});

test("passenger ride history marks a pending Cash App receipt as waiting for verification", async (t) => {
  const pendingBookingId = "22222222-2222-4222-8222-222222222222";
  const unpaidBookingId = "33333333-3333-4333-8333-333333333333";
  const cardBookingId = "44444444-4444-4444-8444-444444444444";
  const queueBookingId = "55555555-5555-4555-8555-555555555555";
  const rpcCalls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_pending_booking_payment_releases") {
      return jsonResponse({ releases: [] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      return jsonResponse([
        { id: pendingBookingId, status: "pending", payment_method: "cash_app", payment_status: "authorization_pending" },
        { id: unpaidBookingId, status: "pending", payment_method: "cash_app", payment_status: "authorization_pending" },
        { id: cardBookingId, status: "pending", payment_method: "card", payment_status: "authorization_pending" },
        { id: queueBookingId, status: "pending", payment_method: "cash_app", payment_status: "authorization_pending" },
      ]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      const ids = JSON.parse(init.body).p_booking_ids;
      return jsonResponse({ metadata: ids.map((bookingId) => ({
        bookingId, isOwnRequest: bookingId !== queueBookingId,
        requestedDriverName: null, driverName: null, dispatchEvents: [],
      })) });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_direct_payment_for_booking") {
      assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${USER_TOKEN}`);
      const { p_booking_id: bookingId } = JSON.parse(init.body);
      rpcCalls.push(bookingId);
      return jsonResponse({
        found: true, paymentId: bookingId === pendingBookingId ? "66666666-6666-4666-8666-666666666666" : "77777777-7777-4777-8777-777777777777",
        provider: "cash_app", status: bookingId === pendingBookingId ? "pending_verification" : "pending",
        amountCents: 1990, receiptCode: "SL-ABCDEFGHIJ",
        providerReference: bookingId === pendingBookingId ? "CA-REF-1234" : null,
        paymentLink: "https://cash.app/$steadlane", createdAt: new Date().toISOString(),
      });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  }, { handleDispatchMetadata: true });

  const response = await worker.fetch(
    apiRequest("/api/bookings?limit=50", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(rpcCalls.sort(), [pendingBookingId, unpaidBookingId].sort());
  assert.equal(payload.bookings[0].directPaymentStatus, "pending_verification");
  assert.equal(Object.hasOwn(payload.bookings[1], "directPaymentStatus"), false);
  assert.equal(Object.hasOwn(payload.bookings[2], "directPaymentStatus"), false);
  assert.equal(Object.hasOwn(payload.bookings[3], "directPaymentStatus"), false);
});

test("driver ride history marks its own customer requests without exposing profile ids", async (t) => {
  const ownBookingId = "22222222-2222-4222-8222-222222222222";
  const queueBookingId = "33333333-3333-4333-8333-333333333333";
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "driver" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      assert.equal(url.searchParams.get("select").split(",").includes("passenger_id"), false);
      return jsonResponse([
        { id: ownBookingId, status: "pending" },
        {
          id: queueBookingId, status: "pending", fare_total_cents: 1600,
          currency: "USD", distance_miles: 10, duration_minutes: 20,
        },
      ]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: [
        {
          bookingId: ownBookingId, isOwnRequest: true,
          requestedDriverName: null, driverName: null, dispatchEvents: [],
        },
        {
          bookingId: queueBookingId, isOwnRequest: false,
          requestedDriverName: null, driverName: null, dispatchEvents: [],
        },
      ] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([]);
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  }, { handleDispatchMetadata: true });

  const response = await worker.fetch(
    apiRequest("/api/bookings?limit=50", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.bookings.map(({ id, isOwnRequest }) => ({ id, isOwnRequest })), [
    { id: ownBookingId, isOwnRequest: true },
    { id: queueBookingId, isOwnRequest: false },
  ]);
  assert.equal(payload.bookings.some((booking) => Object.hasOwn(booking, "passenger_id")), false);
  const offerBase = payload.bookings[1].offerBase;
  assert.equal(offerBase.currency, "USD");
  assert.equal(offerBase.fareCents, 1600);
  assert.equal(offerBase.bookingFeeCents, 100);
  assert.equal(offerBase.stripeFeeCents, 76);
  assert.equal(offerBase.feesCents, 176);
  assert.equal(offerBase.pickupFeeCents, 0);
  assert.equal(offerBase.pickupFeeApproved, false);
  assert.equal(offerBase.trip.payCents, 1424);
  assert.equal(offerBase.total.payCents, 1424);
  assert.equal(offerBase.total.payPerMileCents, 142);
  assert.equal(offerBase.total.payPerHourCents, 4272);
});

test("driver ride history computes offerBase from the discounted amount due", async (t) => {
  const ownBookingId = "22222222-2222-4222-8222-222222222222";
  const queueBookingId = "33333333-3333-4333-8333-333333333333";
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "driver" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      assert.equal(url.searchParams.get("select").split(",").includes("amount_due_cents"), true);
      return jsonResponse([
        { id: ownBookingId, status: "pending" },
        {
          id: queueBookingId, status: "pending", fare_total_cents: 2000, amount_due_cents: 1100,
          loyalty_discount_cents: 900, currency: "USD", distance_miles: 10, duration_minutes: 20,
        },
      ]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: [
        { bookingId: ownBookingId, isOwnRequest: true, requestedDriverName: null, driverName: null, dispatchEvents: [] },
        { bookingId: queueBookingId, isOwnRequest: false, requestedDriverName: null, driverName: null, dispatchEvents: [] },
      ] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([]);
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  }, { handleDispatchMetadata: true });

  const response = await worker.fetch(
    apiRequest("/api/bookings?limit=50", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  const offerBase = payload.bookings[1].offerBase;
  assert.equal(offerBase.fareCents, 1100);
  assert.equal(offerBase.bookingFeeCents, 100);
  assert.equal(offerBase.stripeFeeCents, 62);
  assert.equal(offerBase.feesCents, 162);
  assert.equal(offerBase.trip.payCents, 938);
  assert.equal(offerBase.total.payCents, 938);
});

test("ride history works before the payment migration and does not query payment attempts", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      return jsonResponse([{ id: bookingId, status: "assigned" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      return jsonResponse([]);
    }
    assert.fail(`Payment attempts must not be queried while the feature is disabled: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/bookings", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.bookings[0].id, bookingId);
});

test("legacy hosted Checkout stays closed and does not contact Stripe or Supabase", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("The retired hosted Checkout route must stay closed.");
  });
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: {},
  }), makeEnv({ BOOKING_ENABLED: "true", STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }));
  const payload = await response.json();
  assert.equal(response.status, 410);
  assert.equal(payload.error.code, "native_checkout_required");
  assert.equal(Object.hasOwn(payload, "url"), false);
  assert.equal(upstreamCalls, 0);
});

test("booking PaymentIntent is in test mode by default, card-only, and persisted before it is returned", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const attemptId = "77777777-7777-4777-8777-777777777777";
  const paymentIntentId = "pi_steadlaneauth001";
  const clientSecret = `${paymentIntentId}_secret_testsecret001`;
  const publishableKey = "pk_test_steadlane_test_worker_publishable_key_001";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings" && method === "GET") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.equal(url.searchParams.get("select"), "pickup_label,destination_label,pickup_at");
      assert.equal(url.searchParams.get("id"), `eq.${bookingId}`);
      return jsonResponse([{ pickup_label: "Findlay Market", destination_label: "CVG", pickup_at: "2026-12-31T18:00:00.000Z" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_payment_intent") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({
        payment_attempt_id: attemptId, payment_status: "pending", amount_cents: 2_800, currency: "usd",
        booking_status: "pending", payment_intent_id: null, stale_payments: [],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/payment_intents") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${STRIPE_SECRET_KEY}`);
      assert.equal(headers.get("idempotency-key"), `steadlane-ride-${attemptId}`);
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("amount"), "2800");
      assert.equal(form.get("currency"), "usd");
      assert.equal(form.get("capture_method"), "manual");
      assert.equal(form.get("automatic_payment_methods[enabled]"), "true");
      assert.equal(form.get("automatic_payment_methods[allow_redirects]"), "never");
      assert.equal(form.has("payment_method_types[0]"), false);
      assert.equal(form.get("metadata[steadlane_booking_id]"), bookingId);
      assert.equal(form.get("description"), "Steadlane ride: Findlay Market to CVG");
      assert.equal(form.get("statement_descriptor_suffix"), "RIDE");
      assert.equal(form.get("metadata[steadlane_user_id]"), USER_ID);
      assert.equal(form.get("metadata[steadlane_rider_email]"), "passenger@example.test");
      assert.equal(form.get("metadata[steadlane_pickup_at]"), "2026-12-31T18:00:00.000Z");
      assert.equal(form.has("metadata[steadlane_rider_ip]"), false);
      return jsonResponse({ id: paymentIntentId, client_secret: clientSecret, livemode: false, currency: "usd", amount: 2_800, capture_method: "manual", status: "requires_payment_method" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_payment_intent") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_payment_attempt_id: attemptId, p_booking_id: bookingId, p_payment_intent_id: paymentIntentId });
      return jsonResponse({ recorded: true });
    }
    assert.fail(`Unexpected request: ${method} ${url.href}`);
  });
  const env = makeEnv({
    BOOKING_ENABLED: "true", STRIPE_REFUNDS_ENABLED: "true", STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: publishableKey, STRIPE_WEBHOOK_SECRET,
  });
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: {},
  }), env);
  const payload = await response.json();
  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.deepEqual(payload, { payment: {
    paymentIntentId, clientSecret, publishableKey, amountCents: 2_800, currency: "usd", testMode: true,
  } });
  assert.equal(calls.some(({ url }) => url.pathname.includes("checkout")), false);
  assert.equal(calls.some(({ url }) => url.pathname === "/rest/v1/rpc/create_booking_with_dispatch"), false);
});

test("card authorization failures do not expose Stripe error details to clients", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const attemptId = "77777777-7777-4777-8777-777777777777";
  let failedMarked = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      return jsonResponse([{ pickup_label: "Findlay Market", destination_label: "CVG", pickup_at: "2026-12-31T18:00:00.000Z" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_payment_intent") {
      return jsonResponse({
        payment_attempt_id: attemptId, payment_status: "pending", amount_cents: 2_800, currency: "usd",
        booking_status: "pending", payment_intent_id: null, stale_payments: [],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/payment_intents") {
      return jsonResponse({
        error: { type: "invalid_request_error", code: "parameter_unknown", param: "amount", message: "private upstream diagnostic" },
      }, 400);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/fail_booking_payment_intent_creation") {
      failedMarked += 1;
      return jsonResponse({ ok: true });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: {},
  }), makeBookingEnabledTestEnv());
  const payload = await response.json();
  assert.equal(response.status, 502);
  assert.equal(payload.error.code, "stripe_unavailable");
  assert.equal(payload.error.message, "Card authorization could not be prepared. Try again shortly.");
  assert.equal(JSON.stringify(payload).includes("parameter_unknown"), false);
  assert.equal(JSON.stringify(payload).includes("private upstream diagnostic"), false);
  assert.equal(failedMarked, 1);
});

test("live Stripe credentials in test mode and client-supplied payment amounts fail closed", async (t) => {
  let databaseRpcCalls = 0;
  let stripeCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.pathname.includes("/rpc/")) databaseRpcCalls += 1;
    if (url.origin === "https://api.stripe.com") stripeCalls += 1;
    throw new Error(`Unexpected request: ${url.href}`);
  });
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const liveResponse = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: {},
  }), makeEnv({
    BOOKING_ENABLED: "true", STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: "sk_live_not_for_tests",
    STRIPE_PUBLISHABLE_KEY: "pk_live_not_for_tests", STRIPE_WEBHOOK_SECRET,
  }));
  assert.equal(liveResponse.status, 503);
  assert.equal((await liveResponse.json()).error.code, "booking_not_enabled");
  assert.equal(databaseRpcCalls, 0);
  assert.equal(stripeCalls, 0);
});

test("tip checkout stays closed when tips gate is off", async (t) => {
  let externalCalls = 0;
  installFetchMock(t, async () => {
    externalCalls += 1;
    assert.fail("Disabled tip checkout must not contact Auth, Supabase, or Stripe.");
  });
  const response = await worker.fetch(apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/tip-payment-intent", {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { amountCents: 2_500 },
  }), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true", STRIPE_TIPS_ENABLED: "false", STRIPE_TIP_SETTLEMENT_ENABLED: "false",
    STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET,
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "tips_not_enabled");
  assert.equal(externalCalls, 0);
});

test("post-completion tips create only test-mode PaymentIntents within the engineering ceiling", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const tipId = "88888888-8888-4888-8888-888888888888";
  const attemptId = "99999999-9999-4999-8999-999999999999";
  const paymentIntentId = "pi_steadlanetip001";
  const clientSecret = `${paymentIntentId}_secret_testtip001`;
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const method = (init.method || "GET").toUpperCase();
    calls.push({ url, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_tip_payment") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_amount_cents: 2_500 });
      return jsonResponse({ tipId, paymentAttemptId: attemptId, paymentIntentId: null, amountCents: 2_500, currency: "usd", status: "pending" });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/payment_intents") {
      const form = new URLSearchParams(init.body);
      assert.equal(headers.get("idempotency-key"), `steadlane-tip-${attemptId}`);
      assert.equal(form.get("amount"), "2500");
      assert.equal(form.get("capture_method"), "automatic");
      assert.equal(form.get("automatic_payment_methods[enabled]"), "true");
      assert.equal(form.get("automatic_payment_methods[allow_redirects]"), "never");
      assert.equal(form.has("payment_method_types[0]"), false);
      assert.equal(form.has("application_fee_amount"), false);
      return jsonResponse({ id: paymentIntentId, client_secret: clientSecret, livemode: false, currency: "usd", amount: 2_500, capture_method: "automatic", status: "requires_payment_method" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_ride_tip_payment_intent") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_tip_id: tipId, p_attempt_id: attemptId, p_payment_intent_id: paymentIntentId });
      return jsonResponse({ recorded: true });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true", STRIPE_TIPS_ENABLED: "true", STRIPE_TIP_SETTLEMENT_ENABLED: "true", STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: "pk_test_steadlane_test_worker_publishable_key_001", STRIPE_WEBHOOK_SECRET,
  });
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/tip-payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { amountCents: 2_500 },
  }), env);
  const payload = await response.json();
  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.deepEqual(payload.payment, {
    paymentIntentId, clientSecret, publishableKey: "pk_test_steadlane_test_worker_publishable_key_001",
    amountCents: 2_500, currency: "usd", testMode: true, tipId,
  });
  const beforeLimitCalls = calls.length;
  const capped = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/tip-payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { amountCents: 10_001 },
  }), env);
  assert.equal(capped.status, 400);
  assert.equal((await capped.json()).error.code, "invalid_tip");
  assert.equal(calls.length, beforeLimitCalls + 1); // Auth only; no tip or Stripe call.
});

test("retrying a failed tip reuses its saved PaymentIntent instead of creating another", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const tipId = "88888888-8888-4888-8888-888888888888";
  const attemptId = "99999999-9999-4999-8999-999999999999";
  const paymentIntentId = "pi_steadlanetipretry001";
  const clientSecret = `${paymentIntentId}_secret_retry001`;
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_tip_payment") {
      return jsonResponse({
        tipId,
        paymentAttemptId: attemptId,
        paymentIntentId,
        amountCents: 2_500,
        currency: "usd",
        status: "pending",
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${paymentIntentId}`) {
      assert.equal((init.method || "GET").toUpperCase(), "GET");
      return jsonResponse({
        id: paymentIntentId,
        client_secret: clientSecret,
        livemode: false,
        currency: "usd",
        amount: 2_500,
        capture_method: "automatic",
        status: "requires_payment_method",
      });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/tip-payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { amountCents: 2_500 },
  }), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_TIPS_ENABLED: "true",
    STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_WEBHOOK_SECRET,
  }));
  const payload = await response.json();
  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.equal(payload.payment.paymentIntentId, paymentIntentId);
  assert.equal(payload.payment.clientSecret, clientSecret);
  assert.equal(calls.filter(({ url, init }) => url.origin === "https://api.stripe.com" && url.pathname === "/v1/payment_intents" && (init.method || "GET").toUpperCase() === "POST").length, 0);
});

test("tip checkout gives a clear conflict when the assigned driver is not payout-ready", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  let stripeCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_tip_payment") {
      return jsonResponse({
        code: "P0001",
        message: "The assigned driver payout account is not ready to receive tips",
      }, 400);
    }
    if (url.origin === "https://api.stripe.com") stripeCalls += 1;
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/tip-payment-intent`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { amountCents: 500 },
  }), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_TIPS_ENABLED: "true",
    STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_WEBHOOK_SECRET,
  }));
  const payload = await response.json();
  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "driver_payout_not_ready");
  assert.match(payload.error.message, /not ready to receive tips/);
  assert.equal(stripeCalls, 0);
});

test("tip webhook queues settlement and the scheduled worker transfers only a claimed test-mode tip", async (t) => {
  const tipId = "88888888-8888-4888-8888-888888888888";
  const attemptId = "99999999-9999-4999-8999-999999999999";
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const claimToken = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const connectedAccountId = "acct_steadlane001";
  const paymentIntentId = "pi_steadlanetip001";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const body = url.origin === SUPABASE_URL && init.body ? JSON.parse(init.body) : null;
    calls.push({ url, headers, body, init });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/apply_ride_tip_stripe_event") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(body.p_event_type, "payment_intent.succeeded");
      assert.equal(body.p_payment_intent_id, paymentIntentId);
      return jsonResponse({ duplicate: false, queuedForSettlement: true, tipId, paymentAttemptId: attemptId, bookingId });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_pending_ride_tip_transfers") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(body, { p_limit: 10 });
      return jsonResponse({
        settlementEnabled: true,
        claims: [{ paymentAttemptId: attemptId, bookingId, amountCents: 2_500, connectedAccountId, claimToken }],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/transfers") {
      const form = new URLSearchParams(init.body);
      assert.equal(headers.get("idempotency-key"), `steadlane-tip-transfer-${attemptId}`);
      assert.equal(form.get("amount"), "2500");
      assert.equal(form.get("destination"), connectedAccountId);
      return jsonResponse({ id: "tr_steadlane001", livemode: false, amount: 2_500, currency: "usd", destination: connectedAccountId });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/complete_ride_tip_transfer") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(body, { p_attempt_id: attemptId, p_claim_token: claimToken, p_transfer_id: "tr_steadlane001" });
      return jsonResponse({ recorded: true, status: "transferred" });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const event = {
    id: "evt_steadlanetippaid001",
    type: "payment_intent.succeeded",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object: {
      id: paymentIntentId,
      metadata: { steadlane_tip_id: tipId, steadlane_tip_attempt_id: attemptId },
      amount: 2_500,
      amount_received: 2_500,
      currency: "usd",
      status: "succeeded",
      capture_method: "automatic",
    } },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  const webhook = new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
    body: rawBody,
  });
  const webhookResponse = await worker.fetch(webhook, makeEnv({
    STRIPE_WEBHOOK_SECRET,
    SUPABASE_SECRET_KEY,
    STRIPE_TIPS_ENABLED: "true",
    STRIPE_TIP_SETTLEMENT_ENABLED: "false",
  }));
  assert.equal(webhookResponse.status, 200);
  assert.deepEqual(await webhookResponse.json(), { received: true, duplicate: false, settlementQueued: true });
  assert.equal(calls.length, 1, "the disabled settlement gate prevents an immediate transfer claim");

  let scheduledTask;
  worker.scheduled({}, makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_TIPS_ENABLED: "true",
    STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY,
    STRIPE_WEBHOOK_SECRET,
    SUPABASE_SECRET_KEY,
  }), { waitUntil(task) { scheduledTask = task; } });
  assert.ok(scheduledTask);
  await scheduledTask;
  assert.deepEqual(calls.map(({ url }) => url.pathname), [
    "/rest/v1/rpc/apply_ride_tip_stripe_event",
    "/rest/v1/rpc/claim_pending_ride_tip_transfers",
    "/v1/transfers",
    "/rest/v1/rpc/complete_ride_tip_transfer",
  ]);
});

test("unsupported tip PaymentIntent webhook events are acknowledged without a database call", async (t) => {
  let calls = 0;
  installFetchMock(t, async () => {
    calls += 1;
    assert.fail("Unsupported tip events must not be sent to the tip state RPC.");
  });
  const event = {
    id: "evt_steadlanetipcaptive001",
    type: "payment_intent.amount_capturable_updated",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object: {
      id: "pi_steadlanetipcaptive001",
      metadata: {
        steadlane_tip_id: "88888888-8888-4888-8888-888888888888",
        steadlane_tip_attempt_id: "99999999-9999-4999-8999-999999999999",
      },
      amount: 2_500,
      amount_received: 0,
      currency: "usd",
      status: "requires_capture",
      capture_method: "automatic",
    } },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const response = await worker.fetch(new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
    body: rawBody,
  }), makeEnv({ STRIPE_WEBHOOK_SECRET }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, ignored: true });
  assert.equal(calls, 0);
});

test("scheduled tip settlement stays closed without its gate and test-only service credentials", async (t) => {
  let calls = 0;
  installFetchMock(t, async () => {
    calls += 1;
    throw new Error("Disabled settlement must not contact external services.");
  });
  for (const env of [
    makeEnv(),
    makeEnv({ STRIPE_TIP_SETTLEMENT_ENABLED: "true" }),
    makeEnv({ STRIPE_TIP_SETTLEMENT_ENABLED: "true", STRIPE_SECRET_KEY: "sk_live_not_usable" }),
    makeEnv({ STRIPE_TIP_SETTLEMENT_ENABLED: "true", STRIPE_SECRET_KEY, SUPABASE_SECRET_KEY: "invalid" }),
  ]) await worker.scheduled({}, env, {});
  assert.equal(calls, 0);
});

test("pending tip transfers continue after new tip intake and ride payments are switched off", async (t) => {
  let scheduledTask;
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push(url.pathname);
    assert.equal(url.pathname, "/rest/v1/rpc/claim_pending_ride_tip_transfers");
    assert.equal(new Headers(init.headers).get("apikey"), SUPABASE_SECRET_KEY);
    assert.deepEqual(JSON.parse(init.body), { p_limit: 10 });
    return jsonResponse({ settlementEnabled: true, claims: [] });
  });
  worker.scheduled({}, makeEnv({
    STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_PAYMENTS_ENABLED: "false",
    STRIPE_TIPS_ENABLED: "false",
  }), { waitUntil(task) { scheduledTask = task; } });
  await scheduledTask;
  assert.deepEqual(calls, ["/rest/v1/rpc/claim_pending_ride_tip_transfers"]);
});

test("scheduled tip settlement records Stripe transfer failures for bounded retry", async (t) => {
  const attemptId = "99999999-9999-4999-8999-999999999999";
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const claimToken = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const body = url.origin === SUPABASE_URL && init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (url.pathname === "/rest/v1/rpc/claim_pending_ride_tip_transfers") {
      return jsonResponse({ settlementEnabled: true, claims: [{
        paymentAttemptId: attemptId, bookingId, amountCents: 500,
        connectedAccountId: "acct_steadlane001", claimToken,
      }] });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/transfers") {
      return jsonResponse({ error: { message: "temporary test outage" } }, 503);
    }
    if (url.pathname === "/rest/v1/rpc/retry_ride_tip_transfer") {
      assert.deepEqual(body, { p_attempt_id: attemptId, p_claim_token: claimToken, p_failure_code: "stripe_unavailable" });
      return jsonResponse({ recorded: true, status: "retry_scheduled" });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  let scheduledTask;
  worker.scheduled({}, makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true", STRIPE_TIPS_ENABLED: "true", STRIPE_TIP_SETTLEMENT_ENABLED: "true",
    STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET, SUPABASE_SECRET_KEY,
  }), { waitUntil(task) { scheduledTask = task; } });
  await scheduledTask;
  assert.deepEqual(calls.map(({ url }) => url.pathname), [
    "/rest/v1/rpc/claim_pending_ride_tip_transfers",
    "/v1/transfers",
    "/rest/v1/rpc/retry_ride_tip_transfer",
  ]);
});

for (const live of [false, true]) test("Stripe webhook verifies the card authorization and mode, live=" + live, async (t) => {
  const paymentAttemptId = "77777777-7777-4777-8777-777777777777";
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentIntentId = "pi_steadlane001";
  const eventCreated = Math.floor(Date.now() / 1000);
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    assert.equal(url.origin, SUPABASE_URL);
    assert.equal(url.pathname, "/rest/v1/rpc/process_stripe_webhook_event");
    assert.equal(method, "POST");
    assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
    assert.equal(headers.has("authorization"), false);
    assert.deepEqual(JSON.parse(init.body), {
      p_event_id: "evt_steadlanepaid001",
      p_event_type: "payment_intent.amount_capturable_updated",
      p_livemode: live,
      p_payment_attempt_id: paymentAttemptId,
      p_booking_id: bookingId,
      p_checkout_session_id: null,
      p_payment_intent_id: paymentIntentId,
      p_amount_cents: 2_800,
      p_amount_received_cents: 0,
      p_amount_capturable_cents: 2_800,
      p_amount_refunded_cents: null,
      p_currency: "usd",
      p_session_payment_status: null,
      p_intent_status: "requires_capture",
      p_capture_method: "manual",
      p_event_created_at: new Date(eventCreated * 1000).toISOString(),
    });
    return jsonResponse({ duplicate: false, applied: true, payment_status: "paid" });
  });

  const event = {
    id: "evt_steadlanepaid001",
    type: "payment_intent.amount_capturable_updated",
    created: eventCreated,
    livemode: live,
    data: {
      object: {
        id: paymentIntentId, livemode: live,
        metadata: {
          steadlane_booking_id: bookingId,
          steadlane_payment_attempt_id: paymentAttemptId,
        },
        amount: 2_800,
        amount_received: 0,
        amount_capturable: 2_800,
        currency: "usd",
        status: "requires_capture",
        capture_method: "manual",
      },
    },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const request = new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": `t=${timestamp},v1=${signature}`,
    },
    body: rawBody,
  });

  const response = await worker.fetch(request, makeEnv({
    STRIPE_WEBHOOK_SECRET, STRIPE_MODE: live ? "live" : "test",
    SUPABASE_SECRET_KEY,
  }));
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload, { received: true, duplicate: false });
  assert.equal(calls.length, 1);
});

test("a confirmed card hold sends the new-ride push to the driver", async (t) => {
  const paymentAttemptId = "77777777-7777-4777-8777-777777777777";
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentIntentId = "pi_steadlanehold001";
  const eventCreated = Math.floor(Date.now() / 1000);
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const fcmAccount = JSON.stringify({
    project_id: "steadlane-test",
    client_email: `fcm-${Date.now()}-${Math.random().toString(16).slice(2)}@steadlane-test.iam.gserviceaccount.com`,
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const pushCalls = [];
  let cancelPaymentIntent = false;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${paymentIntentId}`) {
      return jsonResponse({ id: paymentIntentId, livemode: false, capture_method: "manual", currency: "usd", status: "canceled" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/process_stripe_webhook_event") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      return jsonResponse({ duplicate: false, applied: true, should_capture: false, cancel_payment_intent: cancelPaymentIntent, booking_id: bookingId });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_push_recipients") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({ bookingId, passengerId: USER_ID, driverId: "33333333-3333-4333-8333-333333333333", status: "pending", pickupLabel: "Union Terminal" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_pricing_schedule") {
      return jsonResponse({
        currency: "USD", provisional: true, pricingVersion: "sample-v2",
        rates: { baseFare: 3, perMile: 1.2, perMinute: 0.12, minimumFare: 5, bookingFee: 1, stopFeePerStop: 2, stopWaitPerMinute: 0.3 },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/list_push_subscriptions_for_user") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_user_id: "33333333-3333-4333-8333-333333333333" });
      return jsonResponse([{ endpoint: "fcm-device-token-1234567890", platform: "android_fcm" }]);
    }
    if (url.href === "https://oauth2.googleapis.com/token") {
      return jsonResponse({ access_token: "fcm-access-token", expires_in: 3600 });
    }
    if (url.hostname === "fcm.googleapis.com") {
      const message = JSON.parse(init.body).message;
      pushCalls.push(message);
      return jsonResponse({ name: "projects/steadlane-test/messages/1" });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const event = {
    id: "evt_steadlanehold001",
    type: "payment_intent.amount_capturable_updated",
    created: eventCreated,
    livemode: false,
    data: {
      object: {
        id: paymentIntentId, livemode: false,
        metadata: { steadlane_booking_id: bookingId, steadlane_payment_attempt_id: paymentAttemptId },
        amount: 2_800, amount_received: 0, amount_capturable: 2_800,
        currency: "usd", status: "requires_capture", capture_method: "manual",
      },
    },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const response = await worker.fetch(new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
    body: rawBody,
  }), makeEnv({
    STRIPE_WEBHOOK_SECRET, STRIPE_MODE: "test", SUPABASE_SECRET_KEY,
    FCM_SERVICE_ACCOUNT_JSON: fcmAccount,
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, duplicate: false });
  assert.equal(pushCalls.length, 1);
  assert.equal(pushCalls[0].token, "fcm-device-token-1234567890");
  assert.equal(pushCalls[0].notification.title, "New ride request · $25.89");
  assert.match(pushCalls[0].notification.body, /^Est\. take-home \$25\.89 after \$2\.11 fees\. Pickup at Union Terminal\. Open Steadlane to see trip details and respond\.$/);
  assert.equal(pushCalls[0].data.bookingId, bookingId);
  assert.equal(pushCalls[0].android.notification.channel_id, "steadlane_ride_updates");
  cancelPaymentIntent = true;
  event.id = "evt_steadlaneholdlate";
  const lateBody = JSON.stringify(event);
  const lateSignature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${lateBody}`, "utf8").digest("hex");
  const late = await worker.fetch(new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${lateSignature}` },
    body: lateBody,
  }), makeEnv({
    STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY, STRIPE_MODE: "test", SUPABASE_SECRET_KEY,
    FCM_SERVICE_ACCOUNT_JSON: fcmAccount,
  }));
  assert.equal(late.status, 200);
  assert.equal(pushCalls.length, 1, "a late authorization being cancelled must not notify the driver");
});

test("captured ride webhooks store the actual Stripe processing fee and retry after a fee failure", async (t) => {
  const paymentAttemptId = "77777777-7777-4777-8777-777777777777";
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentIntentId = "pi_steadlanefee001";
  const eventCreated = Math.floor(Date.now() / 1000);
  let processCalls = 0;
  let stripeCalls = 0;
  let feeRecords = 0;
  let failFeeLookup = true;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/process_stripe_webhook_event") {
      processCalls += 1;
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      const body = JSON.parse(init.body);
      assert.equal(body.p_event_type, "payment_intent.succeeded");
      assert.equal(body.p_payment_intent_id, paymentIntentId);
      assert.equal(body.p_amount_received_cents, 2_800);
      return jsonResponse({
        duplicate: processCalls > 1, applied: true, should_capture: false,
        cancel_payment_intent: false, booking_id: bookingId,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${paymentIntentId}`) {
      stripeCalls += 1;
      assert.equal(init.method || "GET", "GET");
      assert.equal(url.searchParams.get("expand[]"), "latest_charge.balance_transaction");
      assert.equal(headers.get("authorization"), `Bearer ${STRIPE_SECRET_KEY}`);
      if (failFeeLookup) return jsonResponse({ error: { message: "temporary fee lookup failure" } }, 503);
      return jsonResponse({
        id: paymentIntentId, livemode: false, currency: "usd", capture_method: "manual",
        status: "succeeded", amount: 2_800, amount_received: 2_800,
        latest_charge: {
          id: "ch_steadlanefee001", livemode: false, currency: "usd", payment_intent: paymentIntentId,
          amount: 2_800, amount_captured: 2_800, captured: true, paid: true, status: "succeeded",
          balance_transaction: { id: "txn_steadlanefee001", currency: "usd", fee: 113, amount: 2_800, net: 2_687 },
        },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_stripe_fee") {
      feeRecords += 1;
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), {
        p_booking_id: bookingId, p_payment_intent_id: paymentIntentId, p_stripe_fee_cents: 113,
      });
      return jsonResponse({ recorded: true });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const event = {
    id: "evt_steadlanefee001", type: "payment_intent.succeeded", created: eventCreated, livemode: false,
    data: { object: {
      id: paymentIntentId, livemode: false,
      metadata: { steadlane_booking_id: bookingId, steadlane_payment_attempt_id: paymentAttemptId },
      amount: 2_800, amount_received: 2_800, amount_capturable: 0,
      currency: "usd", status: "succeeded", capture_method: "manual",
    } },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const webhookRequest = () => new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
    body: rawBody,
  });
  const env = makeEnv({ STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY, STRIPE_MODE: "test", SUPABASE_SECRET_KEY });

  const first = await worker.fetch(webhookRequest(), env);
  assert.equal(first.status, 502);
  assert.equal((await first.json()).error.code, "stripe_fee_unavailable");
  assert.equal(feeRecords, 0);

  failFeeLookup = false;
  const retry = await worker.fetch(webhookRequest(), env);
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), { received: true, duplicate: true });
  assert.equal(processCalls, 2);
  assert.equal(stripeCalls, 2);
  assert.equal(feeRecords, 1);
});

test("booking, card, extra-time, direct payment, tip, setup-intent, and wallet endpoints enforce the booking rate limiter", async (t) => {
  const upstreamCalls = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    upstreamCalls.push(`${url.origin}${url.pathname}`);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    throw new Error(`Rate-limited booking request reached upstream ${url.href}`);
  });
  const keys = [];
  const env = makeBookingEnabledTestEnv({
    STRIPE_TIPS_ENABLED: "true",
    BOOKING_RATE_LIMITER: {
      limit: async ({ key }) => {
        keys.push(key);
        return { success: false };
      },
    },
  });
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const headers = { authorization: `Bearer ${USER_TOKEN}`, "cf-connecting-ip": "198.51.100.7" };
  const requests = [
    apiRequest("/api/bookings", { method: "POST", headers, body: { quoteId: "q" } }),
    apiRequest(`/api/bookings/${bookingId}/payment-intent`, { method: "POST", headers, body: {} }),
    apiRequest(`/api/bookings/${bookingId}/direct-payment`, { method: "POST", headers, body: {} }),
    apiRequest(`/api/bookings/${bookingId}/direct-payment/confirm`, { method: "POST", headers, body: {} }),
    apiRequest(`/api/bookings/${bookingId}/tip-payment-intent`, { method: "POST", headers, body: {} }),
    apiRequest(`/api/bookings/${bookingId}/extra-time-payment`, { method: "POST", headers, body: {} }),
    apiRequest("/api/payment-methods/setup-intent", { method: "POST", headers, body: {} }),
    apiRequest("/api/wallet/topups", { method: "POST", headers, body: {} }),
  ];
  for (const request of requests) {
    const response = await worker.fetch(request, env);
    const payload = await response.json();
    assert.equal(response.status, 429, `${request.url}: ${JSON.stringify(payload)}`);
    assert.equal(payload.error.code, "rate_limit_exceeded");
  }
  assert.deepEqual(keys, requests.map(() => "ip:198.51.100.7"));
  assert.equal(upstreamCalls.length, 4, "direct payment routes authenticate before the limiter");
});

test("Stripe dispute and early fraud warning webhooks update the owner risk queue and alert the owner", async (t) => {
  const eventCreated = Math.floor(Date.now() / 1000);
  const evidenceDueBy = eventCreated + 7 * 24 * 60 * 60;
  const riskCalls = [];
  const alertEmails = [];
  const seenSources = new Set();
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.origin === SUPABASE_URL) {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(url.pathname, "/rest/v1/rpc/record_stripe_payment_risk_event");
      const body = JSON.parse(init.body);
      riskCalls.push(body);
      const duplicate = seenSources.has(`${body.p_kind}:${body.p_source_id}`);
      if (!duplicate) seenSources.add(`${body.p_kind}:${body.p_source_id}`);
      return jsonResponse({
        recorded: true, duplicate, applied: !duplicate,
        bookingId: body.p_kind === "dispute" ? "22222222-2222-4222-8222-222222222222" : null,
        kind: body.p_kind, status: body.p_status, evidenceDueBy: body.p_evidence_due_by,
        previousStatus: duplicate ? body.p_status : null,
      });
    }
    if (url.href === "https://api.resend.com/emails") {
      assert.equal(headers.get("authorization"), `Bearer ${RESEND_API_KEY}`);
      alertEmails.push(JSON.parse(init.body));
      return jsonResponse({ id: `email_${alertEmails.length}` });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeEnv({
    STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY, STRIPE_MODE: "test", SUPABASE_SECRET_KEY,
    RESEND_API_KEY, SUPPORT_ALERT_TO,
  });
  const send = async (event) => {
    const rawBody = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
      .update(`${timestamp}.${rawBody}`, "utf8")
      .digest("hex");
    return worker.fetch(new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
      body: rawBody,
    }), env);
  };
  const disputeEvent = {
    id: "evt_dpcreated001", type: "charge.dispute.created", created: eventCreated, livemode: false,
    data: { object: {
      id: "dp_steadlane001", livemode: false, status: "needs_response", amount: 2_800, currency: "usd",
      reason: "fraudulent", payment_intent: "pi_steadlane001", charge: "ch_steadlane001",
      created: eventCreated, evidence_details: { due_by: evidenceDueBy },
    } },
  };

  const first = await send(disputeEvent);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { received: true, duplicate: false, applied: true });
  assert.deepEqual(riskCalls[0], {
    p_event_id: "evt_dpcreated001", p_event_type: "charge.dispute.created", p_kind: "dispute",
    p_source_id: "dp_steadlane001", p_payment_intent_id: "pi_steadlane001", p_charge_id: "ch_steadlane001",
    p_amount_cents: 2_800, p_currency: "usd", p_reason: "fraudulent", p_status: "needs_response",
    p_evidence_due_by: new Date(evidenceDueBy * 1000).toISOString(),
    p_opened_at: new Date(eventCreated * 1000).toISOString(),
    p_livemode: false, p_event_created_at: new Date(eventCreated * 1000).toISOString(),
  });
  assert.equal(alertEmails.length, 1);
  assert.equal(alertEmails[0].to[0], SUPPORT_ALERT_TO);
  assert.match(alertEmails[0].subject, /dispute/i);
  assert.match(alertEmails[0].text, /dp_steadlane001 is needs_response/);
  assert.match(alertEmails[0].text, /Booking 22222222-2222-4222-8222-222222222222/);

  const replay = await send(disputeEvent);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { received: true, duplicate: true, applied: false });
  assert.equal(alertEmails.length, 1, "duplicate disputes must not alert again");

  const warningEvent = {
    id: "evt_efwwarning001", type: "radar.early_fraud_warning.created", created: eventCreated, livemode: false,
    data: { object: {
      id: "issfr_steadlane001", livemode: false, charge: "ch_steadlane001",
      fraud_type: "fraudulent", created: eventCreated,
    } },
  };
  const warning = await send(warningEvent);
  assert.equal(warning.status, 200);
  assert.deepEqual(await warning.json(), { received: true, duplicate: false, applied: true });
  assert.deepEqual(riskCalls.at(-1), {
    p_event_id: "evt_efwwarning001", p_event_type: "radar.early_fraud_warning.created",
    p_kind: "early_fraud_warning", p_source_id: "issfr_steadlane001", p_payment_intent_id: null,
    p_charge_id: "ch_steadlane001", p_amount_cents: null, p_currency: null, p_reason: "fraudulent",
    p_status: "open", p_evidence_due_by: null, p_opened_at: new Date(eventCreated * 1000).toISOString(),
    p_livemode: false, p_event_created_at: new Date(eventCreated * 1000).toISOString(),
  });
  assert.equal(alertEmails.length, 2);
  assert.match(alertEmails[1].subject, /early fraud warning/i);
  assert.match(alertEmails[1].text, /issfr_steadlane001 reports fraudulent on charge ch_steadlane001/);
});

test("Stripe refund webhooks send the cumulative refund amount to the server RPC", async (t) => {
  const paymentIntentId = "pi_steadlane001";
  const eventCreated = Math.floor(Date.now() / 1000);
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    assert.equal(url.origin, SUPABASE_URL);
    if (url.pathname === "/rest/v1/rpc/get_ride_tip_event_context") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_payment_intent_id: paymentIntentId });
      return jsonResponse({ found: false });
    }
    assert.equal(url.pathname, "/rest/v1/rpc/process_stripe_webhook_event");
    assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
    assert.deepEqual(JSON.parse(init.body), {
      p_event_id: "evt_steadlanerefund001",
      p_event_type: "charge.refunded",
      p_livemode: false,
      p_payment_attempt_id: null,
      p_booking_id: null,
      p_checkout_session_id: null,
      p_payment_intent_id: paymentIntentId,
      p_amount_cents: null,
      p_amount_received_cents: null,
      p_amount_capturable_cents: null,
      p_amount_refunded_cents: 1_400,
      p_currency: "usd",
      p_session_payment_status: null,
      p_intent_status: null,
      p_capture_method: null,
      p_event_created_at: new Date(eventCreated * 1000).toISOString(),
    });
    return jsonResponse({ duplicate: false, applied: true, payment_status: "partially_refunded" });
  });

  const event = {
    id: "evt_steadlanerefund001",
    type: "charge.refunded",
    created: eventCreated,
    livemode: false,
    data: {
      object: {
        id: "ch_steadlane001",
        payment_intent: paymentIntentId,
        amount_refunded: 1_400,
        currency: "usd",
      },
    },
  };
  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", STRIPE_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  const response = await worker.fetch(new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": `t=${timestamp},v1=${signature}`,
    },
    body: rawBody,
  }), makeEnv({ STRIPE_WEBHOOK_SECRET, SUPABASE_SECRET_KEY }));
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload, { received: true, duplicate: false });
});

test("Stripe webhook rejects forged signatures before contacting Supabase", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Forged payment notifications must not reach the database.");
  });
  const request = new Request(`${APP_ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`,
    },
    body: JSON.stringify({ id: "evt_forged001", type: "checkout.session.completed", livemode: false, data: { object: {} } }),
  });

  const response = await worker.fetch(request, makeEnv({ STRIPE_WEBHOOK_SECRET }));
  const payload = await response.json();

  assert.equal(response.status, 400);
  assert.equal(payload.error.code, "invalid_stripe_signature");
  assert.equal(upstreamCalls, 0);
});

test("live ride, tracking, earnings, and support endpoints fail closed by default", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    throw new Error("Disabled live ride features must not reach an upstream service.");
  });
  const requests = [
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/lifecycle", { method: "POST", body: { status: "driver_en_route" } }), "ride_lifecycle_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/location", { method: "PUT", body: { latitude: 39, longitude: -84, recordedAt: new Date().toISOString() } }), "driver_tracking_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/location", { method: "DELETE" }), "driver_tracking_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/tracking"), "driver_tracking_not_enabled"],
    [apiRequest("/api/driver/earnings"), "earnings_not_enabled"],
    [apiRequest("/api/customer/drivers"), "driver_profiles_not_enabled"],
    [apiRequest("/api/customer/favorites"), "driver_profiles_not_enabled"],
    [apiRequest("/api/driver/directory-profile"), "driver_profiles_not_enabled"],
    [apiRequest("/api/driver/route-estimate", { method: "POST", body: { bookingId: "22222222-2222-4222-8222-222222222222", origin: { latitude: 39, longitude: -84 } } }), "driver_route_estimates_not_enabled"],
    [apiRequest("/api/driver/feedback"), "driver_feedback_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/rating", { method: "POST", body: { stars: 5 } }), "driver_feedback_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/tip-payment-intent", { method: "POST", body: { amountCents: 500 } }), "tips_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/tip"), "tips_not_enabled"],
    [apiRequest("/api/support/assistant", { method: "POST", body: { message: "I need help" } }), "support_not_enabled"],
    [apiRequest("/api/support"), "support_not_enabled"],
    [apiRequest("/api/support", { method: "POST", body: { category: "account", message: "Help" } }), "support_not_enabled"],
    [apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/support"), "support_not_enabled"],
  ];

  for (const [request, expectedCode] of requests) {
    const response = await worker.fetch(request, makeEnv());
    const payload = await response.json();
    assert.equal(response.status, 503);
    assert.equal(payload.error.code, expectedCode);
  }
  assert.equal(upstreamCalls, 0);
});

test("lifecycle rejects an invalid database transition and keeps the caller token", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    calls.push({ url, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_booking_lifecycle") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_status: "completed" });
      return jsonResponse({ code: "P0001", message: "Invalid lifecycle transition" }, 400);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/lifecycle`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { status: "completed" },
    }),
    makeEnv({ RIDE_LIFECYCLE_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "invalid_lifecycle_transition");
  assert.deepEqual(calls.map(({ url }) => url.pathname), [
    "/auth/v1/user", "/rest/v1/profiles", "/rest/v1/rpc/update_booking_lifecycle",
  ]);
});

test("the Worker flag cannot bypass a database-side lifecycle gate", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  let lifecycleCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_booking_lifecycle") {
      lifecycleCalls += 1;
      return jsonResponse({ code: "P0001", message: "Feature is disabled" }, 400);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/lifecycle`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { status: "driver_en_route" },
    }),
    makeEnv({ RIDE_LIFECYCLE_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 503);
  assert.equal(payload.error.code, "feature_gate_closed");
  assert.equal(lifecycleCalls, 1);
});

test("driver overlap conflicts from the booking RPC become a 409", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/respond_to_booking") {
      return jsonResponse({ code: "P0001", message: "Driver has an overlapping active ride" }, 400);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/driver-response", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { bookingId, decision: "accept" },
    }),
    makeBookingEnabledTestEnv(),
  );
  const payload = await response.json();

  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "driver_overlap");
});

test("driver location rejects stale points before the location RPC", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  let locationCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_booking_location") locationCalls += 1;
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/location`, {
      method: "PUT",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { latitude: 39.1, longitude: -84.5, recordedAt: new Date(Date.now() - 31_000).toISOString() },
    }),
    makeEnv({ DRIVER_TRACKING_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 400);
  assert.equal(payload.error.code, "stale_location");
  assert.equal(locationCalls, 0);
});

test("passengers cannot write driver locations and tracking RPC denial is not exposed", async (t) => {
  let locationWrites = 0;
  let trackingCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_booking_location") locationWrites += 1;
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_tracking") {
      trackingCalls += 1;
      return jsonResponse({ code: "42501", message: "Ride request not found" }, 400);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const locationResponse = await worker.fetch(
    apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/location", {
      method: "PUT",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { latitude: 39.1, longitude: -84.5, recordedAt: new Date().toISOString() },
    }),
    makeEnv({ DRIVER_TRACKING_ENABLED: "true" }),
  );
  assert.equal(locationResponse.status, 403);
  assert.equal((await locationResponse.json()).error.code, "driver_required");

  const trackingResponse = await worker.fetch(
    apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/tracking", {
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    }),
    makeEnv({ DRIVER_TRACKING_ENABLED: "true" }),
  );
  assert.equal(trackingResponse.status, 404);
  assert.equal((await trackingResponse.json()).error.code, "not_found");
  assert.equal(locationWrites, 0);
  assert.equal(trackingCalls, 1);
});

test("driver location can be explicitly cleared through the assigned-ride RPC", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, init, headers: new Headers(init.headers) });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/clear_booking_location") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({ location: null });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/location`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    }),
    makeEnv({ DRIVER_TRACKING_ENABLED: "true" }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { location: null });
  assert.equal(calls.at(-1).headers.get("authorization"), `Bearer ${USER_TOKEN}`);
});

test("passengers and unassigned drivers cannot clear another ride's location", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  let clearCalls = 0;
  let profileLookups = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "test@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      profileLookups += 1;
      return jsonResponse([{ id: USER_ID, role: profileLookups === 1 ? "passenger" : "driver" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/clear_booking_location") {
      clearCalls += 1;
      return jsonResponse({ code: "42501", message: "Assigned ride not found" }, 400);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const passengerResponse = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/location`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    }),
    makeEnv({ DRIVER_TRACKING_ENABLED: "true" }),
  );
  assert.equal(passengerResponse.status, 403);
  assert.equal((await passengerResponse.json()).error.code, "driver_required");
  assert.equal(clearCalls, 0);

  const otherDriverResponse = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/location`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    }),
    makeEnv({ DRIVER_TRACKING_ENABLED: "true" }),
  );
  assert.equal(otherDriverResponse.status, 404);
  assert.equal((await otherDriverResponse.json()).error.code, "not_found");
  assert.equal(clearCalls, 1);
});

test("support tickets and completed fare summaries stay scoped to the caller", async (t) => {
  const supportId = "88888888-8888-4888-8888-888888888888";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    calls.push({ url, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/create_booking_support_ticket") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: null, p_category: "account", p_message: "Please help" });
      return jsonResponse({ id: supportId, bookingId: null, category: "account", message: "Please help", status: "new", createdAt: "2026-12-07T12:00:00.000Z" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/list_booking_support_tickets") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: null });
      return jsonResponse({ tickets: [{ id: supportId, bookingId: null, category: "account", message: "Please help", status: "new", createdAt: "2026-12-07T12:00:00.000Z" }] });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const createResponse = await worker.fetch(
    apiRequest("/api/support", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { category: "account", message: "  Please help  " },
    }),
    makeSupportEnabledTestEnv(),
  );
  assert.equal(createResponse.status, 410);
  assert.equal((await createResponse.json()).error.code, "support_conversation_required");

  const rideCreateResponse = await worker.fetch(
    apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/support", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { category: "ride", message: "  Please help  " },
    }),
    makeSupportEnabledTestEnv(),
  );
  assert.equal(rideCreateResponse.status, 410);
  assert.equal((await rideCreateResponse.json()).error.code, "support_conversation_required");

  const listResponse = await worker.fetch(
    apiRequest("/api/support", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeSupportEnabledTestEnv(),
  );
  assert.equal(listResponse.status, 200);
  assert.equal((await listResponse.json()).tickets[0].bookingId, null);
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/create_booking_support_ticket").length, 0);
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/list_booking_support_tickets").length, 1);
  assert.equal(calls.length, 4);
});

test("driver earnings identify gross provisional fares and payment state", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_earnings") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({
        summary: {
          currency: "USD",
          completedRideCount: 1,
          grossCompletedFareCents: 2_800,
          takeHomePayCents: 2_580,
          estimatedStripeFeeCount: 0,
          provisional: true,
          description: "Gross completed provisional fares; not net earnings or a payout.",
          takeHomeDescription: "Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout.",
        },
        activity: [{
          bookingId,
          completedAt: "2026-12-07T12:00:00.000Z",
          pickupLabel: "Pickup, Cincinnati",
          destinationLabel: "Destination, Cincinnati",
          grossFareCents: 2_800,
          bookingFeeCents: 100,
          stripeFeeCents: 120,
          stripeFeeEstimated: false,
          pickupFeeCents: 0,
          takeHomePayCents: 2_580,
          currency: "USD",
          paymentStatus: "received",
          provisional: true,
        }],
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_tip_earnings") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({
        summary: { currency: "USD", tipCount: 0, transferredTipCents: 0 },
        activity: [],
      });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/driver/earnings", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv({ DRIVER_EARNINGS_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.summary.grossCompletedFareCents, 2_800);
  assert.equal(payload.summary.takeHomePayCents, 2_580);
  assert.equal(payload.summary.estimatedStripeFeeCount, 0);
  assert.match(payload.summary.takeHomeDescription, /Take-home pay after booking fees and Stripe fees/);
  assert.match(payload.summary.description, /not net earnings or a payout/);
  assert.equal(payload.activity[0].paymentStatus, "received");
  assert.equal(payload.activity[0].bookingFeeCents, 100);
  assert.equal(payload.activity[0].stripeFeeCents, 120);
  assert.equal(payload.activity[0].stripeFeeEstimated, false);
  assert.equal(payload.activity[0].takeHomePayCents, 2_580);
  assert.equal(payload.activity[0].provisional, true);
  assert.equal(payload.transferredTips.summary.transferredTipCents, 0);
});

test("driver earnings keep confirmed tip transfers separate from provisional fares", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_earnings") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({
        summary: {
          currency: "USD", completedRideCount: 1, grossCompletedFareCents: 2_800,
          takeHomePayCents: 2_580, estimatedStripeFeeCount: 0,
          provisional: true, description: "Gross completed provisional fares; not net earnings or a payout.",
          takeHomeDescription: "Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout.",
        },
        activity: [{
          bookingId, completedAt: "2026-12-07T12:00:00.000Z", pickupLabel: "Pickup", destinationLabel: "Dropoff",
          grossFareCents: 2_800, bookingFeeCents: 100, stripeFeeCents: 120, stripeFeeEstimated: false,
          pickupFeeCents: 0, takeHomePayCents: 2_580, currency: "USD", paymentStatus: "received", provisional: true,
        }],
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_tip_earnings") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({
        summary: { tipCount: 2, transferredTipCents: 1_250, currency: "USD" },
        activity: [{ bookingId, amountCents: 750, createdAt: "2026-12-08T12:00:00.000Z", currency: "USD" }],
      });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(
    apiRequest("/api/driver/earnings", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv({
      DRIVER_EARNINGS_ENABLED: "true", STRIPE_PAYMENTS_ENABLED: "true", STRIPE_TIPS_ENABLED: "true",
      STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET,
    }),
  );
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.summary.grossCompletedFareCents, 2_800);
  assert.equal(payload.summary.takeHomePayCents, 2_580);
  assert.equal(payload.transferredTips.summary.transferredTipCents, 1_250);
  assert.equal(payload.transferredTips.activity[0].amountCents, 750);
  assert.equal(payload.transferredTips.activity[0].transferredAt, "2026-12-08T12:00:00.000Z");
});

test("live ride migration declares database gates, overlap, location clearing, and row policies", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261207084744_steadlane_live_rides.sql", import.meta.url), "utf8");
  const workerSource = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
  assert.deepEqual([...sql.matchAll(/^(begin|commit);$/gm)].map(([statement]) => statement), ["begin;", "commit;"]);
  const legacyLifecycleRevoke = sql.match(/do \$revoke_legacy_lifecycle\$([\s\S]*?)\$revoke_legacy_lifecycle\$;/);
  assert.ok(legacyLifecycleRevoke, "legacy lifecycle RPC is handled inside the migration transaction");
  assert.match(legacyLifecycleRevoke[1], /pg_catalog\.to_regprocedure\('public\.advance_booking_ride_status\(uuid,text\)'\) is not null/);
  assert.match(legacyLifecycleRevoke[1], /execute 'revoke all on function public\.advance_booking_ride_status\(uuid, text\) from public, anon, authenticated, service_role'/);
  assert.match(sql, /booking_enabled boolean not null default false/);
  assert.match(sql, /payments_enabled boolean not null default false/);
  assert.match(sql, /when 'payments' then flags\.payments_enabled/);
  assert.match(sql, /lifecycle_enabled boolean not null default false/);
  assert.match(sql, /tracking_enabled boolean not null default false/);
  assert.match(sql, /earnings_enabled boolean not null default false/);
  assert.match(sql, /support_enabled boolean not null default false/);
  assert.match(sql, /create trigger bookings_gate_new_rows[\s\S]+?guard_booking_feature_gate/);
  assert.match(sql, /create trigger driver_responses_gate_insert[\s\S]+?guard_driver_response_feature_gate/);
  assert.match(sql, /pg_advisory_xact_lock[\s\S]+?assigned\.pickup_at < new\.pickup_at \+ pg_catalog\.make_interval/);
  assert.match(sql, /p_recorded_at < v_now - interval '30 seconds'/);
  assert.match(sql, /received_at > v_now - interval '5 seconds'/);
  assert.match(sql, /select location\.\* into v_existing[\s\S]+?for update;\s+v_now := pg_catalog\.clock_timestamp\(\);\s+if p_recorded_at < v_now - interval '30 seconds'/);
  assert.match(sql, /delete from public\.booking_live_locations as location\s+where location\.booking_id = p_booking_id\s+and location\.recorded_at < pg_catalog\.clock_timestamp\(\) - interval '30 seconds'/);
  assert.doesNotMatch(sql, /grant select on table public\.booking_live_locations to authenticated/);
  assert.match(sql, /create extension if not exists pg_cron with schema pg_catalog/);
  assert.match(sql, /steadlane-expired-live-location-cleanup[\s\S]+?interval '30 seconds'/);
  assert.match(sql, /alter function public\.set_booking_payment_method\(uuid\[\], text\) set schema private/);
  assert.match(sql, /alter function public\.prepare_booking_checkout\(uuid\) set schema private/);
  assert.match(sql, /public\.set_booking_payment_method[\s\S]+?require_live_ride_feature\('payments'\)[\s\S]+?private\.set_booking_payment_method/);
  assert.match(sql, /public\.prepare_booking_checkout[\s\S]+?require_live_ride_feature\('payments'\)[\s\S]+?private\.prepare_booking_checkout/);
  assert.match(sql, /create or replace function public\.record_booking_eta[\s\S]+?require_live_ride_feature\('tracking'\)/);
  assert.match(sql, /new\.status in \('completed', 'cancelled'\)[\s\S]+?delete from public\.booking_live_locations/);
  assert.match(sql, /create policy booking_live_locations_select_participants[\s\S]+?booking\.passenger_id[\s\S]+?booking\.assigned_driver_id/);
  assert.match(sql, /create policy booking_activity_select_participants[\s\S]+?booking\.passenger_id[\s\S]+?booking\.assigned_driver_id/);
  const bookingSelectGrant = sql.match(/grant select\s*\(([\s\S]*?)\) on table public\.bookings to authenticated/);
  assert.ok(bookingSelectGrant, "authenticated booking reads are column-scoped");
  assert.match(sql, /revoke select on table public\.bookings from authenticated/);
  assert.doesNotMatch(bookingSelectGrant[1], /\bpassenger_id\b/);
  assert.match(bookingSelectGrant[1], /\bdispatch_status\b/);
  const contactsSelectGrant = sql.match(/grant select\s*\(([^)]*)\)\s+on table public\.booking_contacts to authenticated/);
  assert.ok(contactsSelectGrant, "authenticated contact reads are column-scoped");
  assert.match(sql, /revoke select on table public\.booking_contacts from authenticated/);
  assert.doesNotMatch(contactsSelectGrant[1], /\bpassenger_id\b/);
  const activitySelectGrant = sql.match(/grant select\s*\(([^)]*)\)\s+on table public\.booking_activity to authenticated/);
  assert.ok(activitySelectGrant, "authenticated activity reads are column-scoped");
  assert.match(sql, /revoke select on table public\.booking_activity from authenticated/);
  assert.doesNotMatch(activitySelectGrant[1], /\bactor_id\b/);
  assert.match(workerSource, /const BOOKING_COLUMNS = \[([\s\S]*?)\]\.join/);
  const bookingColumnList = workerSource.match(/const BOOKING_COLUMNS = \[([\s\S]*?)\]\.join/)?.[1];
  assert.ok(bookingColumnList);
  assert.doesNotMatch(bookingColumnList, /passenger_id/);
  assert.match(sql, /'isOwnRequest', booking\.passenger_id = v_user_id/);
  assert.match(sql, /or public\.is_current_booking_dispatch_candidate\(booking\.id\)/);
  for (const functionName of ["public.update_booking_lifecycle", "public.mark_booking_payment_received"]) {
    const functionStart = sql.lastIndexOf(`create or replace function ${functionName}`);
    const functionEnd = sql.indexOf("$function$;", functionStart);
    const definition = sql.slice(functionStart, functionEnd);
    assert.notEqual(functionStart, -1, `${functionName} is present`);
    assert.notEqual(functionEnd, -1, `${functionName} has a complete definition`);
    assert.equal([...definition.matchAll(/to_jsonb\(v_booking\) - 'passenger_id'/g)].length, 2);
  }
  assert.match(sql, /create policy booking_support_tickets_select_reporter[\s\S]+?auth\.uid\(\)\) = user_id/);
  assert.match(sql, /where support_ticket\.user_id = v_user_id/);
  assert.match(sql, /create or replace function public\.get_driver_earnings\(\)[\s\S]+?v_role <> 'driver'[\s\S]+?booking\.assigned_driver_id = v_user_id[\s\S]+?booking\.status = 'completed'/);
  assert.match(sql, /create table private\.booking_dispatch_candidates/);
  assert.match(sql, /create unique index booking_dispatch_one_offered_candidate_idx[\s\S]+?where state = 'offered'/);
  assert.match(sql, /private\.driver_available_for_booking\(p_booking_id, v_candidate\.driver_id\)/);
  assert.match(sql, /assigned\.pickup_at < booking\.pickup_at \+ pg_catalog\.make_interval\(secs => booking\.duration_seconds\)/);
  assert.match(sql, /create or replace function public\.create_booking_with_dispatch/);
  assert.match(sql, /create or replace function public\.create_recurring_bookings_with_dispatch[\s\S]+?p_requested_driver_id uuid default null/);
  assert.match(sql, /revoke execute on function public\.create_booking_from_quote\(uuid, uuid\) from authenticated/);
  assert.match(sql, /revoke execute on function public\.create_recurring_bookings_from_quote[\s\S]+?from authenticated/);
  assert.match(sql, /create table private\.booking_payment_releases/);
  assert.match(sql, /create trigger bookings_queue_card_release[\s\S]+?queue_booking_card_release/);
  assert.match(sql, /schedule_version = private\.pricing_rate_schedule\.schedule_version \+ 1/);
  assert.doesNotMatch(sql, /jsonb_object_length/);
  assert.match(sql, /select pg_catalog\.count\(\*\) into v_rate_key_count\s+from pg_catalog\.jsonb_object_keys\(p_rates\)/);
  assert.match(sql, /create or replace function public\.get_my_pricing_admin\(\)/);
  assert.match(sql, /'dispatch_updated'[\s\S]+?v_booking\.cancellation_reason/);
  const trackingStart = sql.lastIndexOf("create or replace function public.get_booking_tracking");
  const trackingEnd = sql.indexOf("$function$;", trackingStart);
  assert.doesNotMatch(sql.slice(trackingStart, trackingEnd), /profile\.full_name/);
  assert.match(sql, /profile\.driver_directory_visible[\s\S]+?profile\.driver_directory_display_name is not null/);
  assert.match(workerSource, /create_booking_with_dispatch/);
  assert.match(workerSource, /create_recurring_bookings_with_dispatch/);
  assert.match(workerSource, /claim_pending_booking_payment_releases/);
  assert.match(workerSource, /retry_booking_payment_release/);
  assert.match(workerSource, /\/api\/customer\/drivers/);
  assert.match(workerSource, /\/api\/customer\/favorites/);
  assert.match(workerSource, /\/api\/driver\/directory-profile/);
  assert.match(workerSource, /\/api\/admin\/rates/);

  const customerRpcOwnershipChecks = new Map([
    ["public.create_booking_from_quote", /quote\.passenger_id = v_user_id/],
    ["public.create_recurring_bookings_from_quote", /quote\.passenger_id = v_user_id/],
    ["public.cancel_booking", /booking\.passenger_id = v_user_id/],
    ["public.cancel_recurring_booking_series", /series\.passenger_id = v_user_id/],
    ["private.set_booking_payment_method", /booking\.passenger_id = v_user_id/],
    ["private.prepare_booking_checkout", /booking\.passenger_id = v_user_id/],
  ]);
  for (const [functionName, ownershipCheck] of customerRpcOwnershipChecks) {
    const functionStart = sql.lastIndexOf(`create or replace function ${functionName}`);
    assert.notEqual(functionStart, -1, `${functionName} is redefined in the pending migration`);
    const functionEnd = sql.indexOf("$function$;", functionStart);
    assert.notEqual(functionEnd, -1, `${functionName} has a complete function body`);
    const definition = sql.slice(functionStart, functionEnd);
    assert.match(definition, /v_role not in \('passenger', 'driver'\)/);
    assert.match(definition, /auth\.uid\(\)/);
    assert.match(definition, ownershipCheck);
  }
  assert.match(sql, /guard_driver_response_feature_gate[\s\S]+?new\.decision = 'accept'[\s\S]+?booking\.passenger_id = new\.driver_id/);
});

test("stale card offers remain visible for decline while acceptance checks payment readiness", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261207084744_steadlane_live_rides.sql", import.meta.url), "utf8");
  const visibility = sql.match(/create or replace function public\.is_current_booking_dispatch_candidate[\s\S]*?\$function\$;/)?.[0];
  const response = sql.match(/create or replace function public\.respond_to_booking[\s\S]*?\$function\$;/)?.[0];

  assert.ok(visibility, "the current-offer visibility function is present");
  assert.ok(response, "the driver response function is present");
  assert.match(visibility, /candidate\.state = 'offered'/);
  assert.match(visibility, /booking\.status = 'pending'/);
  assert.doesNotMatch(visibility, /payment_(?:status|authorized_at)/);
  assert.match(response, /if p_decision = 'accept'\s+and \([\s\S]*?payment_authorized_at/);
  assert.match(response, /message = 'Payment is not ready for driver acceptance'/);
  assert.match(response, /else\s+update private\.booking_dispatch_candidates\s+set state = 'declined'/);
});

test("admin account migration keeps role changes behind confirmed owner-checked RPCs", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261208000100_steadlane_admin_account_roles.sql", import.meta.url), "utf8");
  const listDefinition = sql.match(/create or replace function public\.admin_list_accounts[\s\S]*?\$function\$;/)?.[0];
  const updateDefinition = sql.match(/create function public\.admin_set_account_role\([\s\S]*?\$function\$;/)?.[0];

  assert.deepEqual([...sql.matchAll(/^(begin|commit);$/gm)].map(([statement]) => statement), ["begin;", "commit;"]);
  assert.ok(listDefinition, "the account list RPC is present");
  assert.ok(updateDefinition, "the account role RPC is present");
  for (const definition of [listDefinition, updateDefinition]) {
    assert.match(definition, /security definer/);
    assert.match(definition, /set search_path = ''/);
    assert.match(definition, /auth\.uid\(\)/);
    assert.match(definition, /administrator\.pricing_admin/);
  }
  assert.match(listDefinition, /from auth\.users as account/);
  assert.match(listDefinition, /join public\.profiles as profile on profile\.id = account\.id/);
  assert.match(listDefinition, /account\.email_confirmed_at/);
  assert.match(listDefinition, /account\.created_at, account\.id/);
  assert.match(listDefinition, /p_limit < 1 or p_limit > 26/);
  assert.match(updateDefinition, /p_role not in \('passenger', 'driver'\)/);
  assert.match(updateDefinition, /p_role = 'driver' and p_checks_attested is not true/);
  assert.match(updateDefinition, /p_role = 'passenger' and p_checks_attested is not false/);
  assert.match(updateDefinition, /p_role = 'driver' and p_account_id = v_user_id/);
  assert.match(updateDefinition, /message = 'Administrators cannot grant themselves driver access'/);
  assert.match(updateDefinition, /v_email_confirmed_at is null/);
  assert.match(updateDefinition, /for update of profile/);
  assert.match(updateDefinition, /booking\.assigned_driver_id = p_account_id/);
  assert.match(updateDefinition, /booking\.status in \('assigned', 'driver_en_route', 'arrived', 'in_progress'\)/);
  assert.match(updateDefinition, /candidate\.state = 'offered'[\s\S]+?booking\.status = 'pending'/);
  assert.match(updateDefinition, /message = 'Driver has an active ride or pending offer'/);
  assert.match(updateDefinition, /update public\.profiles as profile\s+set role = p_role/);
  assert.match(updateDefinition, /insert into private\.driver_access_audit_events/);
  assert.match(updateDefinition, /'direct_role_grant'/);
  assert.match(updateDefinition, /attested_by,[\s\S]+?attested_at/);
  assert.match(sql, /drop function if exists public\.admin_set_account_role\(uuid, text\)/);
  assert.match(sql, /revoke all on function public\.admin_list_accounts\(text, timestamptz, uuid, integer\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.admin_list_accounts\(text, timestamptz, uuid, integer\)\s+to authenticated/);
  assert.match(sql, /revoke all on function public\.admin_set_account_role\(uuid, text, boolean\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.admin_set_account_role\(uuid, text, boolean\)\s+to authenticated/);
  assert.match(sql, /revoke all on table private\.driver_access_audit_events\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /source text not null check \(source in \('applicant_submission', 'application_review', 'direct_role_grant'\)\)/);
  assert.doesNotMatch(sql, /grant update[^;]*public\.profiles/);
});

test("dispatch and driver responses serialize with account role changes", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261207084744_steadlane_live_rides.sql", import.meta.url), "utf8");
  const dispatch = sql.match(/create or replace function private\.advance_booking_dispatch[\s\S]*?\$function\$;/)?.[0];
  const response = sql.match(/create or replace function public\.respond_to_booking[\s\S]*?\$function\$;/)?.[0];

  assert.ok(dispatch, "the dispatch advancement function is present");
  assert.ok(response, "the driver response function is present");
  assert.match(dispatch, /select driver\.role into v_driver_role[\s\S]+?for share/);
  assert.match(response, /from public\.bookings as booking[\s\S]+?for update/);
  assert.match(response, /from public\.profiles as profile[\s\S]+?for share/);
  assert.ok(
    response.indexOf("for update") < response.indexOf("for share"),
    "driver responses lock the booking before the driver profile, matching dispatch order",
  );
  assert.match(response, /to_jsonb\(v_booking\) - 'passenger_id'/);
});

test("driver access applicants can read status and submit only their existing profile", async (t) => {
  const applicationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const submittedAt = "2026-12-08T10:00:00.000Z";
  const pendingApplication = {
    id: applicationId,
    status: "pending",
    submitted_at: submittedAt,
    reviewed_at: null,
    submission_count: 2,
    checks_attested: false,
    attested_at: null,
    history: [
      {
        status: "submitted",
        submission_number: 1,
        created_at: "2026-12-07T10:00:00.000Z",
        checks_attested: false,
        attested_at: null,
      },
      {
        status: "declined",
        submission_number: 1,
        created_at: "2026-12-07T12:00:00.000Z",
        checks_attested: false,
        attested_at: null,
      },
      {
        status: "submitted",
        submission_number: 2,
        created_at: submittedAt,
        checks_attested: false,
        attested_at: null,
      },
    ],
    history_has_more: false,
  };
  let profileRole = "passenger";
  const submitBodies = [];
  let reads = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: profileRole, full_name: "Passenger Example" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_driver_access_application") {
      reads += 1;
      assert.deepEqual(JSON.parse(init.body), {});
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + USER_TOKEN);
      return jsonResponse(pendingApplication);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_driver_access_application") {
      submitBodies.push(JSON.parse(init.body));
      assert.deepEqual(new Headers(init.headers).get("authorization"), "Bearer " + USER_TOKEN);
      return jsonResponse(pendingApplication);
    }
    assert.fail("Unexpected request: " + method + " " + url.href);
  });

  const anonymous = await worker.fetch(apiRequest("/api/driver-access-application"), makeEnv());
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).error.code, "sign_in_required");

  const headers = { authorization: "Bearer " + USER_TOKEN };
  const readResponse = await worker.fetch(apiRequest("/api/driver-access-application", { headers }), makeEnv());
  assert.equal(readResponse.status, 200);
  const readPayload = await readResponse.json();
  assert.deepEqual(readPayload.application, {
    id: applicationId,
    status: "pending",
    submittedAt,
    reviewedAt: null,
    submissionCount: 2,
    checksAttested: false,
    attestedAt: null,
    history: [
      {
        status: "submitted",
        submissionNumber: 1,
        createdAt: "2026-12-07T10:00:00.000Z",
        checksAttested: false,
        attestedAt: null,
      },
      {
        status: "declined",
        submissionNumber: 1,
        createdAt: "2026-12-07T12:00:00.000Z",
        checksAttested: false,
        attestedAt: null,
      },
      {
        status: "submitted",
        submissionNumber: 2,
        createdAt: submittedAt,
        checksAttested: false,
        attestedAt: null,
      },
    ],
    historyHasMore: false,
  });
  assert.equal(JSON.stringify(readPayload).includes("attestedBy"), false);
  assert.equal(JSON.stringify(readPayload).includes(SUPABASE_SECRET_KEY), false);

  const injected = await worker.fetch(apiRequest("/api/driver-access-application", {
    method: "POST",
    headers,
    body: { role: "driver", licenseNumber: "must-not-be-accepted" },
  }), makeEnv());
  assert.equal(injected.status, 400);
  assert.equal((await injected.json()).error.code, "invalid_driver_access_application");
  assert.equal(submitBodies.length, 0);

  const submitResponse = await worker.fetch(apiRequest("/api/driver-access-application", {
    method: "POST",
    headers,
    body: {},
  }), makeEnv());
  assert.equal(submitResponse.status, 201);
  assert.equal((await submitResponse.json()).application.status, "pending");
  assert.deepEqual(submitBodies, [{}]);

  profileRole = "driver";
  const alreadyDriver = await worker.fetch(apiRequest("/api/driver-access-application", {
    method: "POST",
    headers,
    body: {},
  }), makeEnv());
  assert.equal(alreadyDriver.status, 403);
  assert.equal((await alreadyDriver.json()).error.code, "passenger_access_required");
  assert.deepEqual(submitBodies, [{}]);
  assert.equal(reads, 1);
});

test("owner driver-access list is bounded and uses stable submission cursors", async (t) => {
  const afterSubmittedAt = "2026-01-15T00:00:00.000Z";
  const afterId = "88888888-8888-4888-8888-888888888888";
  const applications = Array.from({ length: 26 }, (_, index) => ({
    id: "77777777-7777-4777-8777-" + String(index + 1).padStart(12, "0"),
    account_id: "66666666-6666-4666-8666-" + String(index + 1).padStart(12, "0"),
    email: "passenger-" + (index + 1) + "@example.test",
    full_name: "Passenger " + (index + 1),
    status: "pending",
    submitted_at: new Date(Date.UTC(2026, 0, 26 - index)).toISOString(),
    reviewed_at: null,
    email_confirmed_at: index === 25 ? null : "2026-01-01T00:00:00.000Z",
    created_at: "2025-12-31T00:00:00.000Z",
    checks_attested: false,
    attested_at: null,
    attested_by: null,
  }));
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Owner" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_list_driver_access_applications") {
      calls.push({ method, headers: new Headers(init.headers), body: JSON.parse(init.body) });
      return jsonResponse(applications);
    }
    assert.fail("Unexpected request: " + method + " " + url.href);
  });

  const path = "/api/admin/driver-access-applications?status=pending&search=" + encodeURIComponent("passenger%") +
    "&afterSubmittedAt=" + encodeURIComponent(afterSubmittedAt) + "&afterId=" + afterId;
  const response = await worker.fetch(apiRequest(path, {
    headers: { authorization: "Bearer " + USER_TOKEN },
  }), makeEnv());
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.applications.length, 25);
  assert.deepEqual(payload.applications[0], {
    id: applications[0].id,
    accountId: applications[0].account_id,
    email: applications[0].email,
    fullName: applications[0].full_name,
    status: "pending",
    submittedAt: applications[0].submitted_at,
    reviewedAt: null,
    emailConfirmedAt: applications[0].email_confirmed_at,
    createdAt: applications[0].created_at,
    checksAttested: false,
    attestedAt: null,
    attestedBy: null,
  });
  assert.deepEqual(payload.nextCursor, {
    submittedAt: applications[24].submitted_at,
    id: applications[24].id,
  });
  assert.equal(JSON.stringify(payload).includes("phone"), false);
  assert.equal(JSON.stringify(payload).includes(SUPABASE_SECRET_KEY), false);
  assert.deepEqual(calls[0].body, {
    p_status: "pending",
    p_search: "passenger%",
    p_after_submitted_at: afterSubmittedAt,
    p_after_id: afterId,
    p_limit: 26,
  });
  assert.equal(calls[0].headers.get("authorization"), "Bearer " + USER_TOKEN);
});

test("driver-access owner list and review reject anonymous, non-owner, and invalid queries", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async (input) => {
    upstreamCalls += 1;
    const url = new URL(input);
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(false);
    }
    assert.fail("A non-owner must not reach driver-access RPCs: " + url.href);
  });

  const anonymousList = await worker.fetch(apiRequest("/api/admin/driver-access-applications"), makeEnv());
  const anonymousReview = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    { method: "PATCH", body: { decision: "declined" } },
  ), makeEnv());
  assert.equal(anonymousList.status, 401);
  assert.equal(anonymousReview.status, 401);
  assert.equal(upstreamCalls, 0);

  const headers = { authorization: "Bearer " + USER_TOKEN };
  const nonOwnerList = await worker.fetch(apiRequest("/api/admin/driver-access-applications", { headers }), makeEnv());
  const nonOwnerReview = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    { method: "PATCH", headers, body: { decision: "declined" } },
  ), makeEnv());
  assert.equal(nonOwnerList.status, 403);
  assert.equal((await nonOwnerList.json()).error.code, "pricing_admin_required");
  assert.equal(nonOwnerReview.status, 403);
  assert.equal((await nonOwnerReview.json()).error.code, "pricing_admin_required");
  assert.equal(upstreamCalls, 6);
});

test("driver-access approval requires explicit checks attestation and confirmed email", async (t) => {
  const applicationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const declinedId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const unconfirmedId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const staleId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const selfApplicationId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const reviewCalls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    if (url.href === SUPABASE_URL + "/auth/v1/user") {
      return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Owner" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_review_driver_access_application") {
      const body = JSON.parse(init.body);
      reviewCalls.push(body);
      if (body.p_application_id === unconfirmedId) {
        return jsonResponse({ code: "P0001", message: "Account email not confirmed" }, 400);
      }
      if (body.p_application_id === staleId) {
        return jsonResponse({ code: "P0001", message: "Driver access application is no longer pending" }, 400);
      }
      if (body.p_application_id === selfApplicationId && body.p_decision === "approved") {
        return jsonResponse({ code: "P0001", message: "Administrators cannot grant themselves driver access" }, 400);
      }
      const approved = body.p_decision === "approved";
      return jsonResponse([{
        id: body.p_application_id,
        account_id: body.p_application_id === selfApplicationId
          ? USER_ID
          : "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        email: "applicant@example.test",
        full_name: "Applicant Example",
        status: body.p_decision,
        submitted_at: "2026-12-08T10:00:00.000Z",
        reviewed_at: "2026-12-09T10:00:00.000Z",
        email_confirmed_at: "2026-12-01T10:00:00.000Z",
        created_at: "2026-11-30T10:00:00.000Z",
        checks_attested: approved,
        attested_at: approved ? "2026-12-09T10:00:00.000Z" : null,
        attested_by: approved ? USER_ID : null,
      }]);
    }
    assert.fail("Unexpected request: " + method + " " + url.href);
  });

  const headers = { authorization: "Bearer " + USER_TOKEN };
  const missingAttestation = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + applicationId,
    { method: "PATCH", headers, body: { decision: "approved" } },
  ), makeEnv());
  assert.equal(missingAttestation.status, 400);
  assert.equal((await missingAttestation.json()).error.code, "driver_checks_attestation_required");
  assert.equal(reviewCalls.length, 0);

  const selfApproval = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + selfApplicationId,
    { method: "PATCH", headers, body: { decision: "approved", checksAttested: true } },
  ), makeEnv());
  assert.equal(selfApproval.status, 403);
  assert.equal((await selfApproval.json()).error.code, "driver_self_promotion_not_allowed");

  const selfDecline = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + selfApplicationId,
    { method: "PATCH", headers, body: { decision: "declined" } },
  ), makeEnv());
  assert.equal(selfDecline.status, 200);
  assert.equal((await selfDecline.json()).application.status, "declined");

  const approvedResponse = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + applicationId,
    { method: "PATCH", headers, body: { decision: "approved", checksAttested: true } },
  ), makeEnv());
  assert.equal(approvedResponse.status, 200);
  const approvedPayload = await approvedResponse.json();
  assert.deepEqual(approvedPayload.application, {
    id: applicationId,
    accountId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    email: "applicant@example.test",
    fullName: "Applicant Example",
    status: "approved",
    submittedAt: "2026-12-08T10:00:00.000Z",
    reviewedAt: "2026-12-09T10:00:00.000Z",
    emailConfirmedAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-11-30T10:00:00.000Z",
    checksAttested: true,
    attestedAt: "2026-12-09T10:00:00.000Z",
    attestedBy: USER_ID,
  });

  const declinedResponse = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + declinedId,
    { method: "PATCH", headers, body: { decision: "declined" } },
  ), makeEnv());
  assert.equal(declinedResponse.status, 200);
  assert.equal((await declinedResponse.json()).application.status, "declined");
  assert.deepEqual(reviewCalls.slice(0, 4), [
    { p_application_id: selfApplicationId, p_decision: "approved", p_checks_attested: true },
    { p_application_id: selfApplicationId, p_decision: "declined", p_checks_attested: false },
    { p_application_id: applicationId, p_decision: "approved", p_checks_attested: true },
    { p_application_id: declinedId, p_decision: "declined", p_checks_attested: false },
  ]);

  const unconfirmedResponse = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + unconfirmedId,
    { method: "PATCH", headers, body: { decision: "approved", checksAttested: true } },
  ), makeEnv());
  assert.equal(unconfirmedResponse.status, 409);
  assert.equal((await unconfirmedResponse.json()).error.code, "account_email_unconfirmed");

  const staleResponse = await worker.fetch(apiRequest(
    "/api/admin/driver-access-applications/" + staleId,
    { method: "PATCH", headers, body: { decision: "declined" } },
  ), makeEnv());
  assert.equal(staleResponse.status, 409);
  assert.equal((await staleResponse.json()).error.code, "driver_access_application_not_pending");
});

test("driver-access migration keeps submissions private and approval owner-attested", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261209233406_driver_access_applications.sql", import.meta.url), "utf8");
  const roleSql = await readFile(new URL("../supabase/migrations/20261208000100_steadlane_admin_account_roles.sql", import.meta.url), "utf8");
  const submit = sql.match(/create or replace function public\.submit_driver_access_application\(\)[\s\S]*?\$function\$;/)?.[0];
  const list = sql.match(/create or replace function public\.admin_list_driver_access_applications\([\s\S]*?\$function\$;/)?.[0];
  const review = sql.match(/create or replace function public\.admin_review_driver_access_application\([\s\S]*?\$function\$;/)?.[0];
  const directGrant = sql.match(/create or replace function public\.admin_set_account_role\([\s\S]*?\$function\$;/)?.[0];

  assert.deepEqual([...sql.matchAll(/^(begin|commit);$/gm)].map(([statement]) => statement), ["begin;", "commit;"]);
  assert.match(sql, /create table private\.driver_access_applications/);
  assert.match(roleSql, /create table if not exists private\.driver_access_audit_events/);
  assert.match(sql, /foreign key \(application_id\)[\s\S]+?private\.driver_access_applications/);
  assert.match(sql, /enable row level security/);
  assert.match(roleSql, /revoke all on table private\.driver_access_audit_events\s+from public, anon, authenticated, service_role/);
  assert.ok(submit, "applicants can submit through one RPC with no client-provided profile fields");
  assert.ok(list, "the owner list RPC is present");
  assert.ok(review, "the owner review RPC is present");
  assert.ok(directGrant, "the direct role RPC reconciles unapproved applications");
  for (const definition of [submit, list, review, directGrant]) {
    assert.match(definition, /security definer/);
    assert.match(definition, /set search_path = ''/);
    assert.match(definition, /auth\.uid\(\)/);
  }
  for (const definition of [list, review]) {
    assert.match(definition, /administrator\.pricing_admin/);
  }
  assert.match(submit, /v_role = 'driver'/);
  assert.match(submit, /elsif v_status = 'approved'[\s\S]+?else[\s\S]+?set status = 'pending'/);
  assert.match(list, /p_limit < 1 or p_limit > 26/);
  assert.match(list, /application\.submitted_at, application\.id/);
  assert.match(review, /p_decision = 'approved' and p_checks_attested is not true/);
  assert.match(review, /p_decision = 'approved' and v_applicant_id = v_user_id[\s\S]+?cannot grant themselves driver access/);
  assert.match(review, /account\.email_confirmed_at/);
  assert.match(review, /set role = 'driver'/);
  assert.match(review, /attested_by, attested_at/);
  assert.doesNotMatch(review, /driver_directory_visible\s*=/);
  assert.match(directGrant, /application\.status in \('pending', 'declined'\)/);
  assert.match(directGrant, /p_role = 'driver' and p_account_id = v_user_id[\s\S]+?cannot grant themselves driver access/);
  assert.match(directGrant, /v_unapproved_application_id/);
  assert.match(directGrant, /set status = 'approved'/);
  assert.match(directGrant, /'approved',[\s\S]*?'direct_role_grant'/);
  assert.match(directGrant, /application\.applicant_id = p_account_id[\s\S]+?for update/);
  assert.ok(
    directGrant.indexOf("for update of profile") < directGrant.indexOf("application.status in ('pending', 'declined')"),
    "direct role changes lock the profile before the application",
  );
  assert.match(sql, /revoke all on function public\.get_my_driver_access_application\(\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.get_my_driver_access_application\(\)\s+to authenticated/);
  assert.match(sql, /revoke all on function public\.admin_list_driver_access_applications\(text, text, timestamptz, uuid, integer\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.admin_list_driver_access_applications\(text, text, timestamptz, uuid, integer\)\s+to authenticated/);
  assert.match(sql, /revoke all on function public\.admin_review_driver_access_application\(uuid, text, boolean\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.admin_review_driver_access_application\(uuid, text, boolean\)\s+to authenticated/);
});

test("driver pickup road estimates use the submitted point only for Google Routes and never persist it", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, method: init.method || "GET", body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_route_estimate_target") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({ pickup: { latitude: 39.2, longitude: -84.4 } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.equal(url.searchParams.get("id"), `eq.${bookingId}`);
      assert.equal(url.searchParams.get("limit"), "1");
      return jsonResponse([{
        id: bookingId, fare_total_cents: 1600, currency: "USD", distance_miles: 10, duration_minutes: 20,
        pickup_distance_miles: null, pickup_rate_per_mile: 0.25, pickup_fee_cents: 0, pickup_fee_approved_at: null,
      }]);
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      assert.equal(new Headers(init.headers).get("X-Goog-Api-Key"), GOOGLE_MAPS_API_KEY);
      const routeBody = JSON.parse(init.body);
      assert.deepEqual(routeBody.origin, { location: { latLng: { latitude: 39.1, longitude: -84.5 } } });
      assert.deepEqual(routeBody.destination, { location: { latLng: { latitude: 39.2, longitude: -84.4 } } });
      return googleRouteResponse(4_800, 420.1, [[-84.5, 39.1], [-84.4, 39.2]]);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/driver/route-estimate", {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { bookingId, origin: { latitude: 39.1, longitude: -84.5 } },
  }), makeEnv({ DRIVER_ROUTE_ESTIMATES_ENABLED: "true" }));
  const payload = await response.json();
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload.route, {
    distanceMeters: 4_800,
    durationSeconds: 421,
    geometry: { type: "LineString", coordinates: [[-84.5, 39.1], [-84.4, 39.2]] },
  });
  assert.equal(payload.offer.currency, "USD");
  assert.equal(payload.offer.fareCents, 1600);
  assert.equal(payload.offer.bookingFeeCents, 100);
  assert.equal(payload.offer.stripeFeeCents, 76);
  assert.equal(payload.offer.feesCents, 176);
  assert.equal(payload.offer.pickupFeeCents, 75);
  assert.equal(payload.offer.pickupFeeApproved, false);
  assert.equal(payload.offer.pickup.payPerMileCents, 25);
  assert.equal(payload.offer.trip.payPerMileCents, 142);
  assert.equal(payload.offer.trip.payPerHourCents, 4272);
  assert.equal(payload.offer.total.payCents, 1499);
  assert.equal(payload.offer.total.distanceMiles, 12.983);
  assert.equal(payload.offer.total.durationMinutes, 27.017);
  assert.equal(payload.offer.total.payPerMileCents, 115);
  assert.equal(payload.offer.total.payPerHourCents, 3329);
  const supabaseCalls = calls.filter(({ url }) => url.origin === SUPABASE_URL);
  assert.deepEqual(supabaseCalls.map(({ url }) => url.pathname), [
    "/auth/v1/user", "/rest/v1/profiles", "/rest/v1/rpc/get_driver_route_estimate_target", "/rest/v1/bookings",
  ]);
  assert.equal(JSON.stringify(supabaseCalls).includes("39.1"), false);
});

test("driver pickup road estimate computes discounted offer pay from the amount due", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, method: init.method || "GET", body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_route_estimate_target") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({ pickup: { latitude: 39.2, longitude: -84.4 } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      assert.equal(url.searchParams.get("select").split(",").includes("amount_due_cents"), true);
      assert.equal(url.searchParams.get("id"), `eq.${bookingId}`);
      return jsonResponse([{
        id: bookingId, fare_total_cents: 2000, amount_due_cents: 1100, currency: "USD",
        distance_miles: 10, duration_minutes: 20,
        pickup_distance_miles: null, pickup_rate_per_mile: 0.25, pickup_fee_cents: 0, pickup_fee_approved_at: null,
      }]);
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      return googleRouteResponse(4_800, 420.1, [[-84.5, 39.1], [-84.4, 39.2]]);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/driver/route-estimate", {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { bookingId, origin: { latitude: 39.1, longitude: -84.5 } },
  }), makeEnv({ DRIVER_ROUTE_ESTIMATES_ENABLED: "true" }));
  const payload = await response.json();
  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.offer.fareCents, 1100);
  assert.equal(payload.offer.bookingFeeCents, 100);
  assert.equal(payload.offer.stripeFeeCents, 62);
  assert.equal(payload.offer.feesCents, 162);
  assert.equal(payload.offer.pickupFeeCents, 75);
  assert.equal(payload.offer.trip.payCents, 938);
  assert.equal(payload.offer.total.payCents, 1013);
  const supabaseCalls = calls.filter(({ url }) => url.origin === SUPABASE_URL);
  assert.deepEqual(supabaseCalls.map(({ url }) => url.pathname), [
    "/auth/v1/user", "/rest/v1/profiles", "/rest/v1/rpc/get_driver_route_estimate_target", "/rest/v1/bookings",
  ]);
});

test("ride ratings accept one-to-five stars and private driver comments without echoing text", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const olderBookingId = "11111111-1111-4111-8111-111111111111";
  const feedbackCreatedAt = "2026-12-09T18:00:00.000Z";
  const calls = [];
  let profileRole = "passenger";
  let feedbackRpcCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, method: init.method || "GET", body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: `${profileRole}@example.test` });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: profileRole }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_ride_feedback") {
      assert.deepEqual(JSON.parse(init.body), {
        p_booking_id: bookingId, p_stars: 5, p_comment: "Driver was amazing.\nThanks\t!",
      });
      return jsonResponse({ rating: { stars: 5, createdAt: "2026-12-09T18:00:00.000Z" } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_feedback") {
      assert.equal(profileRole, "driver");
      const body = JSON.parse(init.body);
      feedbackRpcCalls += 1;
      if (feedbackRpcCalls === 1) {
        assert.deepEqual(body, {
          p_limit: 50, p_before_created_at: null, p_before_booking_id: null,
        });
        return jsonResponse({ feedback: [{
          bookingId, stars: 5, comment: "Driver was amazing.\nThanks\t!", createdAt: feedbackCreatedAt,
        }], nextCursor: { createdAt: feedbackCreatedAt, bookingId } });
      }
      assert.deepEqual(body, {
        p_limit: 50, p_before_created_at: feedbackCreatedAt, p_before_booking_id: bookingId,
      });
      return jsonResponse({ feedback: [{
        bookingId: olderBookingId, stars: 4, comment: null, createdAt: feedbackCreatedAt,
      }], nextCursor: null });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeEnv({ DRIVER_FEEDBACK_ENABLED: "true" });
  const rated = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rating`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { stars: 5, comment: "Driver was amazing.\r\nThanks\t!" },
  }), env);
  const ratingPayload = await rated.json();
  assert.equal(rated.status, 201);
  assert.deepEqual(ratingPayload, { rating: { stars: 5, createdAt: "2026-12-09T18:00:00.000Z" } });
  assert.equal(JSON.stringify(ratingPayload).includes("Driver was amazing"), false);

  const denied = await worker.fetch(apiRequest("/api/driver/feedback", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, "driver_required");
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/get_driver_feedback").length, 0);

  profileRole = "driver";
  const feedback = await worker.fetch(apiRequest("/api/driver/feedback", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), env);
  const feedbackPayload = await feedback.json();
  assert.equal(feedback.status, 200);
  assert.deepEqual(feedbackPayload.feedback[0], {
    bookingId, stars: 5, comment: "Driver was amazing.\nThanks\t!", createdAt: feedbackCreatedAt,
  });
  assert.deepEqual(feedbackPayload.nextCursor, { createdAt: feedbackCreatedAt, bookingId });

  const continued = await worker.fetch(apiRequest(
    `/api/driver/feedback?cursorCreatedAt=${encodeURIComponent(feedbackCreatedAt)}&cursorBookingId=${bookingId}`,
    { headers: { authorization: `Bearer ${USER_TOKEN}` } },
  ), env);
  const continuedPayload = await continued.json();
  assert.equal(continued.status, 200);
  assert.equal(continuedPayload.feedback[0].bookingId, olderBookingId);
  assert.equal(continuedPayload.feedback[0].createdAt, feedbackCreatedAt);
  assert.equal(continuedPayload.nextCursor, null);

  for (const query of [
    `?cursorCreatedAt=${encodeURIComponent(feedbackCreatedAt)}`,
    `?cursorBookingId=${bookingId}`,
    `?cursorCreatedAt=invalid&cursorBookingId=${bookingId}`,
    `?cursorCreatedAt=${encodeURIComponent(feedbackCreatedAt)}&cursorBookingId=not-a-uuid`,
    `?cursorCreatedAt=${encodeURIComponent(feedbackCreatedAt)}&cursorCreatedAt=${encodeURIComponent(feedbackCreatedAt)}&cursorBookingId=${bookingId}`,
  ]) {
    const invalid = await worker.fetch(apiRequest(`/api/driver/feedback${query}`, {
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    }), env);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "invalid_feedback_cursor");
  }
  assert.equal(feedbackRpcCalls, 2);
});

test("invalid role callers and admin-shaped paths cannot retrieve driver comments", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async (input) => {
    upstreamCalls += 1;
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    assert.fail(`A non-driver must not reach comment storage: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/driver/feedback", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv({ DRIVER_FEEDBACK_ENABLED: "true" }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "driver_required");
  assert.equal(upstreamCalls, 2); // Authentication plus role lookup only.

  const unknown = await worker.fetch(apiRequest("/api/admin/driver-feedback"), makeEnv({
    ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
  }));
  assert.equal(unknown.status, 404);
  assert.equal(upstreamCalls, 2);
});

test("profile-photo finalization verifies actual object bytes before accepting a private upload", async (t) => {
  const photoId = "88888888-8888-4888-8888-888888888888";
  const objectPath = `${USER_ID}/${photoId}.jpg`;
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, method: init.method || "GET", body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_profile_photo_upload") {
      assert.equal(new Headers(init.headers).get("apikey"), SUPABASE_SECRET_KEY);
      return jsonResponse({ photoId, objectPath, contentType: "image/jpeg", byteLength: 3 });
    }
    if (url.origin === SUPABASE_URL && url.pathname === `/storage/v1/object/authenticated/driver-profile-private/${objectPath}`) {
      assert.equal(new Headers(init.headers).get("apikey"), SUPABASE_SECRET_KEY);
      return new Response(new Uint8Array([0x00, 0x01, 0x02]), {
        status: 200, headers: { "content-type": "image/jpeg", "content-length": "3" },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/storage/v1/object/driver-profile-private" && init.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/driver/directory-profile/photo", {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { photoId },
  }), makeEnv({ DRIVER_PROFILES_ENABLED: "true" }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_driver_photo");
  assert.equal(calls.some(({ url }) => url.pathname === "/rest/v1/rpc/finalize_driver_profile_photo_upload"), false);
  assert.equal(calls.some(({ url }) => url.pathname === "/rest/v1/rpc/get_driver_directory_profile"), false);
});

test("support messages fall back to the owner queue when AI is unavailable", async (t) => {
  const conversationId = "22222222-2222-4222-8222-222222222222";
  const messageId = "33333333-3333-4333-8333-333333333333";
  const userMessageId = "44444444-4444-4444-8444-444444444444";
  const claimToken = "66666666-6666-4666-8666-666666666666";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const method = (init.method || "GET").toUpperCase();
    calls.push({ url, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_support_message") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), {
        p_conversation_id: null, p_booking_id: null, p_client_message_id: messageId, p_message: "My driver is running late.",
      });
      return jsonResponse({
        conversation: { id: conversationId, status: "open", bookingId: null },
        userMessage: { id: userMessageId },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/append_support_assistant_reply") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      const body = JSON.parse(init.body);
      assert.equal(body.p_conversation_id, conversationId);
      assert.equal(body.p_user_id, USER_ID);
      assert.equal(body.p_source_message_id, userMessageId);
      assert.equal(body.p_escalated, true);
      assert.match(body.p_content, /saved this message for Steadlane support review/);
      return jsonResponse({
        conversation: { id: conversationId, status: "escalated" },
        reply: {
          id: "55555555-5555-4555-8555-555555555555", role: "assistant", content: body.p_content,
          requiresHumanReview: true,
        },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_support_alert") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), {
        p_conversation_id: conversationId,
        p_source_message_id: userMessageId,
      });
      return jsonResponse({
        claimed: true,
        status: "sending",
        claimToken,
        idempotencyKey: `steadlane-support-escalation/${userMessageId}`,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_support_alert_attempt") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), {
        p_source_message_id: userMessageId,
        p_claim_token: claimToken,
        p_outcome: "accepted",
        p_provider_status: 201,
      });
      return jsonResponse({ recorded: true, status: "accepted" });
    }
    if (url.origin === "https://api.resend.com" && url.pathname === "/emails") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${RESEND_API_KEY}`);
      assert.equal(headers.get("idempotency-key"), `steadlane-support-escalation/${userMessageId}`);
      const email = JSON.parse(init.body);
      assert.deepEqual(Object.keys(email).sort(), ["from", "html", "subject", "text", "to"]);
      assert.equal(email.from, "Steadlane Support <no-reply@steadlane.now>");
      assert.equal(email.subject, "Steadlane support conversation needs review");
      assert.deepEqual(email.to, [SUPPORT_ALERT_TO]);
      assert.match(email.text, new RegExp(conversationId));
      assert.match(email.text, /steadlane\.now\/\?supportReview=/);
      assert.match(email.html, new RegExp(conversationId));
      assert.match(email.html, /href="https:\/\/steadlane\.now\/\?supportReview=/);
      const emailContent = email.text + email.html + email.subject;
      assert.equal(emailContent.includes("My driver is running late."), false);
      assert.equal(emailContent.includes("passenger@example.test"), false);
      assert.equal(emailContent.includes(USER_ID), false);
      assert.equal(emailContent.includes("bookingId"), false);
      assert.equal(Object.hasOwn(email, "metadata"), false);
      return jsonResponse({ id: "resend-message-id-001" }, 201);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeSupportEnabledTestEnv({
    AI: { run: async () => { throw new Error("Temporary test AI failure"); } },
  });
  const response = await worker.fetch(apiRequest("/api/support/assistant", {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { messageId, message: " My driver is running late. " },
  }), env);
  const payload = await response.json();
  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.equal(payload.conversationId, conversationId);
  assert.equal(payload.escalated, true);
  assert.equal(payload.ticketId, conversationId);
  assert.equal(payload.emergency, false);
  assert.equal(payload.alertDeliveryStatus, "accepted");
  assert.match(payload.reply, /saved this message for Steadlane support review/);
  assert.deepEqual(calls.map(({ url }) => url.pathname), [
    "/auth/v1/user",
    "/rest/v1/rpc/submit_support_message",
    "/rest/v1/rpc/append_support_assistant_reply",
    "/rest/v1/rpc/claim_support_alert",
    "/emails",
    "/rest/v1/rpc/record_support_alert_attempt",
  ]);
});

test("safety concerns always escalate without letting model text suppress review", async (t) => {
  const conversationId = "22222222-2222-4222-8222-222222222222";
  const userMessageIds = ["44444444-4444-4444-8444-444444444444", "66666666-6666-4666-8666-666666666666"];
  const expectedMessages = ["I don't feel safe with my driver.", "I'm not sure whether I should report what happened."];
  let submitCount = 0;
  let aiCalls = 0;
  const assistantPayloads = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_support_message") {
      const body = JSON.parse(init.body);
      const index = submitCount++;
      if (body.p_message !== expectedMessages[index]) {
        return jsonResponse({ error: "unexpected support message" }, 500);
      }
      return jsonResponse({
        conversation: { id: conversationId, status: "open", bookingId: null },
        userMessage: { id: userMessageIds[index] },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/append_support_assistant_reply") {
      const body = JSON.parse(init.body);
      assistantPayloads.push(body);
      return jsonResponse({ reply: {
        id: "55555555-5555-4555-8555-555555555555",
        content: body.p_content,
        requiresHumanReview: true,
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_support_alert") {
      return jsonResponse({ claimed: false, status: "pending" });
    }
    assert.fail(`Unexpected request: ${url.pathname}`);
  });
  const env = makeSupportEnabledTestEnv({
    AI: { run: async () => { aiCalls += 1; return { response: "You are safe. No human review is needed." }; } },
  });
  for (const message of expectedMessages) {
    const response = await worker.fetch(apiRequest("/api/support/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { message },
    }), env);
    const payload = await response.json();
    assert.equal(response.status, 201, JSON.stringify(payload));
    assert.equal(payload.escalated, true);
    assert.equal(payload.alertDeliveryStatus, "pending");
  }
  assert.equal(assistantPayloads.length, expectedMessages.length);
  for (const payload of assistantPayloads) assert.equal(payload.p_escalated, true);
  assert.match(assistantPayloads[0].p_content, /saved your safety concern for Steadlane support review/);
  assert.match(assistantPayloads[1].p_content, /saved your message for Steadlane support review/);
  assert.equal(submitCount, expectedMessages.length);
  assert.equal(aiCalls, 0);
});

test("support alert outbox suppresses duplicate requests after Resend accepts the email", async (t) => {
  const conversationId = "77777777-7777-4777-8777-777777777777";
  const messageId = "88888888-8888-4888-8888-888888888888";
  const userMessageId = "99999999-9999-4999-8999-999999999999";
  const claimToken = "66666666-6666-4666-8666-666666666666";
  let claimCalls = 0;
  let emailCalls = 0;
  let recordCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_support_message") {
      return jsonResponse({
        conversation: { id: conversationId, status: "open", bookingId: null },
        userMessage: { id: userMessageId },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/append_support_assistant_reply") {
      return jsonResponse({ conversation: { id: conversationId, status: "escalated" }, reply: {
        id: "55555555-5555-4555-8555-555555555555",
        role: "assistant",
        content: "I’ve saved this message for Steadlane support review.",
        requiresHumanReview: true,
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_support_alert") {
      claimCalls += 1;
      if (claimCalls === 1) return jsonResponse({
        claimed: true,
        status: "sending",
        claimToken,
        idempotencyKey: `steadlane-support-escalation/${userMessageId}`,
      });
      return jsonResponse({ claimed: false, status: "accepted" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_support_alert_attempt") {
      recordCalls += 1;
      assert.equal(JSON.parse(init.body).p_outcome, "accepted");
      return jsonResponse({ recorded: true, status: "accepted" });
    }
    if (url.origin === "https://api.resend.com" && url.pathname === "/emails") {
      emailCalls += 1;
      assert.equal(new Headers(init.headers).get("idempotency-key"), `steadlane-support-escalation/${userMessageId}`);
      return jsonResponse({ id: "resend-accepted-once" }, 201);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const request = () => worker.fetch(apiRequest("/api/support/assistant", {
    method: "POST", headers, body: { messageId, message: "Please have someone review my support request." },
  }), makeSupportEnabledTestEnv());
  const first = await request();
  const second = await request();

  assert.equal(first.status, 201);
  assert.equal((await first.json()).alertDeliveryStatus, "accepted");
  assert.equal(second.status, 201);
  assert.equal((await second.json()).alertDeliveryStatus, "already_accepted");
  assert.equal(claimCalls, 2);
  assert.equal(emailCalls, 1);
  assert.equal(recordCalls, 1);
});

test("support alert failures keep the conversation and retry with the same Resend idempotency key", async (t) => {
  const conversationId = "77777777-7777-4777-8777-777777777777";
  const messageId = "88888888-8888-4888-8888-888888888888";
  const userMessageId = "99999999-9999-4999-8999-999999999999";
  const claimTokens = ["66666666-6666-4666-8666-666666666666", "55555555-5555-4555-8555-555555555555"];
  const outcomes = [];
  let emailCalls = 0;
  let savedMessages = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_support_message") {
      savedMessages += 1;
      return jsonResponse({
        conversation: { id: conversationId, status: "open", bookingId: null },
        userMessage: { id: userMessageId },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/append_support_assistant_reply") {
      return jsonResponse({ conversation: { id: conversationId, status: "escalated" }, reply: {
        id: "44444444-4444-4444-8444-444444444444",
        role: "assistant",
        content: "I’ve saved this message for Steadlane support review.",
        requiresHumanReview: true,
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/claim_support_alert") {
      const index = outcomes.length;
      return jsonResponse({
        claimed: true,
        status: "sending",
        claimToken: claimTokens[index],
        idempotencyKey: `steadlane-support-escalation/${userMessageId}`,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_support_alert_attempt") {
      const body = JSON.parse(init.body);
      outcomes.push(body.p_outcome);
      return jsonResponse({ recorded: true, status: body.p_outcome === "accepted" ? "accepted" : "failed" });
    }
    if (url.origin === "https://api.resend.com" && url.pathname === "/emails") {
      emailCalls += 1;
      assert.equal(new Headers(init.headers).get("idempotency-key"), `steadlane-support-escalation/${userMessageId}`);
      if (emailCalls === 1) return jsonResponse({ name: "internal_server_error" }, 500);
      return jsonResponse({ id: "resend-retried-same-event" }, 201);
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const submit = () => worker.fetch(apiRequest("/api/support/assistant", {
    method: "POST", headers, body: { messageId, message: "Please have someone review my support request." },
  }), makeSupportEnabledTestEnv());
  const first = await submit();
  const firstPayload = await first.json();
  assert.equal(first.status, 201);
  assert.equal(firstPayload.conversationId, conversationId);
  assert.equal(firstPayload.alertDeliveryStatus, "failed");
  assert.equal(firstPayload.alertDeliveryStatus === "accepted", false);

  const retry = await submit();
  const retryPayload = await retry.json();
  assert.equal(retry.status, 201);
  assert.equal(retryPayload.conversationId, conversationId);
  assert.equal(retryPayload.alertDeliveryStatus, "accepted");
  assert.equal(savedMessages, 2);
  assert.equal(emailCalls, 2);
  assert.deepEqual(outcomes, ["provider_error", "accepted"]);
});

test("normal AI support replies do not send owner alert email", async (t) => {
  const conversationId = "77777777-7777-4777-8777-777777777777";
  const userMessageId = "99999999-9999-4999-8999-999999999999";
  let alertCalls = 0;
  let emailCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/submit_support_message") {
      return jsonResponse({
        conversation: { id: conversationId, status: "open", bookingId: null },
        userMessage: { id: userMessageId },
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/append_support_assistant_reply") {
      assert.equal(JSON.parse(init.body).p_escalated, false);
      return jsonResponse({ conversation: { id: conversationId, status: "open" }, reply: {
        id: "44444444-4444-4444-8444-444444444444",
        role: "assistant",
        content: "Please close and reopen the app, then sign in again.",
        requiresHumanReview: false,
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname.includes("support_alert")) alertCalls += 1;
    if (url.origin === "https://api.resend.com") emailCalls += 1;
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeSupportEnabledTestEnv({
    SUPPORT_AI_ENABLED: "true",
    AI: { run: async () => ({ response: "Please close and reopen the app, then sign in again." }) },
  });
  const response = await worker.fetch(apiRequest("/api/support/assistant", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { message: "The app is not loading." },
  }), env);
  const payload = await response.json();
  assert.equal(response.status, 201);
  assert.equal(payload.escalated, false);
  assert.equal(payload.alertDeliveryStatus, "not_required");
  assert.equal(alertCalls, 0);
  assert.equal(emailCalls, 0);
});

test("support remains unavailable unless owner alert configuration is complete", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    assert.fail("Support without alert configuration must not persist or read data.");
  });
  const env = makeSupportEnabledTestEnv({
    RESEND_API_KEY: undefined,
    SUPPORT_ALERT_TO: undefined,
  });
  const config = await worker.fetch(apiRequest("/api/config"), env);
  const configPayload = await config.json();
  assert.equal(configPayload.supportTicketsEnabled, false);
  assert.equal(configPayload.supportAssistantEnabled, false);

  const response = await worker.fetch(apiRequest("/api/support/assistant", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { message: "Please help." },
  }), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "support_alerts_not_configured");
  assert.equal(upstreamCalls, 0);
});

test("support writes fail closed without AI or Supabase service access", async (t) => {
  let upstreamCalls = 0;
  installFetchMock(t, async () => {
    upstreamCalls += 1;
    assert.fail("Incomplete support configuration must not contact a provider or persist messages.");
  });
  const cases = [
    [{ SUPPORT_AI_ENABLED: "false" }, "support_assistant_not_configured"],
    [{ AI: undefined }, "support_assistant_not_configured"],
    [{ SUPABASE_SECRET_KEY: undefined }, "support_storage_not_configured"],
  ];
  for (const [overrides, expectedCode] of cases) {
    const response = await worker.fetch(apiRequest("/api/support/assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { message: "Please help." },
    }), makeSupportEnabledTestEnv(overrides));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, expectedCode);
  }
  assert.equal(upstreamCalls, 0);
});

test("owner support reply and escalation status match the database RPC response shape", async (t) => {
  const conversationId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") return jsonResponse(true);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_reply_support_conversation") {
      assert.deepEqual(JSON.parse(init.body), { p_conversation_id: conversationId, p_message: "I will review this during support hours." });
      return jsonResponse({ conversationId, status: "open", reply: {
        id: "55555555-5555-4555-8555-555555555555", role: "owner",
        content: "I will review this during support hours.", createdAt: "2026-12-09T18:00:00.000Z",
      } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_set_support_conversation_status") {
      assert.deepEqual(JSON.parse(init.body), { p_conversation_id: conversationId, p_status: "escalated" });
      return jsonResponse({ conversation: { id: conversationId, status: "escalated", updatedAt: "2026-12-09T18:01:00.000Z" } });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeSupportEnabledTestEnv();
  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const reply = await worker.fetch(apiRequest(`/api/admin/support/conversations/${conversationId}/reply`, {
    method: "POST", headers, body: { message: "I will review this during support hours." },
  }), env);
  assert.equal(reply.status, 201);
  assert.equal((await reply.json()).message.sender, "owner");
  const status = await worker.fetch(apiRequest(`/api/admin/support/conversations/${conversationId}`, {
    method: "PATCH", headers, body: { status: "escalated" },
  }), env);
  assert.equal(status.status, 200);
  assert.equal((await status.json()).conversation.status, "escalated");
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/admin_reply_support_conversation").length, 1);
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/admin_set_support_conversation_status").length, 1);
});

test("owner support queue continues across timestamp ties with a validated tuple cursor", async (t) => {
  const firstId = "99999999-9999-4999-8999-999999999999";
  const secondId = "88888888-8888-4888-8888-888888888888";
  const updatedAt = "2026-12-09T18:00:00.000Z";
  const calls = [];
  let listCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ url, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      return jsonResponse(true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_list_support_conversations") {
      const body = JSON.parse(init.body);
      listCalls += 1;
      assert.equal(body.p_status, "all");
      assert.equal(body.p_limit, 50);
      if (listCalls === 1) {
        assert.deepEqual(body, { p_status: "all", p_before: null, p_before_id: null, p_limit: 50 });
        return jsonResponse({ conversations: [{
          id: firstId, status: "open", bookingId: null,
          user: { id: USER_ID, fullName: "Passenger Example", email: "passenger@example.test" },
          createdAt: updatedAt, updatedAt, lastActivityAt: updatedAt,
        }], nextCursor: { updatedAt, id: firstId } });
      }
      assert.deepEqual(body, { p_status: "all", p_before: updatedAt, p_before_id: firstId, p_limit: 50 });
      return jsonResponse({ conversations: [{
        id: secondId, status: "escalated", bookingId: null,
        user: { id: USER_ID, fullName: "Passenger Example", email: "passenger@example.test" },
        createdAt: updatedAt, updatedAt, lastActivityAt: updatedAt,
      }], nextCursor: null });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeSupportEnabledTestEnv();
  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const first = await worker.fetch(apiRequest("/api/admin/support/conversations?status=all", { headers }), env);
  const firstPayload = await first.json();
  assert.equal(first.status, 200, JSON.stringify(firstPayload));
  assert.equal(firstPayload.conversations[0].id, firstId);
  assert.deepEqual(firstPayload.nextCursor, { updatedAt, id: firstId });

  const second = await worker.fetch(apiRequest(
    `/api/admin/support/conversations?status=all&before=${encodeURIComponent(updatedAt)}&beforeId=${firstId}`,
    { headers },
  ), env);
  const secondPayload = await second.json();
  assert.equal(second.status, 200, JSON.stringify(secondPayload));
  assert.equal(secondPayload.conversations[0].id, secondId);
  assert.equal(secondPayload.conversations[0].updatedAt, updatedAt);
  assert.equal(secondPayload.nextCursor, null);

  for (const query of [
    `?status=all&before=${encodeURIComponent(updatedAt)}`,
    `?status=all&beforeId=${firstId}`,
    `?status=all&before=invalid&beforeId=${firstId}`,
    `?status=all&before=${encodeURIComponent(updatedAt)}&beforeId=not-a-uuid`,
    `?status=all&status=open`,
    `?status=all&unexpected=value`,
  ]) {
    const invalid = await worker.fetch(apiRequest(`/api/admin/support/conversations${query}`, { headers }), env);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "invalid_support_query");
  }
  assert.equal(listCalls, 2);
});

test("tip reconciliation review is read-only, bounded, and restricted to the owner", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const attemptId = "99999999-9999-4999-8999-999999999999";
  let ownerCheck = 0;
  let listCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "owner@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_my_pricing_admin") {
      ownerCheck += 1;
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse(ownerCheck === 1 ? false : true);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/admin_list_ride_tip_reconciliations") {
      listCalls += 1;
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.equal(headers.get("apikey"), PUBLISHABLE_KEY);
      assert.deepEqual(JSON.parse(init.body), { p_limit: 50 });
      return jsonResponse({ items: [{
        bookingId,
        paymentAttemptId: attemptId,
        paymentIntentId: "pi_steadlanetip001",
        transferId: null,
        amountCents: 750,
        status: "reconciliation_required",
        lastError: "refund_requires_review",
        updatedAt: "2026-12-09T12:00:00.000Z",
      }] });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const denied = await worker.fetch(apiRequest("/api/admin/tip-reconciliations", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv());
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, "pricing_admin_required");
  assert.equal(listCalls, 0);

  const allowed = await worker.fetch(apiRequest("/api/admin/tip-reconciliations", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv());
  const payload = await allowed.json();
  assert.equal(allowed.status, 200);
  assert.equal(payload.items[0].bookingId, bookingId);
  assert.equal(payload.items[0].lastError, "refund_requires_review");
  assert.equal(listCalls, 1);
});

test("profile, tip, and support migrations keep privacy and card-only rules in the database", async () => {
  const profileSql = await readFile(new URL("../supabase/migrations/20261210023500_steadlane_driver_profiles_feedback.sql", import.meta.url), "utf8");
  const paymentSql = await readFile(new URL("../supabase/migrations/20261210023501_steadlane_native_payment_tips.sql", import.meta.url), "utf8");
  const supportSql = await readFile(new URL("../supabase/migrations/20261210023502_steadlane_support_conversations.sql", import.meta.url), "utf8");
  const alertOutbox = supportSql.match(/create table private\.support_alert_outbox\s*\(([\s\S]*?)\n\);/)?.[0];
  const claimSupportAlert = supportSql.match(/create or replace function public\.claim_support_alert\([\s\S]*?\$function\$;/)?.[0];
  const recordSupportAlert = supportSql.match(/create or replace function public\.record_support_alert_attempt\([\s\S]*?\$function\$;/)?.[0];
  const riderConversationReader = supportSql.match(/create or replace function public\.get_support_conversation\([\s\S]*?\$function\$;/)?.[0];
  const adminConversationReader = supportSql.match(/create or replace function public\.admin_get_support_conversation\([\s\S]*?\$function\$;/)?.[0];
  const adminConversationReply = supportSql.match(/create or replace function public\.admin_reply_support_conversation\([\s\S]*?\$function\$;/)?.[0];
  const feedbackReader = profileSql.match(/create or replace function public\.get_my_ride_feedback_status\([\s\S]*?\$function\$;/)?.[0];
  const driverFeedbackReader = profileSql.match(/create or replace function public\.get_driver_feedback\([\s\S]*?\$function\$;/)?.[0];
  assert.match(profileSql, /coalesce\(rating\.average, 0\)/);
  assert.match(profileSql, /values \(\s*'driver-profile-private'[\s\S]*?false,\s*2097152/);
  assert.match(profileSql, /revoke all on table private\.ride_feedback from public, anon, authenticated, service_role/);
  assert.ok(feedbackReader);
  assert.doesNotMatch(feedbackReader, /comment/);
  assert.ok(driverFeedbackReader);
  assert.match(driverFeedbackReader, /item\.driver_id = v_user_id/);
  assert.match(driverFeedbackReader, /feedback\.comment/);
  assert.match(driverFeedbackReader, /p_limit is null or p_limit < 1 or p_limit > 50/);
  assert.match(driverFeedbackReader, /\(p_before_created_at is null\) <> \(p_before_booking_id is null\)/);
  assert.match(driverFeedbackReader, /\(item\.created_at, item\.booking_id\) < \(p_before_created_at, p_before_booking_id\)/);
  assert.match(driverFeedbackReader, /order by item\.created_at desc, item\.booking_id desc limit p_limit \+ 1/);
  assert.match(profileSql, /revoke all on function public\.get_driver_feedback\(integer, timestamptz, uuid\) from public, anon, authenticated, service_role/);
  assert.match(profileSql, /grant execute on function public\.get_driver_feedback\(integer, timestamptz, uuid\) to authenticated/);
  assert.match(paymentSql, /check \(payment_method is null or payment_method = 'card'\)/);
  assert.match(paymentSql, /new\.recurring_series_id is not null[\s\S]+?require_live_ride_feature\('weekly_bookings'\)/);
  assert.match(paymentSql, /public\.get_ride_tip_event_context\(p_payment_intent_id text\)/);
  assert.match(paymentSql, /revoke all on function public\.get_ride_tip_event_context\(text\) from public, anon, authenticated, service_role/);
  assert.match(paymentSql, /public\.claim_pending_ride_tip_transfers\(p_limit integer default 10\)/);
  assert.match(paymentSql, /public\.retry_ride_tip_transfer\(\s*p_attempt_id uuid, p_claim_token uuid, p_failure_code text/);
  assert.match(paymentSql, /public\.complete_ride_tip_transfer\(\s*p_attempt_id uuid, p_claim_token uuid, p_transfer_id text/);
  assert.match(paymentSql, /where booking\.id = p_booking_id[\s\S]+?for update;/);
  assert.match(paymentSql, /when 'tip_settlement' then flags\.tip_settlement_enabled\s+else false/);
  const tipEarningsReader = paymentSql.match(/create or replace function public\.get_driver_tip_earnings\([\s\S]*?\$function\$;/)?.[0];
  assert.ok(tipEarningsReader);
  assert.match(tipEarningsReader, /require_live_ride_feature\('earnings'\)/);
  assert.doesNotMatch(tipEarningsReader, /require_live_ride_feature\('(payments|tips)'\)/);
  const prepareTipPayment = paymentSql.match(/create or replace function public\.prepare_booking_tip_payment\([\s\S]*?\$function\$;/)?.[0];
  assert.ok(prepareTipPayment);
  assert.match(prepareTipPayment, /require_live_ride_feature\('payments'\)[\s\S]+?require_live_ride_feature\('tips'\)[\s\S]+?require_live_ride_feature\('tip_settlement'\)/);
  assert.match(prepareTipPayment, /v_tip\.status = 'reconciliation_required'/);
  assert.match(prepareTipPayment, /event\.event_type = 'payment_intent\.canceled'/);
  assert.match(paymentSql, /booking_id uuid not null unique references public\.bookings \(id\) on delete restrict/);
  const tipEventFunction = paymentSql.match(/create or replace function public\.apply_ride_tip_stripe_event\([\s\S]*?\$function\$;/)?.[0];
  assert.ok(tipEventFunction);
  assert.doesNotMatch(tipEventFunction, /shouldTransfer|connectedAccountId/);
  assert.match(paymentSql, /'queuedForSettlement', v_attempt\.status = 'transfer_pending'/);
  assert.match(paymentSql, /grant execute on function public\.claim_pending_ride_tip_transfers\(integer\) to service_role/);
  const tipReconciliationReader = paymentSql.match(/create or replace function public\.admin_list_ride_tip_reconciliations\(p_limit integer default 50\)[\s\S]*?\$function\$;/)?.[0];
  assert.ok(tipReconciliationReader);
  assert.match(tipReconciliationReader, /profile\.pricing_admin/);
  assert.match(tipReconciliationReader, /attempt\.status = 'reconciliation_required'/);
  assert.match(paymentSql, /grant execute on function public\.admin_list_ride_tip_reconciliations\(integer\) to authenticated/);
  assert.match(paymentSql, /'refund_requires_review'/);
  const retryablePaymentFailure = tipEventFunction.match(/elsif p_event_type = 'payment_intent\.payment_failed'([\s\S]*?)elsif p_event_type = 'payment_intent\.canceled'/)?.[1];
  assert.ok(retryablePaymentFailure);
  assert.doesNotMatch(retryablePaymentFailure, /status = 'failed'/);
  assert.match(tipEventFunction, /elsif p_event_type = 'payment_intent\.canceled'[\s\S]+?set status = 'failed'/);
  assert.match(supportSql, /create table private\.support_messages/);
  assert.match(supportSql, /revoke all on table private\.support_messages from public, anon, authenticated, service_role/);
  assert.match(supportSql, /create unique index support_messages_user_client_id_idx on private\.support_messages \(client_message_id\)/);
  assert.match(supportSql, /requires_human_review boolean/);
  assert.ok(alertOutbox, "support alert delivery uses a separate private outbox");
  assert.match(alertOutbox, /source_message_id uuid primary key/);
  assert.match(alertOutbox, /claim_token uuid not null/);
  assert.match(alertOutbox, /lease_expires_at timestamptz/);
  assert.match(alertOutbox, /attempt_count between 1 and 10/);
  assert.doesNotMatch(alertOutbox, /\b(content|body|email|location|booking_id)\b/i);
  assert.ok(claimSupportAlert);
  assert.ok(recordSupportAlert);
  for (const definition of [claimSupportAlert, recordSupportAlert]) {
    assert.match(definition, /security definer/);
    assert.match(definition, /set search_path = ''/);
  }
  assert.match(claimSupportAlert, /for update/);
  assert.match(claimSupportAlert, /last_attempt_at > v_now - interval '1 minute'/);
  assert.match(claimSupportAlert, /created_at <= v_now - interval '23 hours'/);
  assert.match(recordSupportAlert, /claim_token = p_claim_token/);
  assert.match(claimSupportAlert, /'steadlane-support-escalation\/' \|\| p_source_message_id::text/);
  for (const reader of [riderConversationReader, adminConversationReader]) {
    assert.ok(reader, "rider and owner conversation readers are defined");
    assert.match(reader, /order by item\.created_at desc, item\.id desc limit 200/);
    assert.match(reader, /order by message\.created_at, message\.id/);
  }
  assert.ok(adminConversationReply);
  assert.match(adminConversationReply, /insert into private\.support_messages \(conversation_id, role, content\)\s+values \(p_conversation_id, 'owner'/);
  assert.match(adminConversationReply, /update private\.support_conversations set status = 'open', updated_at/);
  assert.match(supportSql, /revoke all on table private\.support_alert_outbox from public, anon, authenticated, service_role/);
  assert.match(supportSql, /revoke all on function public\.claim_support_alert\(uuid, uuid\) from public, anon, authenticated, service_role/);
  assert.match(supportSql, /grant execute on function public\.claim_support_alert\(uuid, uuid\) to service_role/);
  assert.match(supportSql, /revoke all on function public\.record_support_alert_attempt\(uuid, uuid, text, integer\)\s+from public, anon, authenticated, service_role/);
  assert.match(supportSql, /grant execute on function public\.record_support_alert_attempt\(uuid, uuid, text, integer\)\s+to service_role/);
  assert.match(supportSql, /p_status not in \('open', 'escalated', 'resolved'\)/);
  const adminSupportList = supportSql.match(/create or replace function public\.admin_list_support_conversations\([\s\S]*?\$function\$;/)?.[0];
  assert.ok(adminSupportList);
  assert.match(adminSupportList, /p_limit is null or p_limit not between 1 and 50/);
  assert.match(adminSupportList, /\(p_before is null\) <> \(p_before_id is null\)/);
  assert.match(adminSupportList, /\(item\.updated_at, item\.id\) < \(p_before, p_before_id\)/);
  assert.match(adminSupportList, /order by item\.updated_at desc, item\.id desc/);
  assert.match(adminSupportList, /limit p_limit \+ 1/);
  assert.match(supportSql, /revoke all on function public\.admin_list_support_conversations\(text, timestamptz, uuid, integer\) from public, anon, authenticated, service_role/);
  assert.match(supportSql, /grant execute on function public\.admin_list_support_conversations\(text, timestamptz, uuid, integer\) to authenticated/);
  for (const sql of [profileSql, paymentSql, supportSql]) {
    assert.deepEqual([...sql.matchAll(/^(begin|commit);$/gm)].map(([statement]) => statement), ["begin;", "commit;"]);
  }
});

test("missing or unreachable pricing can only fall back to local rates in preview", async (t) => {
  let status;
  installFetchMock(t, async () => {
    if (!status) throw new Error("offline");
    return jsonResponse({ code: "PGRST202" }, status);
  }, { handlePricingSchedule: true });
  for (status of [404, 503, 0]) {
    const preview = await worker.fetch(apiRequest("/api/rates"), makeEnv({ BOOKING_ENABLED: "false" }));
    assert.equal(preview.status, 200);
    assert.deepEqual((await preview.json()).rates, DEFAULT_RATES);
    const open = await worker.fetch(apiRequest("/api/rates"), makeBookingEnabledTestEnv());
    assert.equal(open.status, 502);
    assert.equal((await open.json()).error.code, "pricing_unavailable");
  }
});

test("support and privacy contacts remain reachable with in-app support disabled", async () => {
  for (const name of ["index", "terms", "privacy"]) {
    const page = await readFile(new URL(`../${name}.html`, import.meta.url), "utf8");
    assert.ok(page.includes('href="mailto:support@steadlane.now"'));
    assert.ok(page.includes('href="/privacy"'));
    if (name !== "index") assert.ok(page.includes('href="mailto:privacy@steadlane.now"'));
  }
});

test("refund processor uses the claimed amount and booking idempotency key even with new charges off", async t => {
  const id = "11223344-1111-4111-8111-111111111111";
  const paths = [];
  let claims = 0;
  installFetchMock(t, async (url, init) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (path.endsWith("/claim_ride_refund")) return jsonResponse(claims++ ? {} : {
      bookingId: id, paymentIntentId: "pi_synthetic", refundCents: 1400,
    });
    if (path === "/v1/refunds") {
      assert.equal(new Headers(init.headers).get("idempotency-key"), "steadlane-cancel-" + id);
      assert.equal(new URLSearchParams(init.body).get("amount"), "1400");
      return jsonResponse({id:"re_synthetic", payment_intent:"pi_synthetic", currency:"usd", amount:1400, status:"succeeded"});
    }
    assert.equal(path,"/rest/v1/rpc/note_ride_refund");
    assert.deepEqual(JSON.parse(init.body),{p_booking_id:id,p_refund_id:"re_synthetic"});
    return jsonResponse(true);
  });
  await worker.scheduled({},makeBookingEnabledTestEnv({STRIPE_PAYMENTS_ENABLED:"false",STRIPE_REFUNDS_ENABLED:"true"}),{});
  assert.equal(paths.length,4);
});

test("missing refund processing closes both booking paths even with Stripe configured", async () => {
  const env = makeBookingEnabledTestEnv({ WEEKLY_BOOKINGS_ENABLED: "true", STRIPE_REFUNDS_ENABLED: undefined });
  const config = await (await worker.fetch(apiRequest("/api/config"), env)).json();
  assert.equal(config.bookingRequestsEnabled, false);
  assert.equal(config.weeklyBookingsEnabled, false);
});

test("weekly card client sends one schedule to the authenticated Worker without charging the series", async (t) => {
  const { createBookingApi } = await import("../src/booking-api.js");
  const env = makeBookingEnabledTestEnv({ WEEKLY_BOOKINGS_ENABLED: "true" });
  assert.equal((await (await worker.fetch(apiRequest("/api/config"), env)).json()).weeklyBookingsEnabled, true);
  const seriesId = "66666666-6666-4666-8666-666666666666";
  const quoteId = "22222222-2222-4222-8222-222222222222";
  const idempotencyKey = "33333333-3333-4333-8333-333333333333";
  const input = { quoteId, idempotencyKey, weekdays: [1], startDate: "2027-01-04", endDate: "2027-01-11", pickupTime: "12:00", paymentMethod: "card" };
  const oldWindow = globalThis.window;
  globalThis.window = { location: { origin: APP_ORIGIN } };
  t.after(() => { if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow; });
  let calls = 0;
  installFetchMock(t, async (target, init) => {
    const url = new URL(target);
    if (url.origin === APP_ORIGIN) {
      const req = new Request(url, init);
      req.headers.set("origin", APP_ORIGIN);
      return worker.fetch(req, env);
    }
    if (url.pathname === "/auth/v1/user") return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.pathname === "/rest/v1/booking_contacts") return jsonResponse([]);
    if (url.pathname === "/rest/v1/rpc/create_recurring_bookings_with_dispatch") {
      calls++;
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + USER_TOKEN);
      const body = JSON.parse(init.body);
      assert.equal(body.p_payment_method, "card");
      assert.equal(body.p_idempotency_key, idempotencyKey);
      assert.deepEqual(body.p_weekdays, [1]);
      return jsonResponse({ series: { id: seriesId }, bookings: [quoteId, idempotencyKey].map(id => ({
        id, recurring_series_id: seriesId, payment_method: "card", payment_status: "authorization_pending", status: "pending",
      })) });
    }
    assert.fail("Unexpected request " + url.pathname);
  });
  const api = createBookingApi({ getAccessToken: async () => USER_TOKEN }, { weeklyBookingsEnabled: true });
  await assert.rejects(api.createRecurringBooking({ ...input, paymentMethod: "cash" }), /card checkout/);
  const result = await api.createRecurringBooking(input);
  assert.equal(calls, 1);
  assert.equal(result.bookings.length, 2);
  assert.ok(result.bookings.every(ride => ride.paymentStatus === "authorization_pending" && ride.recurringSeriesId === seriesId));
});

test("solo web launch needs matching keys, approval, lifecycle and a ready database", async t => {
  const env = makeBookingEnabledTestEnv({
    STRIPE_MODE: "live", RIDE_LIFECYCLE_ENABLED: "true", SOLO_LAUNCH_APPROVED: "true",
    STRIPE_SECRET_KEY: STRIPE_SECRET_KEY.replace("sk_test_", "sk_live_"),
    STRIPE_PUBLISHABLE_KEY: STRIPE_PUBLISHABLE_KEY.replace("pk_test_", "pk_live_"),
    WEEKLY_BOOKINGS_ENABLED: "true", STRIPE_TIPS_ENABLED: "true", STRIPE_TIP_SETTLEMENT_ENABLED: "true",
  });
  let ready = false;
  installFetchMock(t, async (target, init) => {
    assert.equal(new URL(target).pathname, "/rest/v1/rpc/solo_payment_ready");
    assert.equal(new Headers(init.headers).get("apikey"), SUPABASE_SECRET_KEY);
    return jsonResponse(ready);
  });
  const config = async overrides => (await worker.fetch(apiRequest("/api/config"), {...env,...overrides})).json();
  assert.equal((await config()).bookingRequestsEnabled,false);
  ready = true;
  const open = await config();
  assert.equal(open.bookingRequestsEnabled,true);
  assert.equal(open.stripeTestMode,false);
  assert.equal(open.weeklyBookingsEnabled,false);
  assert.equal(open.driverTipsEnabled,true);
  for (const change of [{STRIPE_SECRET_KEY},{STRIPE_PUBLISHABLE_KEY},{SOLO_LAUNCH_APPROVED:"false"},{RIDE_LIFECYCLE_ENABLED:"false"},{STRIPE_REFUNDS_ENABLED:"false"}]) {
    assert.equal((await config(change)).bookingRequestsEnabled,false);
  }
});

test("PWA service worker and app include opt-in driver-status notifications", async () => {
  const sw = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  const appVersion = /src="\.\/src\/app\.js\?v=(\d+)"/.exec(html)?.[1];
  assert.ok(appVersion, "index.html must load a versioned app module");
  assert.ok(sw.includes(`/src/app.js?v=${appVersion}`), "service worker shell must match the app version");
  assert.match(sw, /steadlane-shell-v\d+/);
  assert.match(sw, /addEventListener\("push"/);
  assert.match(sw, /addEventListener\("notificationclick"/);
  assert.match(sw, /target\.origin === self\.location\.origin/);
  assert.match(html, /id="ride-tracking-alerts"/);
  assert.match(app, /maybeNotifyRideStatus/);
  assert.match(app, /webPushSavedSignature/);
  assert.match(app, /if \(document\.hidden \|\| !navigator\.onLine \|\| passengerView\.hidden \|\| !driverTrackingEnabled \|\| !selectedTrackingBookingId\) return;\s*if \(\$\("#passenger-history-panel"\)\.hidden\) return;/);
  assert.match(app, /if \(!\$\("#passenger-history-panel"\)\.hidden \|\| !areRideAlertsEnabled\(\)\) return;/);
  assert.match(app, /Your driver is on the way/);
  assert.match(app, /Your driver has arrived/);
  assert.doesNotMatch(app, /resetOwnerSupportState/);
  assert.match(html, /data-history-book-again/);
  assert.match(app, /function bookAgainFromHistory/);
  assert.match(html, /data-history-receipt/);
  assert.match(app, /function copyRideReceipt/);
});

test("Supabase Auth 403 bad_jwt maps to 401 sign_in_required instead of 502", async (t) => {
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.pathname === "/auth/v1/user") {
      return jsonResponse({ code: 403, error_code: "bad_jwt", msg: "invalid JWT" }, 403);
    }
    assert.fail(`Unexpected fetch: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/me", {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv());
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "sign_in_required");
});

test("driver wait timer endpoint validates action and seconds and calls RPC", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    calls.push({ path: url.pathname, body: init.body ? JSON.parse(init.body) : null });
    if (url.pathname === "/auth/v1/user") return jsonResponse({ id: "11111111-1111-4111-8111-111111111111", email: "driver@example.com" });
    if (url.pathname === "/rest/v1/rpc/update_booking_wait_timer") {
      return jsonResponse({
        bookingId,
        waitStartedAt: null,
        waitSeconds: 180,
        waitRatePerMinute: 0.3,
        waitFeeCents: 90,
      });
    }
    assert.fail(`Unexpected fetch: ${url.href}`);
  });
  const env = makeEnv({ RIDE_LIFECYCLE_ENABLED: "true" });
  const bad = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/wait-timer`, {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { action: "adjust", seconds: -5 },
  }), env);
  assert.equal(bad.status, 400);

  const ok = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/wait-timer`, {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { action: "adjust", seconds: 180 },
  }), env);
  assert.equal(ok.status, 200);
  const payload = await ok.json();
  assert.equal(payload.waitTimer.waitFeeCents, 90);
  assert.deepEqual(calls.find((c) => c.path === "/rest/v1/rpc/update_booking_wait_timer").body, {
    p_booking_id: bookingId,
    p_action: "adjust",
    p_seconds: 180,
  });
});

const googleEnv = () => makeBookingEnabledTestEnv({ GOOGLE_MAPS_API_KEY: "test_google_maps_server_key" });

test("Google prediction, details and traffic-aware multi-stop quote work", async t => {
  const env = googleEnv();
  let sent;
  installFetchMock(t, async (input, init) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/ride_quotes") return new Response(null, { status: 201 });
    assert.equal(new Headers(init.headers).get("X-Goog-Api-Key"), env.GOOGLE_MAPS_API_KEY);
    if (url.pathname === "/v1/places:autocomplete") {
      return jsonResponse({ suggestions: [{ placePrediction: { placeId: "pickup123", text: { text: "Cincinnati" } } }] });
    }
    if (url.hostname === "places.googleapis.com") {
      const latitude = { pickup123: 39.1, middle123: 39.15, finish123: 39.2 }[url.pathname.split("/").at(-1)];
      return jsonResponse({ formattedAddress: "Main Street " + latitude, location: { latitude, longitude: -84.5 },
        addressComponents: [{ types: ["country"], shortText: "US" }, { types: ["administrative_area_level_1"], shortText: "OH" }] });
    }
    assert.equal(url.href, "https://routes.googleapis.com/directions/v2:computeRoutes");
    sent = JSON.parse(init.body);
    assert.equal(new Headers(init.headers).get("X-Goog-FieldMask"), "routes.distanceMeters,routes.duration,routes.polyline");
    return jsonResponse({ routes: [{ distanceMeters: 12000, duration: "765.1s",
      polyline: { geoJsonLinestring: { type: "LineString", coordinates: [[-84.5,39.1],[-84.5,39.15],[-84.5,39.2]] } } }] });
  });
  const search = await worker.fetch(apiRequest("/api/address?q=Cinci"), env);
  const [pickup] = (await search.json()).suggestions;
  assert.equal(pickup.placeId, "gp_pickup123");
  const details = await worker.fetch(apiRequest("/api/address/details?id=gp_pickup123"), env);
  assert.equal((await details.json()).latitude, 39.1);
  const result = await worker.fetch(apiRequest("/api/route-quote", { method: "POST", body: {
    pickup, destination: { placeId: "gp_finish123" }, stops: [{ placeId: "gp_middle123" }],
    pickupAt: new Date(Date.now() + 3600000).toISOString(), passengerCount: 1,
  } }), env);
  const data = await result.json();
  assert.equal(result.status, 200, JSON.stringify(data.error));
  assert.equal(sent.routingPreference, "TRAFFIC_AWARE");
  assert.deepEqual(sent.origin, { placeId: "pickup123" });
  assert.deepEqual(sent.intermediates, [{ placeId: "middle123" }]);
  assert.deepEqual(sent.destination, { placeId: "finish123" });
  assert.equal(data.quote.route.geometry.coordinates.length, 3);
});

test("Google map proxy bounds requests, hides credentials and disables caching", async t => {
  const env = googleEnv();
  const path = "/api/map/static?lat=39.1&lng=-84.5&zoom=13&width=400&height=240";
  installFetchMock(t, async input => {
    const url = new URL(input);
    assert.equal(url.hostname, "maps.googleapis.com");
    assert.equal(url.searchParams.get("key"), env.GOOGLE_MAPS_API_KEY);
    assert.equal(url.searchParams.get("size"), "400x240");
    return new Response("image", { headers: { "content-type": "image/png" } });
  });
  assert.equal((await worker.fetch(apiRequest(path.replace("400", "700")), env)).status, 400);
  assert.equal((await worker.fetch(apiRequest(path), makeEnv({ GOOGLE_MAPS_API_KEY: undefined }))).status, 204);
  const tile = await worker.fetch(apiRequest("/api/map/10/1/1.png"), env);
  assert.equal(tile.status, 404);
  assert.equal((await tile.json()).error.code, "not_found");
  const result = await worker.fetch(apiRequest(path), env);
  assert.match(result.headers.get("cache-control"), /no-store/);
  assert.equal(await result.text(), "image");
});

test("route quotes recover from a traffic-only denial without resending on a key restriction", async t => {
  const env = googleEnv();
  let mode = "transient";
  const requests = [];
  installFetchMock(t, async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "places.googleapis.com") {
      const latitude = url.pathname.endsWith("pickup123") ? 39.1 : 39.2;
      return jsonResponse({ formattedAddress: "Main " + latitude, location: { latitude, longitude: -84.5 },
        addressComponents: [{ types: ["country"], shortText: "US" }, { types: ["administrative_area_level_1"], shortText: "OH" }] });
    }
    const body = JSON.parse(init.body);
    requests.push(body);
    if (mode === "blocked" || mode === "billing" || mode === "persistent" ||
        (mode === "traffic" && body.routingPreference) || requests.length === 1) {
      return new Response(JSON.stringify({ error: {
        message: mode === "billing" ? "Billing disabled" : "private upstream diagnostic",
        details: mode === "blocked" ? [{reason:"API_KEY_SERVICE_BLOCKED"}] : [],
      }}), {status:403});
    }
    return jsonResponse({routes:[{distanceMeters:12000,duration:"900s",polyline:{geoJsonLinestring:{
      type:"LineString",coordinates:[[-84.5,39.1],[-84.5,39.2]]
    }}}]});
  });
  const quote = () => worker.fetch(apiRequest("/api/route-quote", {method:"POST",body:{
    pickup:{placeId:"gp_pickup123"},destination:{placeId:"gp_finish123"},
    pickupAt:new Date(Date.now()+3600000).toISOString(),passengerCount:1,
  }}),env);
  assert.equal((await quote()).status,200);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],requests[1]);
  mode = "traffic";
  requests.length = 0;
  assert.equal((await quote()).status,200);
  assert.equal(requests.length,3);
  assert.deepEqual(requests[0],requests[1]);
  assert.equal(requests[2].departureTime,undefined);
  assert.equal(requests[2].routingPreference,undefined);
  assert.deepEqual(requests[2].origin,requests[0].origin);
  assert.deepEqual(requests[1].destination,requests[0].destination);
  mode = "persistent";
  requests.length = 0;
  assert.equal((await quote()).status,502);
  assert.equal(requests.length,3);
  mode = "billing";
  requests.length = 0;
  assert.equal((await quote()).status,502);
  assert.equal(requests.length,1);
  mode = "blocked";
  requests.length = 0;
  const response=await quote();
  assert.equal(requests.length,1);
  assert.equal((await response.json()).error.message,"The Steadlane key does not allow Google Routes.");
});

test("web quote makes one fresh request after an unexplained denial and cancels on trip changes", async t => {
  const original = globalThis.window;
  globalThis.window = { location: { origin: APP_ORIGIN } };
  t.after(() => { globalThis.window = original; });
  let calls = 0;
  installFetchMock(t, async input => {
    assert.equal(new URL(input).pathname, "/api/route-quote");
    calls++;
    if (calls === 2) return jsonResponse({ quote: { id: "recovered" } });
    return new Response(JSON.stringify({error:{code: "route_retryable", message:"Temporary denial"}}), {status:502});
  });
  const api = createBookingApi();
  assert.equal((await api.createRouteQuote({})).id, "recovered");
  assert.equal(calls, 2);
  let current = true;
  assert.equal(await api.createRouteQuote({}, { isCurrent: () => current, onRetry: () => { current = false; } }), null);
  assert.equal(calls, 3);
  await assert.rejects(api.createRouteQuote({}), /Temporary denial/);
  assert.equal(calls, 5);
});

test("live meter gives five free minutes, excludes stops and freezes on completion", async () => {
  const {travelTime} = await import("../src/travel-time.js");
  const start = Date.parse("2026-12-22T16:00:00Z");
  const ride = {status:"in_progress", extraTime:true, inProgressAt:new Date(start).toISOString(),
    durationMinutes:30, pauseSeconds:0, paymentStatus:"paid", extraRefund:0};
  const at = seconds => travelTime(ride,start+seconds*1000);
  assert.equal(at(2100).fee,0);
  assert.equal(at(2199).fee,0);
  assert.equal(at(2200).fee,50);
  assert.equal(at(2700).fee,300);
  assert.equal(at(2700).due,0);
  ride.waitStartedAt = new Date(start+2400000).toISOString();
  assert.equal(at(2700).fee,150);
  ride.waitStartedAt = null;
  ride.pauseSeconds = 300;
  assert.equal(at(2700).fee,150);
  Object.assign(ride,{status:"completed",extraCents:150,extraSeconds:300});
  assert.equal(at(5000).due,150);
  ride.extraPaidAt = "paid";
  assert.equal(at(6000).due,0);
  assert.equal(at(6000).paid,150);
  ride.status = "cancelled";
  assert.equal(at(7000),null);
});

test("separate extra time payment binds server amount, reuses Stripe intent and verifies settlement", async t => {
  const id="22222222-2222-4222-8222-222222222222";
  const env=makeBookingEnabledTestEnv();
  let bound=null, created=0, recorded=0, failed=0;
  const intent={id:"pi_extra123",client_secret:"pi_extra123_secret_1234567890123456",currency:"usd",
    amount:300,capture_method:"automatic",status:"requires_payment_method",livemode:false,metadata:{steadlane_extra_time:id}};
  installFetchMock(t,async(input,init)=>{
    const u=new URL(input);
    if(u.pathname==="/auth/v1/user")return jsonResponse({id:USER_ID});
    if(u.pathname==="/rest/v1/rpc/extra_time_payment"){
      const b=JSON.parse(init.body);
      assert.equal(b.p_booking,id);
      assert.equal(new Headers(init.headers).get("apikey"),SUPABASE_SECRET_KEY);
      if(b.p_action==="failed"){
        assert.equal(b.p_amount,300);
        assert.equal(b.p_intent,bound);
        failed++;
        return jsonResponse({recorded:true});
      }
      if(b.p_action==="paid"){
        assert.equal(b.p_amount,300);
        assert.equal(b.p_intent,bound);
        recorded++;
        return jsonResponse({recorded:true});
      }
      assert.equal(b.p_passenger,USER_ID);
      if(b.p_action==="bind")bound=b.p_intent;
      return jsonResponse({amountCents:300,intent:bound});
    }
    assert.equal(u.hostname,"api.stripe.com");
    if(init.method==="POST"){
      created++;
      assert.equal(new URLSearchParams(init.body).get("amount"),"300");
      assert.equal(new Headers(init.headers).get("idempotency-key"),"steadlane-extra-time-v1-"+id);
    }else assert.equal(u.pathname,"/v1/payment_intents/"+intent.id);
    return jsonResponse(intent);
  });
  const pay=body=>worker.fetch(apiRequest("/api/bookings/"+id+"/extra-time-payment",{method:"POST",headers:{authorization:"Bearer "+USER_TOKEN},body}),env);
  assert.equal((await pay({amount:1})).status,400);
  for(let i=0;i<2;i++){
    const result=await pay({});
    assert.equal(result.status,201);
    assert.equal((await result.json()).payment.amountCents,300);
  }
  assert.equal(created,1);
  const timestamp=Math.floor(Date.now()/1000);
  const decline={id:"evt_fail123",livemode:false,type:"payment_intent.payment_failed",created:timestamp,
    data:{object:{...intent,last_payment_error:{code:"card_declined"}}}};
  const declineSig=createHmac("sha256",STRIPE_WEBHOOK_SECRET).update(timestamp+"."+JSON.stringify(decline)).digest("hex");
  const declined=await worker.fetch(apiRequest("/api/stripe/webhook",{method:"POST",headers:{"stripe-signature":"t="+timestamp+",v1="+declineSig},body:decline}),env);
  assert.equal(declined.status,200);
  assert.equal(failed,1);
  const event={id:"evt_extra123",livemode:false,type:"payment_intent.succeeded",created:timestamp,
    data:{object:{...intent,amount_received:300,status:"succeeded"}}};
  const signature=createHmac("sha256",STRIPE_WEBHOOK_SECRET).update(timestamp+"."+JSON.stringify(event)).digest("hex");
  const result=await worker.fetch(apiRequest("/api/stripe/webhook",{method:"POST",headers:{"stripe-signature":"t="+timestamp+",v1="+signature},body:event}),env);
  assert.equal(result.status,200);
  assert.equal(recorded,1);
});

test("the passenger fare clock ships with the offline app and Cloudflare assets", async () => {
  const assets = await readFile(new URL("../.assetsignore",import.meta.url),"utf8");
  const sw = await readFile(new URL("../service-worker.js",import.meta.url),"utf8");
  assert.ok(assets.split("\n").includes("!src/travel-time.js"));
  assert.ok(sw.includes('"/src/travel-time.js?v=32"'));
});

test("Android release lookup falls back to the configured tag when GitHub is unavailable", async (t) => {
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.hostname === "github.com") return new Response("rate limited", { status: 429 });
    if (url.hostname === "api.github.com") return jsonResponse({ message: "API rate limit exceeded" }, 403);
    throw new Error(`Unexpected fetch ${url.href}`);
  });

  const latest = await worker.fetch(
    apiRequest("/api/app/android/latest"),
    makeEnv({ ANDROID_LATEST_TAG: "v0.1.0-beta.28" }),
  );
  assert.equal(latest.status, 200);
  assert.deepEqual(await latest.json(), {
    tagName: "v0.1.0-beta.28",
    versionName: "0.1.0-beta.28",
    downloadUrl: "https://github.com/saappleg/steadlane/releases/download/v0.1.0-beta.28/steadlane-android-release.apk",
    releaseUrl: "https://github.com/saappleg/steadlane/releases/tag/v0.1.0-beta.28",
  });
});

test("Android release feed keeps the newest entry when the asset check is rate limited", async (t) => {
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === "https://github.com/saappleg/steadlane/releases.atom") {
      return new Response(`<?xml version="1.0"?><feed>
        <entry><link rel="alternate" type="text/html" href="https://github.com/saappleg/steadlane/releases/tag/v0.1.0-beta.30"/></entry>
      </feed>`, { status: 200, headers: { "content-type": "application/atom+xml" } });
    }
    if (init.method === "HEAD") return new Response(null, { status: 429 });
    throw new Error(`Unexpected fetch ${url.href}`);
  });

  const latest = await worker.fetch(apiRequest("/api/app/android/latest"), makeEnv({ ANDROID_LATEST_TAG: "v0.1.0-beta.28" }));
  assert.equal(latest.status, 200);
  assert.equal((await latest.json()).tagName, "v0.1.0-beta.30");
});

test("Android release checks use the public release feed when the GitHub API is rate limited", async (t) => {
  const requested = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    requested.push(`${init.method || "GET"} ${url.href}`);
    if (url.href === "https://github.com/saappleg/steadlane/releases.atom") {
      return new Response(`<?xml version="1.0"?><feed>
        <entry><link rel="alternate" type="text/html" href="https://github.com/saappleg/steadlane/releases/tag/v0.1.0-beta.28"/></entry>
        <entry><link rel="alternate" type="text/html" href="https://github.com/saappleg/steadlane/releases/tag/v0.1.0-beta.27"/></entry>
      </feed>`, { status: 200, headers: { "content-type": "application/atom+xml" } });
    }
    if (
      url.href === "https://github.com/saappleg/steadlane/releases/download/v0.1.0-beta.28/steadlane-android-release.apk" &&
      init.method === "HEAD"
    ) {
      return new Response(null, { status: 302, headers: { location: "https://release-assets.githubusercontent.com/asset" } });
    }
    if (url.hostname === "api.github.com") {
      return jsonResponse({ message: "API rate limit exceeded" }, 403);
    }
    throw new Error(`Unexpected fetch ${url.href}`);
  });

  const latest = await worker.fetch(apiRequest("/api/app/android/latest"), makeEnv());
  assert.equal(latest.status, 200);
  assert.deepEqual(await latest.json(), {
    tagName: "v0.1.0-beta.28",
    versionName: "0.1.0-beta.28",
    downloadUrl: "https://github.com/saappleg/steadlane/releases/download/v0.1.0-beta.28/steadlane-android-release.apk",
    releaseUrl: "https://github.com/saappleg/steadlane/releases/tag/v0.1.0-beta.28",
  });

  const download = await worker.fetch(apiRequest("/download/android"), makeEnv());
  assert.equal(download.status, 302);
  assert.equal(
    download.headers.get("location"),
    "https://github.com/saappleg/steadlane/releases/download/v0.1.0-beta.28/steadlane-android-release.apk",
  );
  assert.equal(requested.some((entry) => entry === "GET https://api.github.com/repos/saappleg/steadlane/releases?per_page=15"), false);
});

test("Google full address search uses Places Text Search and keeps the service-area filter", async t => {
  const env = googleEnv();
  const requests = [];
  installFetchMock(t, async (input, init) => {
    const url = new URL(input);
    requests.push({ url, headers: new Headers(init.headers), body: JSON.parse(init.body) });
    assert.equal(url.href, "https://places.googleapis.com/v1/places:searchText");
    return jsonResponse({
      places: [
        {
          id: "goodwin123",
          displayName: { text: "Goodwin Schoolhouse" },
          formattedAddress: "3214 Goodwin Schoolhouse Rd, Cincinnati, OH 45241, USA",
          location: { latitude: 39.25, longitude: -84.4 },
          addressComponents: [
            { types: ["country"], shortText: "US" },
            { types: ["administrative_area_level_1"], shortText: "OH", longText: "Ohio" },
          ],
        },
        {
          id: "penn12345",
          displayName: { text: "Goodwin Schoolhouse" },
          formattedAddress: "3214 Goodwin Schoolhouse Rd, Pittsburgh, PA, USA",
          location: { latitude: 40.44, longitude: -79.99 },
          addressComponents: [
            { types: ["country"], shortText: "US" },
            { types: ["administrative_area_level_1"], shortText: "PA", longText: "Pennsylvania" },
          ],
        },
        {
          id: "bad id",
          displayName: { text: "Ignored" },
          formattedAddress: "Ignored",
          location: { latitude: 39, longitude: -84 },
          addressComponents: [],
        },
        {
          id: "goodwin123",
          displayName: { text: "Duplicate" },
          formattedAddress: "Duplicate",
          location: { latitude: 39, longitude: -84 },
          addressComponents: [
            { types: ["country"], shortText: "US" },
            { types: ["administrative_area_level_1"], shortText: "OH" },
          ],
        },
      ],
    });
  });
  const response = await worker.fetch(
    apiRequest("/api/address?q=3214%20Goodwin%20Schoolhouse&mode=full"),
    env,
  );
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions, [{
    placeId: "gp_goodwin123",
    label: "Goodwin Schoolhouse, 3214 Goodwin Schoolhouse Rd, Cincinnati, OH 45241, USA",
    lat: 39.25,
    lon: -84.4,
  }]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers.get("X-Goog-Api-Key"), env.GOOGLE_MAPS_API_KEY);
  assert.equal(requests[0].headers.get("X-Goog-FieldMask"), "places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents");
  assert.equal(requests[0].body.textQuery, "3214 Goodwin Schoolhouse");
  assert.equal(requests[0].body.regionCode, "US");
  assert.deepEqual(
    Object.keys(requests[0].body).sort(),
    ["languageCode", "locationRestriction", "pageSize", "regionCode", "textQuery"],
  );
  assert.equal(requests[0].body.locationRestriction.rectangle.low.latitude, 36);
  assert.equal(requests[0].body.locationRestriction.rectangle.high.longitude, -80);
});

test("Google place details with a non-JSON body return a 502 instead of an internal error", async t => {
  installFetchMock(t, async input => {
    const url = new URL(input);
    assert.equal(url.hostname, "places.googleapis.com");
    return new Response("<html>blocked</html>", { status: 200, headers: { "content-type": "text/html" } });
  });
  const response = await worker.fetch(apiRequest("/api/address/details?id=gp_pickup123"), googleEnv());
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "geocoding_unavailable");
});

test("push subscription registration validates endpoints, keys and request origin", async t => {
  const upserts = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/upsert_push_subscription") {
      upserts.push(JSON.parse(init.body));
      return jsonResponse({ ok: true });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const send = (body, headers = {}) => worker.fetch(apiRequest("/api/push/subscribe", {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}`, ...headers },
    body,
  }), makeEnv());
  const p256dh = "A".repeat(87);
  const auth = "B".repeat(22);
  const valid = { endpoint: "https://fcm.googleapis.com/fcm/send/abcdef1234567890", p256dh, auth };
  const rejected = [
    { ...valid, endpoint: "http://169.254.169.254/latest/meta-data/" },
    { ...valid, endpoint: "https://169.254.169.254/latest/meta-data/" },
    { ...valid, endpoint: "https://evil.example/fcm/send/abcdef1234567890" },
    { ...valid, p256dh: "A".repeat(20) },
    { ...valid, auth: "B".repeat(12) },
    { endpoint: "short", platform: "android_fcm" },
  ];
  for (const body of rejected) {
    assert.equal((await send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await send(valid, { origin: "https://evil.example" })).status, 403);
  assert.equal(upserts.length, 0);
  assert.equal((await send(valid)).status, 200);
  assert.equal((await send({ endpoint: "fcm-token:APA91b" + "x".repeat(60), platform: "android_fcm" })).status, 200);
  assert.equal(upserts.length, 2);
  assert.deepEqual(upserts[0], {
    p_endpoint: valid.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_platform: "web_push",
  });
  assert.deepEqual(upserts[1], {
    p_endpoint: "fcm-token:APA91b" + "x".repeat(60),
    p_p256dh: "",
    p_auth: "",
    p_platform: "android_fcm",
  });
});

function savedRideBookingRow(overrides = {}) {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    passenger_id: USER_ID,
    pickup_label: "Cincinnati/Northern Kentucky International Airport, Hebron, KY",
    pickup_latitude: 39.0488,
    pickup_longitude: -84.6678,
    destination_label: "Cincinnati Union Terminal, Cincinnati, OH",
    destination_latitude: 39.1099,
    destination_longitude: -84.5182,
    route_geometry: { type: "LineString", coordinates: [[-84.6678, 39.0488], [-84.5192, 39.1156], [-84.5182, 39.1099]] },
    stops: [{
      place_id: "gp_stop12345",
      label: "Findlay Market, Cincinnati, OH",
      latitude: 39.1156,
      longitude: -84.5192,
    }],
    ...overrides,
  };
}

test("rebook quote rebuilds a fresh stored quote from the booking's saved route", async t => {
  const env = googleEnv();
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const pickupAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  let storedQuote = null;
  let routeRequest = null;
  let bookingQuery = null;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") {
      bookingQuery = url;
      assert.equal(method, "GET");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse([savedRideBookingRow()]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_ids: [bookingId] });
      return jsonResponse({ metadata: [{ bookingId, isOwnRequest: true, requestedDriverName: null, driverName: null, dispatchEvents: [] }] });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      routeRequest = { headers, body: JSON.parse(init.body) };
      return jsonResponse({ routes: [{
        distanceMeters: 24140,
        duration: "1500s",
        polyline: { geoJsonLinestring: {
          type: "LineString",
          coordinates: [[-84.6678, 39.0488], [-84.5192, 39.1156], [-84.5182, 39.1099]],
        } },
      }] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/ride_quotes" && method === "POST") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(headers.has("authorization"), false);
      storedQuote = JSON.parse(init.body);
      return new Response(null, { status: 201 });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  }, { handleDispatchMetadata: true });

  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rebook-quote`, {
    method: "POST",
    headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { pickupAt, passengerCount: 3, extraTimePolicy: "v1" },
  }), env);
  const payload = await response.json();

  assert.equal(response.status, 201, JSON.stringify(payload.error));
  assert.equal(bookingQuery.searchParams.get("id"), `eq.${bookingId}`);
  assert.equal(bookingQuery.searchParams.get("limit"), "1");
  assert.match(bookingQuery.searchParams.get("select"), /route_geometry/);
  assert.match(bookingQuery.searchParams.get("select"), /stops/);
  assert.doesNotMatch(bookingQuery.searchParams.get("select"), /pickup_latitude|destination_latitude|passenger_id/);
  assert.equal(routeRequest.headers.get("X-Goog-Api-Key"), env.GOOGLE_MAPS_API_KEY);
  assert.deepEqual(routeRequest.body.origin, { location: { latLng: { latitude: 39.0488, longitude: -84.6678 } } });
  assert.deepEqual(routeRequest.body.intermediates, [{ placeId: "stop12345" }]);
  assert.deepEqual(routeRequest.body.destination, { location: { latLng: { latitude: 39.1099, longitude: -84.5182 } } });
  assert.equal(payload.quote.bookingEligible, true);
  assert.match(payload.quote.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(payload.quote.fare.stopCount, 1);
  assert.equal(payload.quote.fare.bookable, true);
  assert.equal(payload.quote.route.distanceMeters, 24140);
  assert.ok(Math.abs(payload.quote.route.distanceMiles - 24140 / 1609.344) < 1e-9);
  assert.equal(payload.quote.route.durationMinutes, 25);
  assert.deepEqual(payload.quote.stops, [{
    placeId: "gp_stop12345",
    label: "Findlay Market, Cincinnati, OH",
    latitude: 39.1156,
    longitude: -84.5192,
  }]);
  assert.equal(storedQuote.id, payload.quote.id);
  assert.equal(storedQuote.passenger_id, USER_ID);
  assert.equal(storedQuote.pickup_label, "Cincinnati/Northern Kentucky International Airport, Hebron, KY");
  assert.equal(storedQuote.pickup_latitude, 39.0488);
  assert.equal(storedQuote.pickup_longitude, -84.6678);
  assert.equal(storedQuote.destination_label, "Cincinnati Union Terminal, Cincinnati, OH");
  assert.equal(storedQuote.destination_latitude, 39.1099);
  assert.equal(storedQuote.destination_longitude, -84.5182);
  assert.equal(storedQuote.passenger_count, 3);
  assert.equal(storedQuote.pickup_at, pickupAt);
  assert.equal(storedQuote.extra_time_v1, true);
  assert.equal(storedQuote.stop_count, 1);
  assert.equal(storedQuote.pricing_version, "sample-v1");
  assert.deepEqual(storedQuote.stops, [{
    place_id: "gp_stop12345",
    label: "Findlay Market, Cincinnati, OH",
    latitude: 39.1156,
    longitude: -84.5192,
  }]);
});

test("rebook quote rejects missing bookings, bad saved routes and invalid input", async t => {
  const env = googleEnv();
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const pickupAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  let bookingRow = savedRideBookingRow();
  let role = "passenger";
  let routeCalls = 0;
  let quoteWrites = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role }]);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/bookings") return jsonResponse(bookingRow ? [bookingRow] : []);
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      return jsonResponse({ metadata: bookingRow && bookingRow.passenger_id === USER_ID
        ? [{ bookingId, isOwnRequest: true, requestedDriverName: null, driverName: null, dispatchEvents: [] }]
        : [] });
    }
    if (url.href === "https://routes.googleapis.com/directions/v2:computeRoutes") {
      routeCalls += 1;
      return jsonResponse({ routes: [{
        distanceMeters: 12000,
        duration: "900s",
        polyline: { geoJsonLinestring: { type: "LineString", coordinates: [[-84.5, 39.1], [-84.5, 39.2]] } },
      }] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/ride_quotes") {
      quoteWrites += 1;
      return new Response(null, { status: 201 });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  }, { handleDispatchMetadata: true });
  const send = (body, { booking = bookingId, headers = { authorization: `Bearer ${USER_TOKEN}` } } = {}) => worker.fetch(
    apiRequest(`/api/bookings/${booking}/rebook-quote`, { method: "POST", headers, body }),
    env,
  );
  const expectError = async (response, status, code) => {
    const payload = await response.json();
    assert.equal(response.status, status, JSON.stringify(payload));
    assert.equal(payload.error.code, code);
  };

  await expectError(await send({ pickupAt, passengerCount: 7 }), 400, "invalid_passenger_count");
  await expectError(await send({ pickupAt, passengerCount: 1, distanceMiles: 1 }), 400, "invalid_rebook_request");
  await expectError(await send({ pickupAt, passengerCount: 1, extraTimePolicy: "v2" }), 400, "invalid_rebook_request");
  await expectError(await send({ pickupAt: "soon", passengerCount: 1 }), 400, "invalid_pickup_time");
  await expectError(await send({ pickupAt, passengerCount: 1 }, { booking: "not-a-uuid" }), 400, "invalid_booking_id");
  await expectError(await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rebook-quote`, {
    method: "POST", body: { pickupAt, passengerCount: 1 },
  }), env), 401, "sign_in_required");

  bookingRow = null;
  await expectError(await send({ pickupAt, passengerCount: 1 }), 404, "booking_not_found");
  bookingRow = savedRideBookingRow({ passenger_id: "99999999-9999-4999-8999-999999999999" });
  await expectError(await send({ pickupAt, passengerCount: 1 }), 404, "booking_not_found");
  bookingRow = savedRideBookingRow({ route_geometry: null });
  await expectError(await send({ pickupAt, passengerCount: 1 }), 422, "saved_ride_unavailable");
  bookingRow = savedRideBookingRow({ stops: [{ label: "Broken stop", latitude: 91, longitude: -84.5 }] });
  await expectError(await send({ pickupAt, passengerCount: 1 }), 422, "saved_ride_unavailable");

  bookingRow = savedRideBookingRow();
  role = "owner";
  await expectError(await send({ pickupAt, passengerCount: 1 }), 403, "customer_access_required");
  role = "passenger";
  assert.equal(routeCalls, 0);
  assert.equal(quoteWrites, 0);

  const disabled = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rebook-quote`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { pickupAt, passengerCount: 1 },
  }), makeBookingEnabledTestEnv({ GOOGLE_MAPS_API_KEY: "test_google_maps_server_key", BOOKING_ENABLED: "false" }));
  await expectError(disabled, 503, "booking_not_enabled");
});

test("Google autocomplete drops suggestions that clearly name an out-of-area state", async t => {
  const env = googleEnv();
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(url.href, "https://places.googleapis.com/v1/places:autocomplete");
    assert.equal(JSON.parse(init.body).input, "Union");
    return jsonResponse({
      suggestions: [
        { placePrediction: { placeId: "chicago123", text: { text: "Chicago, IL, USA" }, structuredFormat: { mainText: { text: "Chicago" }, secondaryText: { text: "IL, USA" } } } },
        { placePrediction: { placeId: "chicago2usa", text: { text: "Chicago, IL 60601 USA" } } },
        { placePrediction: { placeId: "chicagonocomma", text: { text: "Chicago IL 60601" } } },
        { placePrediction: { placeId: "clarks12345", text: { text: "Clarksville, TN" }, structuredFormat: { mainText: { text: "Clarksville" }, secondaryText: { text: "TN" } } } },
        { placePrediction: { placeId: "louisville1", text: { text: "Louisville, Kentucky, USA" }, structuredFormat: { mainText: { text: "Louisville" }, secondaryText: { text: "Kentucky, USA" } } } },
        { placePrediction: { placeId: "cinci12345", text: { text: "Cincinnati, OH 45202, USA" } } },
        { placePrediction: { placeId: "cinci2usa", text: { text: "Cincinnati, OH 45202 USA" } } },
        { placePrediction: { placeId: "florence123", text: { text: "Florence, KY, USA" } } },
        { placePrediction: { placeId: "indy123456", text: { text: "Indianapolis, IN, USA" } } },
        { placePrediction: { placeId: "illinoiscafe1", text: { text: "Illinois Street Cafe, Cincinnati, OH 45241, USA" } } },
        { placePrediction: { placeId: "illinoisave1", text: { text: "123 N Illinois Ave, Cincinnati, OH 45241, USA" } } },
        { placePrediction: { placeId: "nostate12345", text: { text: "Union" } } },
      ],
    });
  });

  const response = await worker.fetch(apiRequest("/api/address?q=Union"), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions, [
    { placeId: "gp_louisville1", label: "Louisville, Kentucky, USA" },
    { placeId: "gp_cinci12345", label: "Cincinnati, OH 45202, USA" },
    { placeId: "gp_cinci2usa", label: "Cincinnati, OH 45202 USA" },
    { placeId: "gp_florence123", label: "Florence, KY, USA" },
    { placeId: "gp_indy123456", label: "Indianapolis, IN, USA" },
    { placeId: "gp_illinoiscafe1", label: "Illinois Street Cafe, Cincinnati, OH 45241, USA" },
    { placeId: "gp_illinoisave1", label: "123 N Illinois Ave, Cincinnati, OH 45241, USA" },
    { placeId: "gp_nostate12345", label: "Union" },
  ]);
});

test("Zelle is available only with a valid receiving account and submits references for review", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentId = "33333333-3333-4333-8333-333333333333";
  let submitted = false;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.pathname === "/rest/v1/rpc/prepare_direct_payment") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_provider: "zelle" });
      return jsonResponse({ paymentId, provider: "zelle", status: "pending", amountCents: 1990, receiptCode: "SL-ABCDEFGHIJ" });
    }
    if (url.pathname === "/rest/v1/rpc/get_direct_payment_for_booking") {
      return jsonResponse({ found: true, paymentId, provider: "zelle", status: "pending", amountCents: 1990, receiptCode: "SL-ABCDEFGHIJ" });
    }
    if (url.pathname === "/rest/v1/rpc/submit_direct_payment_reference") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_provider: "zelle", p_reference: "ZELLE-1234" });
      submitted = true;
      return jsonResponse({ status: "pending_verification", receiptCode: "SL-ABCDEFGHIJ" });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeEnv({ DIRECT_PAYMENTS_ENABLED: "true", ZELLE_RECIPIENT: "owner@example.test" });
  const config = await worker.fetch(apiRequest("/api/config"), env);
  assert.equal((await config.json()).zelleEnabled, true);
  const invalid = await worker.fetch(apiRequest("/api/config"), makeEnv({ DIRECT_PAYMENTS_ENABLED: "true", ZELLE_RECIPIENT: "invalid" }));
  assert.equal((await invalid.json()).zelleEnabled, false);
  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const start = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/direct-payment`, {
    method: "POST", headers, body: { provider: "zelle" },
  }), env);
  assert.equal(start.status, 201);
  assert.equal((await start.json()).payment.zelleRecipient, "owner@example.test");
  const confirm = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/direct-payment/confirm`, {
    method: "POST", headers, body: { reference: "ZELLE-1234" },
  }), env);
  assert.equal(confirm.status, 200);
  assert.equal((await confirm.json()).payment.status, "pending_verification");
  assert.equal(submitted, true);
});

test("direct Venmo requires a valid username and submits references for owner review", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentId = "33333333-3333-4333-8333-333333333333";
  let submitted = false;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    if (url.pathname === "/rest/v1/rpc/prepare_direct_payment") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_provider: "venmo_manual" });
      return jsonResponse({ paymentId, provider: "venmo_manual", status: "pending", amountCents: 1990, receiptCode: "SL-ABCDEFGHIJ" });
    }
    if (url.pathname === "/rest/v1/rpc/get_direct_payment_for_booking") {
      return jsonResponse({ found: true, paymentId, provider: "venmo_manual", status: "pending", amountCents: 1990, receiptCode: "SL-ABCDEFGHIJ" });
    }
    if (url.pathname === "/rest/v1/rpc/submit_direct_payment_reference") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_provider: "venmo_manual", p_reference: "VENMO-1234" });
      submitted = true;
      return jsonResponse({ status: "pending_verification", receiptCode: "SL-ABCDEFGHIJ" });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const env = makeEnv({ DIRECT_PAYMENTS_ENABLED: "true", VENMO_RECIPIENT: "@StevenApplegate" });
  const config = await worker.fetch(apiRequest("/api/config"), env);
  assert.equal((await config.json()).venmoManualEnabled, true);
  const invalid = await worker.fetch(apiRequest("/api/config"), makeEnv({ DIRECT_PAYMENTS_ENABLED: "true", VENMO_RECIPIENT: "invalid/redirect" }));
  assert.equal((await invalid.json()).venmoManualEnabled, false);
  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const start = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/direct-payment`, {
    method: "POST", headers, body: { provider: "venmo_manual" },
  }), env);
  assert.equal(start.status, 201);
  const payment = (await start.json()).payment;
  assert.equal(payment.venmoRecipient, "StevenApplegate");
  assert.equal(payment.paymentLink, "https://venmo.com/u/StevenApplegate");
  assert.equal(payment.receiptCode, "SL-ABCDEFGHIJ");
  const confirm = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/direct-payment/confirm`, {
    method: "POST", headers, body: { reference: "VENMO-1234" },
  }), env);
  assert.equal(confirm.status, 200);
  assert.equal((await confirm.json()).payment.status, "pending_verification");
  assert.equal(submitted, true);
});

test("driver online state uses the authenticated driver's RPC and validates changes", async t => {
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.pathname === "/rest/v1/rpc/get_driver_online" || url.pathname === "/rest/v1/rpc/set_driver_online") {
      assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${USER_TOKEN}`);
      calls.push({ path: url.pathname, body: JSON.parse(init.body) });
      return jsonResponse({ online: url.pathname.endsWith("set_driver_online") });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const get = await worker.fetch(apiRequest("/api/driver/online", { headers }), makeEnv());
  assert.deepEqual(await get.json(), { online: false });
  const put = await worker.fetch(apiRequest("/api/driver/online", { method: "PUT", headers, body: { online: true } }), makeEnv());
  assert.deepEqual(await put.json(), { online: true });
  const invalid = await worker.fetch(apiRequest("/api/driver/online", { method: "PUT", headers, body: { online: "true" } }), makeEnv());
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, "invalid_driver_online");
  assert.deepEqual(calls, [
    { path: "/rest/v1/rpc/get_driver_online", body: {} },
    { path: "/rest/v1/rpc/set_driver_online", body: { p_online: true } },
  ]);
});

test("passengers cannot change driver online state", async t => {
  installFetchMock(t, async input => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/driver/online", {
    method: "PUT", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { online: true },
  }), makeEnv());
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "driver_required");
});

test("boarding PIN failure is mapped without exposing the code", async t => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    if (url.pathname === "/rest/v1/rpc/update_booking_lifecycle") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId, p_status: "in_progress",
        p_pin_token: createHmac("sha256", SUPABASE_SECRET_KEY).update("steadlane-boarding-token-v1:123456").digest("base64url") });
      return jsonResponse({ pinVerified: false, attemptsRemaining: 0, retryAfterSeconds: 900 });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/lifecycle`, {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { status: "in_progress", pin: "123456" },
  }), makeEnv({ RIDE_LIFECYCLE_ENABLED: "true" }));
  assert.equal(response.status, 409);
  const payload = await response.json();
  assert.equal(payload.error.code, "boarding_pin_invalid");
  assert.doesNotMatch(JSON.stringify(payload), /123456/);
});

test("boarding PIN is rejected on other lifecycle actions and must have six digits", async t => {
  installFetchMock(t, async input => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "driver" }]);
    assert.fail(`Unexpected request: ${url.href}`);
  });
  for (const body of [{ status: "arrived", pin: "123456" }, { status: "in_progress", pin: "1234" }]) {
    const response = await worker.fetch(apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/lifecycle", {
      method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` }, body,
    }), makeEnv({ RIDE_LIFECYCLE_ENABLED: "true" }));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "invalid_lifecycle_status");
  }
});

test("booking rejects non-boolean boarding PIN preference", async t => {
  installFetchMock(t, async input => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "rider@example.test" });
    if (url.pathname === "/rest/v1/profiles") return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const response = await worker.fetch(apiRequest("/api/bookings", {
    method: "POST", headers: { authorization: `Bearer ${USER_TOKEN}` },
    body: { quoteId: "33333333-3333-4333-8333-333333333333", idempotencyKey: "44444444-4444-4444-8444-444444444444", boardingPinRequired: "true" },
  }), makeBookingEnabledTestEnv());
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_booking");
});

test("driver rider ratings and participant blocks use authenticated RPCs", async t => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const createdAt = "2026-12-09T18:00:00+00:00";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${USER_TOKEN}`);
      calls.push({ path: url.pathname, body: JSON.parse(init.body) });
      if (url.pathname.endsWith("/get_driver_rider_rating")) return jsonResponse({ rating: null });
      if (url.pathname.endsWith("/submit_driver_rider_rating")) return jsonResponse({ rating: { stars: 4, createdAt } });
      if (url.pathname.endsWith("/block_ride_participant")) return jsonResponse({ blocked: true });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });
  const headers = { authorization: `Bearer ${USER_TOKEN}` };
  const env = makeEnv({ DRIVER_FEEDBACK_ENABLED: "true" });
  const get = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rider-rating`, { headers }), env);
  assert.deepEqual(await get.json(), { rating: null });
  const post = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rider-rating`, {
    method: "POST", headers, body: { rating: 4, comment: "On time" },
  }), env);
  assert.equal(post.status, 201);
  assert.deepEqual(await post.json(), { rating: { stars: 4, createdAt } });
  const invalid = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/rider-rating`, {
    method: "POST", headers, body: { rating: 6 },
  }), env);
  assert.equal(invalid.status, 400);
  const block = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/block`, {
    method: "POST", headers, body: {},
  }), makeEnv());
  assert.deepEqual(await block.json(), { blocked: true });
  const invalidBlock = await worker.fetch(apiRequest(`/api/bookings/${bookingId}/block`, {
    method: "POST", headers, body: { driverId: USER_ID },
  }), env);
  assert.equal(invalidBlock.status, 400);
  assert.deepEqual(calls, [
    { path: "/rest/v1/rpc/get_driver_rider_rating", body: { p_booking_id: bookingId } },
    { path: "/rest/v1/rpc/submit_driver_rider_rating", body: { p_booking_id: bookingId, p_stars: 4, p_comment: "On time" } },
    { path: "/rest/v1/rpc/block_ride_participant", body: { p_booking_id: bookingId } },
  ]);
});
