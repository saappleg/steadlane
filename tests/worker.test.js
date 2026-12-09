import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createBookingApi } from "../src/booking-api.js";
import worker from "../src/worker.js";

const SUPABASE_URL = "https://steadlane-test.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_public_key";
const SUPABASE_SECRET_KEY = "sb_secret_test_server_key";
const GEOAPIFY_API_KEY = "geoapify_test_server_key";
const STRIPE_SECRET_KEY = "sk_test_steadlane_test_worker_key_001";
const STRIPE_WEBHOOK_SECRET = "whsec_steadlane_test_worker_secret_001";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_TOKEN = `${"a".repeat(30)}.${"b".repeat(30)}.${"c".repeat(30)}`;
const APP_ORIGIN = "https://steadlane.example";

function makeEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    GEOAPIFY_API_KEY,
    ADDRESS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ROUTE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    MAP_TILE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    SUPPORT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ASSETS: {
      fetch() {
        throw new Error("Unexpected static asset request in Worker API test.");
      },
    },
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

function installFetchMock(t, handler, { handlePricingSchedule = false, handleDispatchMetadata = false } = {}) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => {
    const url = new URL(input);
    if (
      !handlePricingSchedule && url.origin === SUPABASE_URL &&
      url.pathname === "/rest/v1/rpc/get_pricing_schedule"
    ) {
      return Promise.resolve(jsonResponse({ code: "PGRST202", message: "Function not found" }, 404));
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
    driverTrackingEnabled: false,
    driverEarningsEnabled: false,
    supportTicketsEnabled: false,
    stripePaymentsEnabled: false,
  });
  assert.equal(JSON.stringify(payload).includes(SUPABASE_SECRET_KEY), false);
  assert.equal(JSON.stringify(payload).includes(GEOAPIFY_API_KEY), false);

  const bookingReady = await worker.fetch(apiRequest("/api/config"), makeEnv({ BOOKING_ENABLED: "true" }));
  assert.equal((await bookingReady.json()).bookingRequestsEnabled, true);
  const bookingFlagNotExact = await worker.fetch(apiRequest("/api/config"), makeEnv({ BOOKING_ENABLED: "TRUE" }));
  assert.equal((await bookingFlagNotExact.json()).bookingRequestsEnabled, false);

  const liveRideFlags = await worker.fetch(apiRequest("/api/config"), makeEnv({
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
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET,
  }));
  assert.equal((await paymentsReady.json()).stripePaymentsEnabled, true);
  const taxEnabled = await worker.fetch(apiRequest("/api/config"), makeEnv({
    STRIPE_PAYMENTS_ENABLED: "true",
    STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET,
    STRIPE_AUTOMATIC_TAX_ENABLED: "true",
  }));
  assert.equal((await taxEnabled.json()).stripePaymentsEnabled, false);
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
  assert.match(robotsBody, /^User-agent: \*\nDisallow: \/api\/\nSitemap: https:\/\/steadlane\.sapplegater\.workers\.dev\/sitemap\.xml\n$/);

  const sitemapResponse = await worker.fetch(apiRequest("/sitemap.xml"), env);
  const sitemapBody = await sitemapResponse.text();
  const indexedLocations = [...sitemapBody.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, location]) => location);

  assert.equal(sitemapResponse.status, 200);
  assert.equal(sitemapResponse.headers.get("content-type"), "application/xml; charset=utf-8");
  assert.equal(sitemapResponse.headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal(sitemapResponse.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(indexedLocations, ["https://steadlane.sapplegater.workers.dev/"]);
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
        if (path === "/404.html") {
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
  assert.deepEqual(assetCalls, ["/missing-asset.js", "/404.html"]);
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
  const env = makeEnv({
    SUPPORT_TICKETS_ENABLED: "true",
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
  }), makeEnv({ SUPPORT_TICKETS_ENABLED: "true", SUPPORT_RATE_LIMITER: undefined }));

  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "rate_limit_unavailable");
  assert.equal(upstreamCalls, 0);
});

test("GET /api/rates reports the known schedule and leaves stop pricing unset", async (t) => {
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
      perMile: 1.8,
      perMinute: 0.3,
      minimumFare: 8,
      bookingFee: 1,
      stopFeePerStop: null,
    },
  });
  const pricedStopResponse = await worker.fetch(
    apiRequest("/api/rates"),
    makeEnv({ STOP_FEE_CENTS: "275" }),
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
      return jsonResponse({ drivers: [{ id: driverId, displayName: "Taylor", available: true, isFavorite: true, favoritePosition: 1 }] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_customer_favorites") {
      return jsonResponse({ driverIds: [driverId] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/set_customer_favorites") {
      assert.deepEqual(JSON.parse(init.body), { p_driver_ids: [driverId] });
      return jsonResponse({ driverIds: [driverId] });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_driver_directory_profile") {
      return jsonResponse({ profile: { visible: false, displayName: null } });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/update_driver_directory_profile") {
      assert.deepEqual(JSON.parse(init.body), { p_visible: true, p_display_name: "Taylor" });
      return jsonResponse({ profile: { visible: true, displayName: "Taylor" } });
    }
    assert.fail(`Unexpected request: ${method} ${url.href}`);
  });
  const pickupAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const drivers = await worker.fetch(apiRequest(`/api/customer/drivers?pickupAt=${encodeURIComponent(pickupAt)}`, {
    headers: { authorization: `Bearer ${USER_TOKEN}` },
  }), makeEnv());
  const driverPayload = await drivers.json();
  assert.deepEqual(driverPayload, {
    drivers: [{ id: driverId, displayName: "Taylor", available: true, isFavorite: true, favoritePosition: 1 }],
  });
  const favorites = await worker.fetch(apiRequest("/api/customer/favorites", { headers: { authorization: `Bearer ${USER_TOKEN}` } }), makeEnv());
  assert.deepEqual(await favorites.json(), { driverIds: [driverId] });
  const savedFavorites = await worker.fetch(apiRequest("/api/customer/favorites", {
    method: "PUT", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { driverIds: [driverId] },
  }), makeEnv());
  assert.deepEqual(await savedFavorites.json(), { driverIds: [driverId] });
  const directoryProfile = await worker.fetch(apiRequest("/api/driver/directory-profile", { headers: { authorization: `Bearer ${USER_TOKEN}` } }), makeEnv());
  assert.deepEqual(await directoryProfile.json(), { profile: { visible: false, displayName: null } });
  const updatedProfile = await worker.fetch(apiRequest("/api/driver/directory-profile", {
    method: "PATCH", headers: { authorization: `Bearer ${USER_TOKEN}` }, body: { visible: true, displayName: "Taylor" },
  }), makeEnv());
  assert.deepEqual(await updatedProfile.json(), { profile: { visible: true, displayName: "Taylor" } });

  assert.equal(calls.filter(({ path }) => path === "/rest/v1/rpc/list_customer_drivers").length, 1);
  assert.equal(JSON.stringify(driverPayload).includes("phone"), false);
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
    rates: { baseFare: 3, perMile: 2, perMinute: 0.4, minimumFare: 9, bookingFee: 1.25, stopFeePerStop: 2.5 },
  });
  const publicResponse = await worker.fetch(apiRequest("/api/rates"), makeEnv());
  assert.deepEqual((await publicResponse.json()).rates, rates);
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
  assert.deepEqual((await updateResponse.json()).rates, rates);

  const publicResponse = await worker.fetch(apiRequest("/api/rates"), makeEnv());
  assert.equal(publicResponse.status, 200);
  assert.deepEqual((await publicResponse.json()).rates, rates);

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

  const driverResponse = await worker.fetch(apiRequest("/api/admin/accounts/" + targetId + "/role", {
    method: "PATCH",
    headers: baseHeaders,
    body: { role: "driver" },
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
    { method: "PATCH", headers: baseHeaders, body: { role: "driver" } },
  ), makeEnv());
  assert.equal(unconfirmedResponse.status, 409);
  assert.equal((await unconfirmedResponse.json()).error.code, "account_email_unconfirmed");

  const missingResponse = await worker.fetch(apiRequest(
    "/api/admin/accounts/44444444-4444-4444-8444-444444444444/role",
    { method: "PATCH", headers: baseHeaders, body: { role: "driver" } },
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
    { p_account_id: targetId, p_role: "driver" },
    { p_account_id: "33333333-3333-4333-8333-333333333333", p_role: "driver" },
    { p_account_id: "44444444-4444-4444-8444-444444444444", p_role: "driver" },
    { p_account_id: activeDriverId, p_role: "passenger" },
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
    () => apiRequest("/api/bookings", { method: "POST", body: {} }),
    () => apiRequest("/api/recurring-bookings", { method: "POST", body: {} }),
    () => apiRequest("/api/driver-response", { method: "POST", body: {} }),
    () => apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/payment-received", { method: "POST", body: {} }),
  ];
  const disabledEnvironments = [
    makeEnv(),
    makeEnv({ BOOKING_ENABLED: "false" }),
    makeEnv({ BOOKING_ENABLED: "TRUE" }),
    makeEnv({ BOOKING_ENABLED: true }),
  ];

  for (const env of disabledEnvironments) {
    for (const createRequest of requests) {
      const response = await worker.fetch(createRequest(), env);
      const payload = await response.json();
      assert.equal(response.status, 503);
      assert.equal(payload.error.code, "booking_not_enabled");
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

    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
      assert.equal(headers.has("authorization"), false);
      const placeId = url.searchParams.get("id");
      const pickup = placeId === "pickup-place-001";
      return jsonResponse({
        features: [
          {
            properties: {
              feature_type: "drive_10",
              place_id: "unrelated-route-feature-099",
              formatted: "Do not use this route feature",
              lat: 35,
              lon: -80,
            },
          },
          {
            properties: pickup
              ? { feature_type: "details", place_id: "canonical-pickup-001", formatted: "Canonical Pickup, Cincinnati", lat: 39.1, lon: -84.5, country_code: "us", state_code: "OH" }
              : { feature_type: "details", place_id: "canonical-destination-002", formatted: "Canonical Destination, Cincinnati", lat: 39.2, lon: -84.4, country_code: "us", state_code: "OH" },
          },
        ],
      });
    }

    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
      assert.equal(url.searchParams.get("waypoints"), "39.1,-84.5|39.2,-84.4");
      assert.equal(headers.has("authorization"), false);
      return jsonResponse({
        features: [{
          properties: { distance: 16_093.44, time: 1_200 },
          geometry: {
            type: "LineString",
            coordinates: [[-84.5, 39.1], [-84.45, 39.15], [-84.4, 39.2]],
          },
        }],
      });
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
        placeId: "pickup-place-001",
        label: "Client supplied fake pickup",
        lat: 1,
        lon: 2,
      },
      destination: {
        placeId: "destination-place-002",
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

  const response = await worker.fetch(request, makeEnv({ BOOKING_ENABLED: "true" }));
  const payload = await response.json();
  const quoteInsert = calls.find((call) => call.url.pathname === "/rest/v1/ride_quotes");
  const storedQuote = JSON.parse(quoteInsert.body);

  assert.equal(response.status, 201);
  assert.equal(payload.quote.route.distanceMiles, 10);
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
  assert.equal(storedQuote.distance_miles, 10);
  assert.equal(storedQuote.duration_minutes, 20);
  assert.equal(storedQuote.provisional, true);
  assert.equal(storedQuote.pricing_version, "sample-v4");
  assert.equal(storedQuote.route_geometry.type, "LineString");
  assert.equal(calls.filter((call) => call.url.origin === "https://api.geoapify.com").length, 3);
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
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      const pickup = url.searchParams.get("id") === "disabled-pickup-001";
      return jsonResponse({
        features: [{
          properties: pickup
            ? { feature_type: "details", place_id: "disabled-pickup-001", formatted: "Pickup, Cincinnati", lat: 39.1, lon: -84.5, country_code: "us", state_code: "OH" }
            : { feature_type: "details", place_id: "disabled-destination-002", formatted: "Destination, Cincinnati", lat: 39.2, lon: -84.4, country_code: "us", state_code: "OH" },
        }],
      });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      return jsonResponse({
        features: [{
          properties: { distance: 16_093.44, time: 1_200 },
          geometry: { type: "LineString", coordinates: [[-84.5, 39.1], [-84.4, 39.2]] },
        }],
      });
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
        pickup: { placeId: "disabled-pickup-001" },
        destination: { placeId: "disabled-destination-002" },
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
  assert.equal(calls.filter(({ url }) => url.origin === "https://api.geoapify.com").length, 3);
});

test("anonymous route estimates work without Supabase and never persist a quote", async (t) => {
  const calls = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    calls.push(url);
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      const pickup = url.searchParams.get("id") === "guest-pickup-001";
      return jsonResponse({
        features: [{
          properties: pickup
            ? { feature_type: "details", place_id: "guest-pickup-001", formatted: "Guest pickup, Cincinnati", lat: 39.1, lon: -84.5, country_code: "us", state_code: "OH" }
            : { feature_type: "details", place_id: "guest-destination-002", formatted: "Guest destination, Cincinnati", lat: 39.2, lon: -84.4, country_code: "us", state_code: "OH" },
        }],
      });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      return jsonResponse({
        features: [{
          properties: { distance: 1_609.344, time: 60 },
          geometry: { type: "LineString", coordinates: [[-84.5, 39.1], [-84.4, 39.2]] },
        }],
      });
    }
    assert.fail(`Anonymous estimates must not call Supabase: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      body: {
        pickup: { placeId: "guest-pickup-001" },
        destination: { placeId: "guest-destination-002" },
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
  assert.equal(payload.quote.fare.total, 9);
  assert.equal(calls.length, 3);
  assert.equal(calls.some((url) => url.origin === SUPABASE_URL), false);
});

test("route quotes retry an unreachable named place with the exact in-area Geoapify result", async (t) => {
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
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      const airport = url.searchParams.get("id") === "cvg-airport-place-id-001";
      return jsonResponse({
        features: [{
          properties: airport
            ? {
                feature_type: "details",
                place_id: "canonical-cvg-airport-place-id-001",
                formatted: "Cincinnati/Northern Kentucky International Airport, Hebron, KY",
                lat: 39.0499064,
                lon: -84.6651575,
                country_code: "us",
                state_code: "KY",
                name: "Cincinnati/Northern Kentucky International Airport",
                datasource: { sourcename: "openstreetmap", raw: { osm_type: "r", osm_id: 9267410 } },
              }
            : {
                feature_type: "details",
                place_id: "canonical-union-terminal-place-id-002",
                formatted: "Cincinnati Union Terminal, Cincinnati, OH",
                lat: 39.1099541,
                lon: -84.5374729,
                country_code: "us",
                state_code: "OH",
              },
        }],
      });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      routeCalls += 1;
      if (routeCalls === 1) {
        assert.equal(url.searchParams.get("waypoints"), "39.0499064,-84.6651575|39.1099541,-84.5374729");
        return jsonResponse({ statusCode: 400, error: "Bad Request", message: "No suitable edges near location. Please check waypoint coordinate order (lat/lon)." }, 400);
      }
      assert.equal(routeCalls, 2);
      assert.equal(url.searchParams.get("waypoints"), "39.0552484,-84.6561674|39.1099541,-84.5374729");
      return jsonResponse({
        features: [{
          properties: { distance: 8_046.72, time: 600 },
          geometry: { type: "LineString", coordinates: [[-84.6561674, 39.0552484], [-84.5374729, 39.1099541]] },
        }],
      });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/geocode/search") {
      assert.equal(url.searchParams.get("name"), "Cincinnati/Northern Kentucky International Airport");
      assert.equal(url.searchParams.get("type"), "amenity");
      assert.equal(url.searchParams.get("filter"), "rect:-90,36,-80,42.2|countrycode:us");
      assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
      return jsonResponse({
        features: [
          {
            properties: {
              place_id: "cvg-airport-place-id-001",
              formatted: "Same airport outside the service area",
              lat: 40.5,
              lon: -80.2,
              country_code: "us",
              state_code: "PA",
              result_type: "amenity",
            },
          },
          {
            properties: {
              place_id: "different-airport-place-id-999",
              formatted: "Cincinnati/Northern Kentucky International Airport, Hebron, KY",
              lat: 39.04,
              lon: -84.66,
              country_code: "us",
              state_code: "KY",
              result_type: "amenity",
              datasource: { sourcename: "openstreetmap" },
            },
          },
          {
            properties: {
              place_id: "cvg-airport-place-id-001",
              formatted: "Cincinnati/Northern Kentucky International Airport, Hebron, KY",
              lat: 39.0552484,
              lon: -84.6561674,
              country_code: "us",
              state_code: "KY",
              result_type: "amenity",
              datasource: { sourcename: "openstreetmap" },
            },
          },
        ],
      });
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
        pickup: { placeId: "cvg-airport-place-id-001" },
        destination: { placeId: "union-terminal-place-id-002" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv({ BOOKING_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 201);
  assert.equal(payload.quote.bookingEligible, true);
  assert.equal(payload.quote.route.distanceMiles, 5);
  assert.equal(storedQuote.pickup_latitude, 39.0552484);
  assert.equal(storedQuote.pickup_longitude, -84.6561674);
  assert.equal(storedQuote.destination_latitude, 39.1099541);
  assert.equal(storedQuote.destination_longitude, -84.5374729);
  assert.equal(calls.filter(({ url }) => url.pathname === "/v1/routing").length, 2);
  assert.equal(calls.filter(({ url }) => url.pathname === "/v1/geocode/search").length, 1);
});

test("route quotes do not retry non-placement Geoapify errors", async (t) => {
  let routeCalls = 0;
  let nameSearchCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      const airport = url.searchParams.get("id") === "no-path-airport-place-id-001";
      return jsonResponse({
        features: [{
          properties: airport
            ? { feature_type: "details", place_id: "no-path-airport-place-id-001", formatted: "Airport, Hebron, KY", lat: 39.0499, lon: -84.6651, country_code: "us", state_code: "KY", name: "Airport" }
            : { feature_type: "details", place_id: "no-path-destination-place-id-002", formatted: "Cincinnati, OH", lat: 39.1099, lon: -84.5374, country_code: "us", state_code: "OH" },
        }],
      });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      routeCalls += 1;
      return jsonResponse({ statusCode: 400, error: "Bad Request", message: "No path could be found for input." }, 400);
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/geocode/search") {
      nameSearchCalls += 1;
      return jsonResponse({ features: [] });
    }
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      body: {
        pickup: { placeId: "no-path-airport-place-id-001" },
        destination: { placeId: "no-path-destination-place-id-002" },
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
  assert.equal(nameSearchCalls, 0);
});

test("multi-stop route estimates preserve stops, flatten route legs, and remain unbookable without a stop fee", async (t) => {
  const calls = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    calls.push(url);
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      const placeId = url.searchParams.get("id");
      const places = {
        "guest-pickup-001": { formatted: "Pickup, Cincinnati", lat: 39.1, lon: -84.5, country_code: "us", state_code: "OH" },
        "middle-stop-002": { formatted: "Stop, Covington", lat: 39.09, lon: -84.51, country_code: "us", state_code: "US-KY" },
        "guest-destination-003": { formatted: "Destination, Lawrenceburg", lat: 39.09, lon: -84.86, country_code: "us", state_code: "IN" },
      };
      const returnedPlaceId = placeId === "middle-stop-002" ? "canonical-middle-stop-002" : placeId;
      return jsonResponse({ features: [{ properties: { feature_type: "details", place_id: returnedPlaceId, ...places[placeId] } }] });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      assert.equal(url.searchParams.get("waypoints"), "39.1,-84.5|39.09,-84.51|39.09,-84.86");
      assert.equal(url.searchParams.get("intermediate_waypoint_mode"), "stopover");
      return jsonResponse({
        features: [{
          properties: { distance: 16_093.44, time: 1_200 },
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [[-84.5, 39.1], [-84.51, 39.09]],
              [[-84.51, 39.09], [-84.86, 39.09]],
            ],
          },
        }],
      });
    }
    assert.fail(`Unpriced public stop estimates must not persist in Supabase: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/route-quote", {
      method: "POST",
      body: {
        pickup: { placeId: "guest-pickup-001" },
        stops: [{ placeId: "middle-stop-002" }],
        destination: { placeId: "guest-destination-003" },
        pickupAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        passengerCount: 1,
      },
    }),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.quote.stops.length, 1);
  assert.equal(payload.quote.stops[0].placeId, "canonical-middle-stop-002");
  assert.equal(payload.quote.route.geometry.type, "LineString");
  assert.deepEqual(payload.quote.route.geometry.coordinates, [
    [-84.5, 39.1],
    [-84.51, 39.09],
    [-84.86, 39.09],
  ]);
  assert.equal(payload.quote.fare.stopCount, 1);
  assert.equal(payload.quote.fare.stopCharge, null);
  assert.equal(payload.quote.fare.knownSubtotal, 28);
  assert.equal(payload.quote.fare.bookable, false);
  assert.equal(payload.quote.fare.total, null);
  assert.equal(payload.quote.bookingEligible, false);
  assert.equal(calls.length, 4);
});

test("public address autocomplete filters to Ohio, Kentucky, and Indiana without Supabase config", async (t) => {
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/geocode/autocomplete") {
      requests.push(url.pathname);
      const filter = url.searchParams.get("filter") || "";
      assert.equal(filter, "rect:-90,36,-80,42.2|countrycode:us");
      assert.equal(url.searchParams.get("bias"), null);
      assert.equal(url.searchParams.get("format"), "geojson");
      assert.equal(url.searchParams.get("limit"), "20");
      assert.equal(url.searchParams.get("type"), null);
      assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
      assert.equal(headers.has("authorization"), false);
      return jsonResponse({
        features: [
          { properties: { place_id: "illinois-result-001", formatted: "Chicago, IL", lat: 41.88, lon: -87.63, country_code: "us", state_code: "IL" } },
          { properties: { place_id: "west-virginia-result-002", formatted: "Wheeling, WV", lat: 40.064, lon: -80.721, country_code: "us", state_code: "WV" } },
          { properties: { place_id: "tennessee-result-003", formatted: "Nashville, TN", lat: 36.163, lon: -86.782, country_code: "us", state_code: "TN" } },
          { properties: { place_id: "michigan-result-004", formatted: "Detroit, MI", lat: 42.331, lon: -83.046, country_code: "us", state_code: "MI" } },
          { properties: { place_id: "virginia-result-005", formatted: "Bristol, VA", lat: 36.596, lon: -82.188, country_code: "us", state_code: "VA" } },
          { properties: { place_id: "pennsylvania-result-006", formatted: "Erie, PA", lat: 42.129, lon: -80.085, country_code: "us", state_code: "PA" } },
          { properties: { place_id: "ohio-result-001", formatted: "Cincinnati, OH", lat: 39.1, lon: -84.5, country_code: "us", state_code: "OH", result_type: "city" } },
          { properties: { place_id: "kentucky-result-002", formatted: "Louisville, KY", lat: 38.25, lon: -85.75, country_code: "us", state_code: "US-KY" } },
          { properties: { place_id: "indiana-result-003", formatted: "Indianapolis, IN", lat: 39.77, lon: -86.16, country_code: "us", state_code: "Indiana" } },
          { properties: { place_id: "western-kentucky-result-004", formatted: "Paducah, KY", lat: 37.083, lon: -88.6, country_code: "us", state_code: "KY" } },
          { properties: { place_id: "southern-kentucky-result-005", formatted: "South Fulton, KY", lat: 36.50, lon: -88.87, country_code: "us", state_code: "KY" } },
          { properties: { place_id: "eastern-ohio-result-006", formatted: "East Liverpool, OH", lat: 40.63, lon: -80.57, country_code: "us", state_code: "OH" } },
          { properties: { place_id: "missing-state-result-007", formatted: "Unverified address", lat: 39.1, lon: -84.5, country_code: "us" } },
        ],
      });
    }
    assert.fail(`Unexpected mocked request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=Cincinnati"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions.map(({ placeId }) => placeId), [
    "ohio-result-001",
    "kentucky-result-002",
    "indiana-result-003",
    "western-kentucky-result-004",
    "southern-kentucky-result-005",
    "eastern-ohio-result-006",
  ]);
  assert.deepEqual(requests, ["/v1/geocode/autocomplete"]);
  for (const suggestion of payload.suggestions) {
    assert.ok(suggestion.lat >= 36 && suggestion.lat <= 42.2);
    assert.ok(suggestion.lon >= -90 && suggestion.lon <= -80);
  }
});

test("named-place search finds the Cincinnati airport and filters other states", async (t) => {
  const requests = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    requests.push({
      pathname: url.pathname,
      text: url.searchParams.get("text"),
      name: url.searchParams.get("name"),
      type: url.searchParams.get("type"),
      limit: url.searchParams.get("limit"),
      filter: url.searchParams.get("filter"),
    });
    assert.equal(url.searchParams.get("filter"), "rect:-90,36,-80,42.2|countrycode:us");
    assert.equal(url.searchParams.get("format"), "geojson");
    assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
    if (requests.length === 1) {
      assert.equal(url.pathname, "/v1/geocode/autocomplete");
      assert.equal(url.searchParams.get("text"), "CVG airport in Cincinnati/Hebron KY");
      assert.equal(url.searchParams.get("name"), null);
      assert.equal(url.searchParams.get("type"), null);
      assert.equal(url.searchParams.get("limit"), "20");
      return jsonResponse({
        features: [
          {
            properties: {
              place_id: "cvg-fire-station-place-id",
              formatted: "CVG Airport Fire Station #2, Clay Drive, Boone County, KY 41025, United States",
              lat: 39.0623537,
              lon: -84.6649254,
              country_code: "us",
              state_code: "KY",
              result_type: "amenity",
            },
          },
        ],
      });
    }
    assert.equal(url.pathname, "/v1/geocode/search");
    assert.equal(url.searchParams.get("text"), null);
    assert.equal(url.searchParams.get("name"), "Cincinnati/Northern Kentucky International Airport");
    assert.equal(url.searchParams.get("type"), "amenity");
    assert.equal(url.searchParams.get("limit"), "10");
    return jsonResponse({
      features: [
        {
          properties: {
            place_id: "cincinnati-nky-airport-place-id",
            formatted: "Cincinnati/Northern Kentucky International Airport, Wendell Ford Boulevard, Boone County, KY 41025, United States of America",
            lat: 39.0552484,
            lon: -84.6561674,
            country_code: "us",
            state_code: "KY",
          },
        },
        {
          properties: {
            place_id: "cvg-fire-station-place-id",
            formatted: "CVG Airport Fire Station #2, Clay Drive, Boone County, KY 41025, United States",
            lat: 39.0623537,
            lon: -84.6649254,
            country_code: "us",
            state_code: "KY",
          },
        },
        {
          properties: {
            place_id: "pittsburgh-airport-place-id",
            formatted: "Pittsburgh International Airport, Pittsburgh, PA, United States",
            lat: 40.4961,
            lon: -80.2567,
            country_code: "us",
            state_code: "PA",
          },
        },
      ],
    });
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=CVG%20airport%20in%20Cincinnati%2FHebron%20KY"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions, [
    {
      placeId: "cincinnati-nky-airport-place-id",
      label: "Cincinnati/Northern Kentucky International Airport, Wendell Ford Boulevard, Boone County, KY 41025, United States of America",
      lat: 39.0552484,
      lon: -84.6561674,
    },
    {
      placeId: "cvg-fire-station-place-id",
      label: "CVG Airport Fire Station #2, Clay Drive, Boone County, KY 41025, United States",
      lat: 39.0623537,
      lon: -84.6649254,
    },
  ]);
  assert.deepEqual(requests, [
    {
      pathname: "/v1/geocode/autocomplete",
      text: "CVG airport in Cincinnati/Hebron KY",
      name: null,
      type: null,
      limit: "20",
      filter: "rect:-90,36,-80,42.2|countrycode:us",
    },
    {
      pathname: "/v1/geocode/search",
      text: null,
      name: "Cincinnati/Northern Kentucky International Airport",
      type: "amenity",
      limit: "10",
      filter: "rect:-90,36,-80,42.2|countrycode:us",
    },
  ]);
});

test("CVG alias prioritizes the airport and keeps other in-area suggestions", async (t) => {
  const requests = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    requests.push(url);
    assert.equal(url.searchParams.get("filter"), "rect:-90,36,-80,42.2|countrycode:us");
    assert.equal(url.searchParams.get("format"), "geojson");
    assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
    if (url.pathname === "/v1/geocode/autocomplete") {
      assert.equal(url.searchParams.get("text"), "CVG");
      assert.equal(url.searchParams.get("name"), null);
      return jsonResponse({
        features: [
          {
            properties: {
              place_id: "cvg-terminal-road-place-id",
              formatted: "CVG Terminal Road, Boone County, KY, United States",
              lat: 39.058,
              lon: -84.662,
              country_code: "us",
              state_code: "KY",
              result_type: "building",
            },
          },
        ],
      });
    }
    assert.equal(url.pathname, "/v1/geocode/search");
    assert.equal(url.searchParams.get("text"), null);
    assert.equal(url.searchParams.get("name"), "Cincinnati/Northern Kentucky International Airport");
    assert.equal(url.searchParams.get("type"), "amenity");
    return jsonResponse({
      features: [
        {
          properties: {
            place_id: "cvg-fire-station-place-id",
            formatted: "CVG Airport Fire Station #2, Clay Drive, Boone County, KY 41025, United States",
            lat: 39.0623537,
            lon: -84.6649254,
            country_code: "us",
            state_code: "KY",
          },
        },
        {
          properties: {
            place_id: "cincinnati-nky-airport-place-id",
            formatted: "Cincinnati/Northern Kentucky International Airport, Wendell Ford Boulevard, Boone County, KY 41025, United States of America",
            lat: 39.0552484,
            lon: -84.6561674,
            country_code: "us",
            state_code: "KY",
          },
        },
        {
          properties: {
            place_id: "pittsburgh-airport-place-id",
            formatted: "Pittsburgh International Airport, Pittsburgh, PA, United States",
            lat: 40.4961,
            lon: -80.2567,
            country_code: "us",
            state_code: "PA",
          },
        },
      ],
    });
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=CVG"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions.map(({ placeId }) => placeId), [
    "cincinnati-nky-airport-place-id",
    "cvg-fire-station-place-id",
    "cvg-terminal-road-place-id",
  ]);
  assert.match(payload.suggestions[0].label, /^Cincinnati\/Northern Kentucky International Airport,/);
  assert.equal(payload.suggestions.some(({ placeId }) => placeId === "pittsburgh-airport-place-id"), false);
  assert.deepEqual(requests.map((url) => url.pathname), [
    "/v1/geocode/autocomplete",
    "/v1/geocode/search",
  ]);
});

test("CVG alias falls back to an exact official-name search and keeps other suggestions", async (t) => {
  const requests = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    requests.push({
      pathname: url.pathname,
      text: url.searchParams.get("text"),
      name: url.searchParams.get("name"),
      type: url.searchParams.get("type"),
      limit: url.searchParams.get("limit"),
    });
    assert.equal(url.searchParams.get("filter"), "rect:-90,36,-80,42.2|countrycode:us");
    assert.equal(url.searchParams.get("format"), "geojson");
    assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);

    if (requests.length === 1) {
      assert.equal(url.pathname, "/v1/geocode/autocomplete");
      return jsonResponse({
        features: [{
          properties: {
            place_id: "cvg-parking-place-id",
            formatted: "CVG Parking Garage, Hebron, KY, United States",
            lat: 39.055,
            lon: -84.66,
            country_code: "us",
            state_code: "KY",
          },
        }],
      });
    }
    if (requests.length === 2) {
      assert.equal(url.pathname, "/v1/geocode/search");
      assert.equal(url.searchParams.get("text"), null);
      assert.equal(url.searchParams.get("name"), "Cincinnati/Northern Kentucky International Airport");
      return jsonResponse({
        features: [{
          properties: {
            place_id: "cvg-fire-station-place-id",
            formatted: "CVG Airport Fire Station #2, Hebron, KY, United States",
            lat: 39.062,
            lon: -84.665,
            country_code: "us",
            state_code: "KY",
          },
        }],
      });
    }

    assert.equal(requests.length, 3);
    assert.equal(url.pathname, "/v1/geocode/search");
    assert.equal(url.searchParams.get("text"), "Cincinnati/Northern Kentucky International Airport");
    assert.equal(url.searchParams.get("name"), null);
    assert.equal(url.searchParams.get("type"), null);
    return jsonResponse({
      features: [
        {
          properties: {
            place_id: "cincinnati-nky-airport-place-id",
            formatted: "Cincinnati/Northern Kentucky International Airport, Hebron, KY, United States",
            lat: 39.0552,
            lon: -84.6562,
            country_code: "us",
            state_code: "KY",
          },
        },
        {
          properties: {
            place_id: "cvg-fire-station-place-id",
            formatted: "CVG Airport Fire Station #2, Hebron, KY, United States",
            lat: 39.062,
            lon: -84.665,
            country_code: "us",
            state_code: "KY",
          },
        },
        {
          properties: {
            place_id: "outside-service-area-airport",
            formatted: "Pittsburgh International Airport, Pittsburgh, PA, United States",
            lat: 40.4961,
            lon: -80.2567,
            country_code: "us",
            state_code: "PA",
          },
        },
      ],
    });
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=CVG"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions.map(({ placeId }) => placeId), [
    "cincinnati-nky-airport-place-id",
    "cvg-fire-station-place-id",
    "cvg-parking-place-id",
  ]);
  assert.match(payload.suggestions[0].label, /^Cincinnati\/Northern Kentucky International Airport,/);
  assert.equal(payload.suggestions.some(({ placeId }) => placeId === "outside-service-area-airport"), false);
  assert.deepEqual(requests, [
    {
      pathname: "/v1/geocode/autocomplete",
      text: "CVG",
      name: null,
      type: null,
      limit: "20",
    },
    {
      pathname: "/v1/geocode/search",
      text: null,
      name: "Cincinnati/Northern Kentucky International Airport",
      type: "amenity",
      limit: "10",
    },
    {
      pathname: "/v1/geocode/search",
      text: "Cincinnati/Northern Kentucky International Airport",
      name: null,
      type: null,
      limit: "20",
    },
  ]);
});

test("named-place search removes only the trailing location qualifier", async (t) => {
  const requests = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    requests.push(url);
    assert.equal(url.searchParams.get("filter"), "rect:-90,36,-80,42.2|countrycode:us");
    assert.equal(url.searchParams.get("format"), "geojson");
    assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
    if (url.pathname === "/v1/geocode/autocomplete") {
      assert.equal(url.searchParams.get("text"), "Hole in the Wall in Newport KY");
      return jsonResponse({ features: [] });
    }
    assert.equal(url.pathname, "/v1/geocode/search");
    assert.equal(url.searchParams.get("text"), null);
    assert.equal(url.searchParams.get("name"), "Hole in the Wall");
    assert.equal(url.searchParams.get("type"), "amenity");
    return jsonResponse({
      features: [
        {
          properties: {
            place_id: "hole-in-the-wall-newport-place-id",
            formatted: "Hole in the Wall, Newport, KY, United States",
            lat: 38.9517,
            lon: -84.3491,
            country_code: "us",
            state_code: "KY",
          },
        },
      ],
    });
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=Hole%20in%20the%20Wall%20in%20Newport%20KY"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.suggestions[0]?.label, "Hole in the Wall, Newport, KY, United States");
  assert.deepEqual(requests.map((url) => url.pathname), ["/v1/geocode/autocomplete", "/v1/geocode/search"]);
});

test("explicit full address search uses Geoapify geocoding and keeps the state filter", async (t) => {
  const requests = [];
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    requests.push(url);
    assert.equal(url.origin, "https://api.geoapify.com");
    assert.equal(url.searchParams.get("text"), "3214 Goodwin Schoolhouse");
    assert.equal(url.pathname, "/v1/geocode/search");
    assert.equal(url.searchParams.get("filter"), "rect:-90,36,-80,42.2|countrycode:us");
    assert.equal(url.searchParams.get("format"), "geojson");
    assert.equal(url.searchParams.get("limit"), "20");
    assert.equal(url.searchParams.get("name"), null);
    assert.equal(url.searchParams.get("type"), null);
    assert.equal(url.searchParams.get("apiKey"), GEOAPIFY_API_KEY);
    return jsonResponse({
      features: [
        {
          properties: {
            place_id: "goodwin-schoolhouse-result-001",
            formatted: "3214 Goodwin Schoolhouse Road, Ohio, United States",
            lat: 39.1,
            lon: -84.5,
            country_code: "us",
            state: "Ohio",
          },
        },
        {
          properties: {
            place_id: "outside-service-area-result-001",
            formatted: "3214 Goodwin Schoolhouse Road, Pennsylvania, United States",
            lat: 41.9,
            lon: -77.7,
            country_code: "us",
            state_code: "PA",
          },
        },
      ],
    });
  });

  const response = await worker.fetch(
    apiRequest("/api/address?q=3214%20Goodwin%20Schoolhouse&mode=full"),
    makeEnv({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: undefined }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload.suggestions, [
    {
      placeId: "goodwin-schoolhouse-result-001",
      label: "3214 Goodwin Schoolhouse Road, Ohio, United States",
      lat: 39.1,
      lon: -84.5,
    },
  ]);
  assert.deepEqual(requests.map((url) => url.pathname), ["/v1/geocode/search"]);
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
        { day_of_week: 5, start_time: "13:15:00", end_time: "18:00:00" },
      ]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/set_driver_availability") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), {
        p_availability: [
          { day_of_week: 2, start_time: "09:00", end_time: "12:30" },
          { day_of_week: 6, start_time: "10:15", end_time: "16:45" },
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
      { dayOfWeek: 5, startTime: "13:15", endTime: "18:00" },
    ],
  });

  const saveResponse = await worker.fetch(
    apiRequest("/api/driver/availability", {
      method: "PUT",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {
        availability: [
          { dayOfWeek: 6, startTime: "10:15", endTime: "16:45" },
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
      { dayOfWeek: 6, startTime: "10:15", endTime: "16:45" },
    ],
  });
  assert.equal(calls.length, 6);
});

test("recurring booking atomically saves payment and per-occurrence dispatch", async (t) => {
  const calls = [];
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const quoteId = "33333333-3333-4333-8333-333333333333";
  const idempotencyKey = "44444444-4444-4444-8444-444444444444";
  const seriesId = "55555555-5555-4555-8555-555555555555";
  const requestedDriverId = "66666666-6666-4666-8666-666666666666";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger", full_name: "Passenger Example", phone: "+1 555 0100" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/create_recurring_bookings_with_dispatch") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), {
        p_quote_id: quoteId,
        p_idempotency_key: idempotencyKey,
        p_weekdays: [1, 3],
        p_start_date: "2027-01-04",
        p_end_date: "2027-01-20",
        p_pickup_time: "10:30",
        p_payment_method: "cash_app",
        p_requested_driver_id: requestedDriverId,
      });
      return jsonResponse({
        series: { id: seriesId, status: "active", weekdays: [1, 3], start_date: "2027-01-04", end_date: "2027-01-20", pickup_time: "10:30:00", time_zone: "America/New_York" },
        bookings: [{
          id: bookingId, passenger_id: USER_ID, recurring_series_id: seriesId, status: "pending",
          payment_method: "cash_app", payment_status: "due_on_arrival", dispatch_status: "waiting",
          pickup_label: "Pickup, Cincinnati", destination_label: "Destination, Cincinnati",
          stops: [{ place_id: "stop-001", label: "Stop, Cincinnati", latitude: 39.15, longitude: -84.45 }],
          stop_count: 1, fare_stop_cents: 275, fare_total_cents: 3_075,
        }],
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.equal(url.searchParams.get("booking_id"), `in.(${bookingId})`);
      return jsonResponse([{ booking_id: bookingId, passenger_name: "Passenger Example", passenger_phone: "+1 555 0100" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/get_booking_dispatch_metadata") {
      assert.deepEqual(JSON.parse(init.body), { p_booking_ids: [bookingId] });
      return jsonResponse({ metadata: [{
        bookingId, isOwnRequest: true, requestedDriverName: "Taylor", driverName: null, dispatchEvents: [],
      }] });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  }, { handleDispatchMetadata: true });

  const response = await worker.fetch(
    apiRequest("/api/recurring-bookings", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {
        quoteId, idempotencyKey, weekdays: [3, 1], startDate: "2027-01-04", endDate: "2027-01-20",
        pickupTime: "10:30", paymentMethod: "cash_app", requestedDriverId,
      },
    }),
    makeEnv({ BOOKING_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.equal(payload.series.id, seriesId);
  assert.equal(payload.bookings.length, 1);
  assert.equal(payload.bookings[0].recurring_series_id, seriesId);
  assert.equal(payload.bookings[0].stops[0].label, "Stop, Cincinnati");
  assert.equal(payload.bookings[0].passenger_name, "Passenger Example");
  assert.equal(payload.bookings[0].payment_method, "cash_app");
  assert.equal(payload.bookings[0].requestedDriverName, "Taylor");
  assert.equal(payload.bookings[0].isOwnRequest, true);
  assert.equal(calls.filter(({ url }) => url.pathname === "/rest/v1/rpc/create_recurring_bookings_with_dispatch").length, 1);
  assert.equal(calls.some(({ url }) => url.pathname === "/rest/v1/rpc/set_booking_payment_method"), false);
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
    apiRequest("/api/map/10/1/1.png", { headers: { "cf-connecting-ip": "203.0.113.8" } }),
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
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v2/place-details") {
      const pickup = url.searchParams.get("id") === "outside-place-001";
      return jsonResponse({
        features: [{
          properties: pickup
            ? { feature_type: "details", place_id: "outside-place-001", formatted: "Chicago, IL", lat: 41.88, lon: -87.63, country_code: "us", state_code: "IL" }
            : { feature_type: "details", place_id: "inside-place-002", formatted: "Cincinnati, OH", lat: 39.2, lon: -84.4, country_code: "us", state_code: "OH" },
        }],
      });
    }
    if (url.origin === "https://api.geoapify.com" && url.pathname === "/v1/routing") {
      routeCalls += 1;
      return jsonResponse({ features: [] });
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
        pickup: { placeId: "outside-place-001" },
        destination: { placeId: "inside-place-002" },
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
      assert.deepEqual(JSON.parse(init.body), {
        p_quote_id: quoteId,
        p_idempotency_key: idempotencyKey,
        p_payment_method: "venmo",
        p_requested_driver_id: requestedDriverId,
      });
      return jsonResponse({ booking: {
        id: bookingId, passenger_id: USER_ID, status: "pending", payment_method: "venmo",
        payment_status: "due_on_arrival", dispatch_status: "waiting",
      } });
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
      body: { quoteId, idempotencyKey, paymentMethod: "venmo", requestedDriverId },
    }),
    makeEnv({ BOOKING_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 201, JSON.stringify(payload));
  assert.equal(payload.booking.id, bookingId);
  assert.equal(payload.booking.passenger_phone, "+1 555 0100");
  assert.equal(payload.booking.payment_method, "venmo");
  assert.equal(payload.booking.isOwnRequest, true);
  assert.equal(payload.booking.requestedDriverName, "Taylor");
  assert.equal(Object.hasOwn(payload.booking, "passenger_id"), false);
});

test("an authenticated driver can record arrival payment through the owned booking RPC", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });

    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({ id: USER_ID, email: "driver@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse([{ id: USER_ID, role: "driver" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/mark_booking_payment_received") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({
        id: bookingId,
        status: "completed",
        payment_status: "paid",
        payment_received_at: "2027-01-15T18:00:00.000Z",
        payment_received_by: USER_ID,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/booking_contacts") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.equal(url.searchParams.get("booking_id"), `in.(${bookingId})`);
      return jsonResponse([{
        booking_id: bookingId,
        passenger_name: "Passenger Example",
        passenger_phone: "+1 555 0100",
      }]);
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/payment-received`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ BOOKING_ENABLED: "true" }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload, {
    booking: {
      id: bookingId,
      status: "completed",
      payment_status: "paid",
      payment_received_at: "2027-01-15T18:00:00.000Z",
      payment_received_by: USER_ID,
      booking_id: bookingId,
      passenger_name: "Passenger Example",
      passenger_phone: "+1 555 0100",
    },
  });
  assert.deepEqual(calls.map(({ url }) => url.pathname), [
    "/auth/v1/user",
    "/rest/v1/profiles",
    "/rest/v1/rpc/mark_booking_payment_received",
    "/rest/v1/booking_contacts",
  ]);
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
        { id: queueBookingId, status: "pending" },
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

test("a confirmed hold on a pending ride is never captured before driver acceptance", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  let stripeCalls = 0;
  let capturePreparationCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_checkout") {
      return jsonResponse({
        payment_attempt_id: "77777777-7777-4777-8777-777777777777",
        payment_status: "authorized",
        amount_cents: 2_800,
        currency: "usd",
        pickup_at: "2027-01-15T16:30:00.000Z",
        booking_status: "pending",
        checkout_session_id: null,
        checkout_url: null,
        payment_intent_id: "pi_holdpendingride001",
        checkout_expires_at: null,
        stale_payments: [],
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_capture") {
      capturePreparationCalls += 1;
    }
    if (url.origin === "https://api.stripe.com") stripeCalls += 1;
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 202);
  assert.deepEqual(payload, { paymentStatus: "authorization_pending" });
  assert.equal(capturePreparationCalls, 0);
  assert.equal(stripeCalls, 0);
});

test("Checkout retries saving the same open Stripe session after a temporary database failure", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentAttemptId = "77777777-7777-4777-8777-777777777777";
  const sessionId = "cs_test_recordretry001";
  const sessionUrl = `https://checkout.stripe.com/c/pay/${sessionId}?client=mobile#return-token`;
  const createKeys = [];
  let storeCalls = 0;
  let expireCalls = 0;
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
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_checkout") {
      return jsonResponse({
        payment_attempt_id: paymentAttemptId,
        payment_status: "pending",
        amount_cents: 2_800,
        currency: "usd",
        pickup_at: "2027-01-15T16:30:00.000Z",
        booking_status: "pending",
        checkout_session_id: null,
        checkout_url: null,
        payment_intent_id: null,
        checkout_expires_at: null,
        stale_payments: [],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/checkout/sessions") {
      createKeys.push(headers.get("idempotency-key"));
      return jsonResponse({
        id: sessionId,
        url: sessionUrl,
        status: "open",
        payment_status: "unpaid",
        livemode: false,
        expires_at: Math.floor(Date.now() / 1000) + 1_800,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname.endsWith("/expire")) {
      expireCalls += 1;
      return jsonResponse({ id: sessionId, status: "expired", livemode: false });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_checkout_session") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      const body = JSON.parse(init.body);
      assert.equal(body.p_payment_attempt_id, paymentAttemptId);
      assert.equal(body.p_checkout_url, sessionUrl);
      storeCalls += 1;
      if (storeCalls === 1) return jsonResponse({ message: "temporary database failure" }, 503);
      return jsonResponse({ recorded: true, payment_status: "authorization_pending" });
    }
    assert.fail(`Unexpected request: ${method} ${url.href}`);
  });

  const env = makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET });
  const firstResponse = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    env,
  );
  assert.equal(firstResponse.status, 502);

  const retryResponse = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    env,
  );
  const payload = await retryResponse.json();

  assert.equal(retryResponse.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload, {
    url: sessionUrl,
    paymentStatus: "authorization_pending",
  });
  assert.equal(storeCalls, 2);
  assert.equal(createKeys.length, 2);
  assert.equal(createKeys[0], createKeys[1]);
  assert.equal(expireCalls, 0);
});

test("an expired orphaned Checkout session is closed out before a fresh attempt", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const oldAttemptId = "77777777-7777-4777-8777-777777777777";
  const newAttemptId = "88888888-8888-4888-8888-888888888888";
  const expiredSessionId = "cs_test_orphanexpired001";
  const newSessionId = "cs_test_orphanretry001";
  let preparationCount = 0;
  const createKeys = [];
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
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_checkout") {
      preparationCount += 1;
      return jsonResponse({
        payment_attempt_id: preparationCount === 1 ? oldAttemptId : newAttemptId,
        payment_status: "pending",
        amount_cents: 2_800,
        currency: "usd",
        pickup_at: "2027-01-15T16:30:00.000Z",
        booking_status: "pending",
        checkout_session_id: null,
        checkout_url: null,
        payment_intent_id: null,
        checkout_expires_at: null,
        stale_payments: preparationCount === 1 ? [] : [{
          payment_attempt_id: oldAttemptId,
          amount_cents: 2_800,
          checkout_session_id: expiredSessionId,
          payment_intent_id: null,
        }],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/checkout/sessions") {
      createKeys.push(headers.get("idempotency-key"));
      const expired = createKeys.length === 1;
      return jsonResponse({
        id: expired ? expiredSessionId : newSessionId,
        url: expired ? null : `https://checkout.stripe.com/c/pay/${newSessionId}`,
        status: expired ? "expired" : "open",
        payment_status: "unpaid",
        livemode: false,
        expires_at: Math.floor(Date.now() / 1000) + 1_800,
        payment_intent: null,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_unavailable_booking_checkout_session") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      const body = JSON.parse(init.body);
      assert.equal(body.p_payment_attempt_id, oldAttemptId);
      assert.equal(body.p_booking_id, bookingId);
      assert.equal(body.p_checkout_session_id, expiredSessionId);
      assert.equal(body.p_checkout_status, "expired");
      assert.equal(body.p_payment_intent_id, null);
      return jsonResponse({ recorded: true, checkout_status: "expired" });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/checkout/sessions/${expiredSessionId}`) {
      return jsonResponse({
        id: expiredSessionId,
        url: null,
        status: "expired",
        payment_status: "unpaid",
        livemode: false,
        expires_at: Math.floor(Date.now() / 1000) + 1_800,
        payment_intent: null,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_checkout_session") {
      assert.equal(JSON.parse(init.body).p_payment_attempt_id, newAttemptId);
      return jsonResponse({ recorded: true, payment_status: "authorization_pending" });
    }
    assert.fail(`Unexpected request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.url, `https://checkout.stripe.com/c/pay/${newSessionId}`);
  assert.equal(preparationCount, 2);
  assert.equal(createKeys.length, 2);
  assert.notEqual(createKeys[0], createKeys[1]);
});

test("pending ride Checkout uses its stored fare and saves the test authorization session", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentAttemptId = "77777777-7777-4777-8777-777777777777";
  const checkoutSessionId = "cs_test_steadlanecheckout001";
  const stalePaymentAttemptId = "99999999-9999-4999-8999-999999999999";
  const staleSessionId = "cs_test_oldsession001";
  const stalePaymentIntentId = "pi_stale001";
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });

    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_checkout") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${USER_TOKEN}`);
      assert.deepEqual(JSON.parse(init.body), { p_booking_id: bookingId });
      return jsonResponse({
        payment_attempt_id: paymentAttemptId,
        payment_status: "pending",
        amount_cents: 2_800,
        currency: "usd",
        pickup_at: "2027-01-15T16:30:00.000Z",
        booking_status: "pending",
        checkout_session_id: null,
        checkout_url: null,
        payment_intent_id: null,
        checkout_expires_at: null,
        stale_payments: [{
          payment_attempt_id: stalePaymentAttemptId,
          amount_cents: 2_800,
          checkout_session_id: staleSessionId,
          payment_intent_id: stalePaymentIntentId,
        }],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/checkout/sessions/${staleSessionId}`) {
      assert.equal(method, "GET");
      return jsonResponse({
        id: staleSessionId,
        url: `https://checkout.stripe.com/c/pay/${staleSessionId}`,
        status: "open",
        payment_status: "unpaid",
        livemode: false,
        payment_intent: stalePaymentIntentId,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/checkout/sessions/${staleSessionId}/expire`) {
      assert.equal(method, "POST");
      return jsonResponse({
        id: staleSessionId,
        url: null,
        status: "expired",
        payment_status: "unpaid",
        livemode: false,
        payment_intent: stalePaymentIntentId,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${stalePaymentIntentId}`) {
      return jsonResponse({
        id: stalePaymentIntentId,
        object: "payment_intent",
        livemode: false,
        capture_method: "manual",
        status: "requires_capture",
        currency: "usd",
        amount: 2_800,
        amount_received: 0,
        amount_capturable: 2_800,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${stalePaymentIntentId}/cancel`) {
      assert.equal(method, "POST");
      return jsonResponse({
        id: stalePaymentIntentId,
        object: "payment_intent",
        livemode: false,
        capture_method: "manual",
        status: "canceled",
        currency: "usd",
        amount: 2_800,
        amount_received: 0,
        amount_capturable: 0,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/checkout/sessions") {
      assert.equal(method, "POST");
      assert.equal(headers.get("authorization"), `Bearer ${STRIPE_SECRET_KEY}`);
      const fields = new URLSearchParams(init.body);
      assert.equal(fields.get("line_items[0][price_data][unit_amount]"), "2800");
      assert.equal(fields.get("payment_intent_data[capture_method]"), "manual");
      assert.equal(fields.get("metadata[steadlane_booking_id]"), bookingId);
      assert.equal(fields.get("metadata[steadlane_payment_attempt_id]"), paymentAttemptId);
      assert.match(fields.get("success_url"), /\?checkout=return&booking_id=/);
      assert.equal(fields.get("cancel_url"), fields.get("success_url"));
      return jsonResponse({
        id: checkoutSessionId,
        url: `https://checkout.stripe.com/c/pay/${checkoutSessionId}`,
        status: "open",
        payment_status: "unpaid",
        livemode: false,
        expires_at: Math.floor(Date.now() / 1000) + 1_800,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_checkout_session") {
      assert.equal(method, "POST");
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(headers.has("authorization"), false);
      const body = JSON.parse(init.body);
      assert.equal(body.p_payment_attempt_id, paymentAttemptId);
      assert.equal(body.p_checkout_session_id, checkoutSessionId);
      assert.equal(body.p_checkout_url, `https://checkout.stripe.com/c/pay/${checkoutSessionId}`);
      assert.ok(Number.isFinite(Date.parse(body.p_checkout_expires_at)));
      return jsonResponse({ recorded: true, payment_status: "authorization_pending" });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.deepEqual(payload, {
    url: `https://checkout.stripe.com/c/pay/${checkoutSessionId}`,
    paymentStatus: "authorization_pending",
  });
  assert.equal(calls.filter((call) => call.url.origin === "https://api.stripe.com").length, 6);
  assert.equal(calls.filter((call) => call.url.pathname === "/rest/v1/rpc/record_booking_checkout_session").length, 1);
  const staleSessionExpired = calls.findIndex((call) => call.url.pathname === `/v1/checkout/sessions/${staleSessionId}/expire`);
  const staleIntentCancelled = calls.findIndex((call) => call.url.pathname === `/v1/payment_intents/${stalePaymentIntentId}/cancel`);
  const newSessionCreated = calls.findIndex((call) => call.url.pathname === "/v1/checkout/sessions");
  assert.ok(staleSessionExpired >= 0 && staleSessionExpired < staleIntentCancelled);
  assert.ok(staleIntentCancelled < newSessionCreated);
});

test("a completed old card payment is recorded for review before another Checkout opens", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const paymentAttemptId = "77777777-7777-4777-8777-777777777777";
  const staleAttemptId = "99999999-9999-4999-8999-999999999999";
  const stalePaymentIntentId = "pi_stalesucceeded001";
  let checkoutCreations = 0;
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
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_checkout") {
      return jsonResponse({
        payment_attempt_id: paymentAttemptId,
        payment_status: "pending",
        amount_cents: 2_800,
        currency: "usd",
        pickup_at: "2027-01-15T16:30:00.000Z",
        booking_status: "pending",
        checkout_session_id: null,
        checkout_url: null,
        payment_intent_id: null,
        checkout_expires_at: null,
        stale_payments: [{
          payment_attempt_id: staleAttemptId,
          amount_cents: 2_800,
          checkout_session_id: null,
          payment_intent_id: stalePaymentIntentId,
        }],
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${stalePaymentIntentId}`) {
      return jsonResponse({
        id: stalePaymentIntentId,
        object: "payment_intent",
        livemode: false,
        capture_method: "manual",
        status: "succeeded",
        currency: "usd",
        amount: 2_800,
        amount_received: 2_800,
        amount_capturable: 0,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_stale_booking_payment_success") {
      assert.equal(method, "POST");
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(headers.has("authorization"), false);
      assert.deepEqual(JSON.parse(init.body), {
        p_booking_id: bookingId,
        p_payment_attempt_id: staleAttemptId,
        p_payment_intent_id: stalePaymentIntentId,
        p_amount_received_cents: 2_800,
      });
      return jsonResponse({ recorded: true, payment_status: "reconciliation_required" });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/checkout/sessions") {
      checkoutCreations += 1;
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 409);
  assert.equal(payload.error.code, "payment_reconciliation_required");
  assert.equal(checkoutCreations, 0);
});

test("an accepted ride requests a fresh authorization when its original hold cannot be captured", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  const oldAttemptId = "77777777-7777-4777-8777-777777777777";
  const newAttemptId = "88888888-8888-4888-8888-888888888888";
  const oldSessionId = "cs_test_oldcompleted001";
  const oldPaymentIntentId = "pi_oldfailed001";
  const newSessionId = "cs_test_newauthorization001";
  const calls = [];
  let preparationCount = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method || "GET").toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_checkout") {
      preparationCount += 1;
      if (preparationCount === 1) {
        return jsonResponse({
          payment_attempt_id: oldAttemptId,
          payment_status: "capture_failed",
          amount_cents: 2_800,
          currency: "usd",
          pickup_at: "2027-01-15T16:30:00.000Z",
          booking_status: "assigned",
          checkout_session_id: oldSessionId,
          checkout_url: `https://checkout.stripe.com/c/pay/${oldSessionId}`,
          payment_intent_id: oldPaymentIntentId,
          checkout_expires_at: "2027-01-15T17:00:00.000Z",
          stale_payments: [],
        });
      }
      return jsonResponse({
        payment_attempt_id: newAttemptId,
        payment_status: "pending",
        amount_cents: 2_800,
        currency: "usd",
        pickup_at: "2027-01-15T16:30:00.000Z",
        booking_status: "assigned",
        checkout_session_id: null,
        checkout_url: null,
        payment_intent_id: null,
        checkout_expires_at: null,
        stale_payments: [{
          payment_attempt_id: oldAttemptId,
          amount_cents: 2_800,
          checkout_session_id: oldSessionId,
          payment_intent_id: oldPaymentIntentId,
        }],
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/prepare_booking_reauthorization") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.deepEqual(JSON.parse(init.body), {
        p_booking_id: bookingId,
        p_payment_attempt_id: oldAttemptId,
        p_payment_status: "authorization_failed",
      });
      return jsonResponse({ prepared: true, payment_status: "authorization_failed" });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${oldPaymentIntentId}`) {
      return jsonResponse({
        id: oldPaymentIntentId,
        object: "payment_intent",
        livemode: false,
        capture_method: "manual",
        status: "requires_payment_method",
        currency: "usd",
        amount: 2_800,
        amount_received: 0,
        amount_capturable: 0,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/checkout/sessions/${oldSessionId}`) {
      return jsonResponse({
        id: oldSessionId,
        url: `https://checkout.stripe.com/c/pay/${oldSessionId}`,
        status: "complete",
        payment_status: "unpaid",
        livemode: false,
        payment_intent: oldPaymentIntentId,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === `/v1/payment_intents/${oldPaymentIntentId}/cancel`) {
      return jsonResponse({
        id: oldPaymentIntentId,
        object: "payment_intent",
        livemode: false,
        capture_method: "manual",
        status: "canceled",
        currency: "usd",
        amount: 2_800,
        amount_received: 0,
        amount_capturable: 0,
      });
    }
    if (url.origin === "https://api.stripe.com" && url.pathname === "/v1/checkout/sessions") {
      const fields = new URLSearchParams(init.body);
      assert.equal(fields.get("metadata[steadlane_payment_attempt_id]"), newAttemptId);
      return jsonResponse({
        id: newSessionId,
        url: `https://checkout.stripe.com/c/pay/${newSessionId}`,
        status: "open",
        payment_status: "unpaid",
        livemode: false,
        expires_at: Math.floor(Date.now() / 1000) + 1_800,
      });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/rpc/record_booking_checkout_session") {
      assert.equal(headers.get("apikey"), SUPABASE_SECRET_KEY);
      assert.equal(JSON.parse(init.body).p_payment_attempt_id, newAttemptId);
      return jsonResponse({ recorded: true, payment_status: "authorization_pending" });
    }
    assert.fail(`Unexpected mocked request: ${method} ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 200, JSON.stringify(payload));
  assert.equal(payload.url, `https://checkout.stripe.com/c/pay/${newSessionId}`);
  assert.equal(preparationCount, 2);
  const oldIntentCancelled = calls.findIndex((call) => call.url.pathname === `/v1/payment_intents/${oldPaymentIntentId}/cancel`);
  const newSessionCreated = calls.findIndex((call) => call.url.pathname === "/v1/checkout/sessions");
  assert.ok(oldIntentCancelled >= 0 && oldIntentCancelled < newSessionCreated);
});

test("Checkout rejects client-supplied amounts and does not call Stripe", async (t) => {
  const bookingId = "22222222-2222-4222-8222-222222222222";
  let stripeCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.origin === "https://api.stripe.com") stripeCalls += 1;
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest(`/api/bookings/${bookingId}/checkout-session`, {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: { amount: 1, currency: "usd" },
    }),
    makeEnv({ STRIPE_SECRET_KEY }),
  );
  const payload = await response.json();

  assert.equal(response.status, 400);
  assert.equal(payload.error.code, "invalid_checkout_request");
  assert.equal(stripeCalls, 0);
});

test("Checkout stays unavailable until test payments, storage, and webhook secrets are configured", async (t) => {
  let bookingPreparationCalls = 0;
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.href === `${SUPABASE_URL}/auth/v1/user`) {
      return jsonResponse({ id: USER_ID, email: "passenger@example.test" });
    }
    if (url.origin === SUPABASE_URL && url.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: USER_ID, role: "passenger" }]);
    }
    if (url.pathname === "/rest/v1/rpc/prepare_booking_checkout") bookingPreparationCalls += 1;
    assert.fail(`Unexpected request: ${url.href}`);
  });

  const response = await worker.fetch(
    apiRequest("/api/bookings/22222222-2222-4222-8222-222222222222/checkout-session", {
      method: "POST",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
      body: {},
    }),
    makeEnv({ STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET }),
  );
  const payload = await response.json();

  assert.equal(response.status, 503);
  assert.equal(payload.error.code, "stripe_not_configured");
  assert.equal(bookingPreparationCalls, 0);
});

test("Stripe webhook verifies a card authorization and sends its exact state to the server RPC", async (t) => {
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
      p_livemode: false,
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
    livemode: false,
    data: {
      object: {
        id: paymentIntentId,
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
    STRIPE_WEBHOOK_SECRET,
    SUPABASE_SECRET_KEY,
  }));
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(payload, { received: true, duplicate: false });
  assert.equal(calls.length, 1);
});

test("Stripe refund webhooks send the cumulative refund amount to the server RPC", async (t) => {
  const paymentIntentId = "pi_steadlane001";
  const eventCreated = Math.floor(Date.now() / 1000);
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    assert.equal(url.origin, SUPABASE_URL);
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
    makeEnv({ BOOKING_ENABLED: "true" }),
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
    makeEnv({ SUPPORT_TICKETS_ENABLED: "true" }),
  );
  assert.equal(createResponse.status, 201);
  assert.equal((await createResponse.json()).ticket.id, supportId);

  const listResponse = await worker.fetch(
    apiRequest("/api/support", { headers: { authorization: `Bearer ${USER_TOKEN}` } }),
    makeEnv({ SUPPORT_TICKETS_ENABLED: "true" }),
  );
  assert.equal(listResponse.status, 200);
  assert.equal((await listResponse.json()).tickets[0].bookingId, null);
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
          provisional: true,
          description: "Gross completed provisional fares; not net earnings or a payout.",
        },
        activity: [{
          bookingId,
          completedAt: "2026-12-07T12:00:00.000Z",
          pickupLabel: "Pickup, Cincinnati",
          destinationLabel: "Destination, Cincinnati",
          grossFareCents: 2_800,
          currency: "USD",
          paymentStatus: "received",
          provisional: true,
        }],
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
  assert.match(payload.summary.description, /not net earnings or a payout/);
  assert.equal(payload.activity[0].paymentStatus, "received");
  assert.equal(payload.activity[0].provisional, true);
});

test("live ride migration declares database gates, overlap, location clearing, and row policies", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261207084744_steadlane_live_rides.sql", import.meta.url), "utf8");
  const workerSource = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
  assert.deepEqual([...sql.matchAll(/^(begin|commit);$/gm)].map(([statement]) => statement), ["begin;", "commit;"]);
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
  const updateDefinition = sql.match(/create or replace function public\.admin_set_account_role[\s\S]*?\$function\$;/)?.[0];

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
  assert.match(updateDefinition, /v_email_confirmed_at is null/);
  assert.match(updateDefinition, /for update of profile/);
  assert.match(updateDefinition, /booking\.assigned_driver_id = p_account_id/);
  assert.match(updateDefinition, /booking\.status in \('assigned', 'driver_en_route', 'arrived', 'in_progress'\)/);
  assert.match(updateDefinition, /candidate\.state = 'offered'[\s\S]+?booking\.status = 'pending'/);
  assert.match(updateDefinition, /message = 'Driver has an active ride or pending offer'/);
  assert.match(updateDefinition, /update public\.profiles as profile\s+set role = p_role/);
  assert.match(sql, /revoke all on function public\.admin_list_accounts\(text, timestamptz, uuid, integer\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.admin_list_accounts\(text, timestamptz, uuid, integer\)\s+to authenticated/);
  assert.match(sql, /revoke all on function public\.admin_set_account_role\(uuid, text\)\s+from public, anon, authenticated, service_role/);
  assert.match(sql, /grant execute on function public\.admin_set_account_role\(uuid, text\)\s+to authenticated/);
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
