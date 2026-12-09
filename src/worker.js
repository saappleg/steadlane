import { calculateFareBreakdown, DEFAULT_RATES } from "./pricing.js";
import { validateWeeklySchedule } from "./scheduling.js";
import {
  cancelStripePaymentIntent,
  captureStripePaymentIntent,
  createStripeCheckoutSession,
  expireStripeCheckoutSession,
  retrieveStripePaymentIntent,
  retrieveStripeCheckoutSession,
  verifyStripeWebhook,
} from "./stripe.js";

const MAX_API_BODY_BYTES = 20_000;
const ADMIN_ACCOUNT_PAGE_SIZE = 25;
const ADMIN_ACCOUNT_FETCH_SIZE = ADMIN_ACCOUNT_PAGE_SIZE + 1;
const MAX_ADMIN_ACCOUNT_SEARCH_LENGTH = 120;
const MAX_LABEL_LENGTH = 240;
const MAX_ROUTE_POINTS = 10_000;
const MAX_STRIPE_WEBHOOK_BYTES = 1_000_000;
const MAX_DISTANCE_MILES = 2_500;
const MAX_DURATION_MINUTES = 1_440;
const QUOTE_LIFETIME_MS = 10 * 60 * 1000;
const PRICING_VERSION = "sample-v1";
const CANONICAL_PUBLIC_ROOT = "https://steadlane.sapplegater.workers.dev/";
const ROBOTS_CONTENT = [
  "User-agent: *",
  "Disallow: /api/",
  `Sitemap: ${CANONICAL_PUBLIC_ROOT}sitemap.xml`,
  "",
].join("\n");
const SITEMAP_CONTENT = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  `  <url><loc>${CANONICAL_PUBLIC_ROOT}</loc></url>`,
  "</urlset>",
  "",
].join("\n");
const WEEKLY_SCHEDULE_TIME_ZONE = "America/New_York";
const PAYMENT_METHODS = new Set(["card", "cash", "cash_app", "venmo", "zelle", "tap_to_pay", "other"]);
const RIDE_LIFECYCLE_STATUSES = new Set(["driver_en_route", "arrived", "in_progress", "completed"]);
const SUPPORT_CATEGORIES = new Set(["safety", "ride", "payment", "account", "other"]);
const BOOKING_STATUSES = new Set([
  "pending", "assigned", "driver_en_route", "arrived", "in_progress", "completed", "cancelled",
]);
const ADDRESS_SEARCH_AREA = Object.freeze({
  westLongitude: -90,
  eastLongitude: -80,
  southLatitude: 36,
  northLatitude: 42.2,
});
const CVG_AIRPORT_OFFICIAL_NAME = "Cincinnati/Northern Kentucky International Airport";
const SERVICE_STATE_CODES = new Set(["OH", "KY", "IN"]);
const SERVICE_STATE_NAMES = new Map([
  ["OHIO", "OH"],
  ["KENTUCKY", "KY"],
  ["INDIANA", "IN"],
]);
const BOOKING_COLUMNS = [
  "id",
  "pickup_label",
  "destination_label",
  "pickup_at",
  "passenger_count",
  "distance_miles",
  "duration_minutes",
  "fare_total_cents",
  "fare_stop_cents",
  "fare_known_subtotal_cents",
  "stop_count",
  "currency",
  "status",
  "dispatch_status",
  "cancellation_reason",
  "payment_method",
  "payment_status",
  "payment_authorized_at",
  "payment_received_at",
  "payment_received_by",
  "driver_en_route_at",
  "arrived_at",
  "in_progress_at",
  "completed_at",
  "assigned_driver_id",
  "recurring_series_id",
  "created_at",
  "route_geometry",
  "stops",
].join(",");

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

function supabaseConnectSource(supabaseUrl) {
  if (typeof supabaseUrl !== "string") return null;
  let endpoint;
  try {
    endpoint = new URL(supabaseUrl);
  } catch {
    return null;
  }
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  const validRemote = endpoint.protocol === "https:" && endpoint.hostname.endsWith(".supabase.co");
  if (!validRemote && !(localHost && endpoint.protocol === "http:")) return null;
  return endpoint.origin;
}

function buildContentSecurityPolicy(env, secureRequest) {
  const connectSources = ["'self'"];
  const supabaseSource = supabaseConnectSource(env.SUPABASE_URL);
  if (supabaseSource) connectSources.push(supabaseSource);

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src ${connectSources.join(" ")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
  ];
  if (secureRequest) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

function addSecurityHeaders(response, env, secureRequest) {
  const headers = new Headers(response.headers);
  if (secureRequest) {
    headers.set("strict-transport-security", "max-age=31536000");
  } else {
    headers.delete("strict-transport-security");
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "geolocation=(self), camera=(), microphone=()");
  headers.set("content-security-policy", buildContentSecurityPolicy(env, secureRequest));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function publicStaticResponse(request) {
  const path = new URL(request.url).pathname;
  const entry = path === "/robots.txt"
    ? { body: ROBOTS_CONTENT, contentType: "text/plain; charset=utf-8" }
    : path === "/sitemap.xml"
      ? { body: SITEMAP_CONTENT, contentType: "application/xml; charset=utf-8" }
      : null;
  if (!entry) return null;
  if (!new Set(["GET", "HEAD"]).has(request.method.toUpperCase())) {
    return new Response(null, {
      status: 405,
      headers: {
        allow: "GET, HEAD",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  return new Response(request.method.toUpperCase() === "HEAD" ? null : entry.body, {
    status: 200,
    headers: {
      "content-type": entry.contentType,
      "cache-control": "public, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}

async function fetchAssetWithBrandedNotFound(request, env) {
  const response = await env.ASSETS.fetch(request);
  if (response.status !== 404 || !["GET", "HEAD"].includes(request.method.toUpperCase())) {
    return response;
  }

  let notFoundAsset;
  try {
    notFoundAsset = await env.ASSETS.fetch(new Request(new URL("/404.html", request.url)));
  } catch {
    return response;
  }
  if (
    notFoundAsset.status !== 200 ||
    !notFoundAsset.headers.get("content-type")?.toLowerCase().startsWith("text/html")
  ) {
    return response;
  }

  const headers = new Headers(notFoundAsset.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(request.method.toUpperCase() === "HEAD" ? null : notFoundAsset.body, {
    status: 404,
    statusText: "Not Found",
    headers,
  });
}

function fail(status, code, message) {
  throw new HttpError(status, code, message);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function paymentMethodIsValid(value) {
  return typeof value === "string" && PAYMENT_METHODS.has(value);
}

function currentConfig(env) {
  const supabaseUrl = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";
  const supabasePublishableKey = typeof env.SUPABASE_PUBLISHABLE_KEY === "string"
    ? env.SUPABASE_PUBLISHABLE_KEY.trim()
    : "";

  let parsedUrl;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    return null;
  }

  const localHost = ["localhost", "127.0.0.1"].includes(parsedUrl.hostname);
  const validSupabaseHost = parsedUrl.hostname.endsWith(".supabase.co");
  const validScheme = parsedUrl.protocol === "https:" || (localHost && parsedUrl.protocol === "http:");
  const validKey = supabasePublishableKey.startsWith("sb_publishable_");
  const placeholder = /YOUR_PROJECT|REPLACE_ME|REPLACE_WITH/i.test(supabaseUrl + supabasePublishableKey);
  if (
    !validScheme ||
    (!validSupabaseHost && !localHost) ||
    parsedUrl.pathname !== "/" ||
    parsedUrl.search ||
    parsedUrl.hash ||
    !validKey ||
    placeholder ||
    parsedUrl.username ||
    parsedUrl.password
  ) return null;

  return {
    supabaseUrl: parsedUrl.href.replace(/\/+$/, ""),
    supabasePublishableKey,
  };
}

function stripePaymentsAreEnabled(env) {
  const taxDisabled = env.STRIPE_AUTOMATIC_TAX_ENABLED === undefined ||
    env.STRIPE_AUTOMATIC_TAX_ENABLED === null ||
    env.STRIPE_AUTOMATIC_TAX_ENABLED === "" ||
    env.STRIPE_AUTOMATIC_TAX_ENABLED === "false";
  return env.STRIPE_PAYMENTS_ENABLED === "true" &&
    typeof env.STRIPE_SECRET_KEY === "string" &&
    /^sk_test_[A-Za-z0-9_]{20,}$/.test(env.STRIPE_SECRET_KEY.trim()) &&
    typeof env.SUPABASE_SECRET_KEY === "string" &&
    env.SUPABASE_SECRET_KEY.trim().startsWith("sb_secret_") &&
    typeof env.STRIPE_WEBHOOK_SECRET === "string" &&
    /^whsec_[A-Za-z0-9_]{20,}$/.test(env.STRIPE_WEBHOOK_SECRET.trim()) &&
    taxDisabled;
}

function bookingRequestsEnabled(env) {
  return env.BOOKING_ENABLED === "true";
}

function featureEnabled(env, name) {
  return env[name] === "true";
}

function requireFeatureEnabled(env, name, code, message) {
  if (!featureEnabled(env, name)) fail(503, code, message);
}

function requireBookingRequestsEnabled(env) {
  if (!bookingRequestsEnabled(env)) {
    fail(503, "booking_not_enabled", "Ride requests are not open yet.");
  }
}

function stopFeeCents(env) {
  const configured = env.STOP_FEE_CENTS;
  if (configured === undefined || configured === null || configured === "") return null;
  const normalized = typeof configured === "number" ? String(configured) : configured;
  if (typeof normalized !== "string" || !/^[1-9]\d{0,5}$/.test(normalized)) {
    fail(503, "invalid_stop_fee", "The configured stop fee is invalid.");
  }
  const value = Number(normalized);
  if (!Number.isSafeInteger(value) || value > 500_000) {
    fail(503, "invalid_stop_fee", "The configured stop fee is invalid.");
  }
  return value;
}

function fareRates(env) {
  const configuredStopFee = stopFeeCents(env);
  return {
    ...DEFAULT_RATES,
    stopFeePerStop: configuredStopFee === null ? null : configuredStopFee / 100,
  };
}

function isWholeCentAmount(value) {
  const cents = value * 100;
  const roundedCents = Math.round(cents);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(cents));
  return Number.isSafeInteger(roundedCents) && Math.abs(cents - roundedCents) <= tolerance;
}

function validatePricingRates(rates) {
  const keys = ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee", "stopFeePerStop"];
  if (!isPlainObject(rates) || Object.keys(rates).length !== keys.length || keys.some((key) => !Object.hasOwn(rates, key))) {
    fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  for (const key of keys.slice(0, 5)) {
    const value = rates[key];
    if (!Number.isFinite(value) || value < 0 || value > 5_000 || !isWholeCentAmount(value)) {
      fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
    }
  }
  if (rates.stopFeePerStop !== null && (
    !Number.isFinite(rates.stopFeePerStop) || rates.stopFeePerStop < 0.01 || rates.stopFeePerStop > 5_000 ||
    !isWholeCentAmount(rates.stopFeePerStop)
  )) {
    fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  return { ...rates };
}

function samplePricingSchedule(env) {
  return { rates: fareRates(env), pricingVersion: PRICING_VERSION };
}

function normalizePricingSchedule(payload) {
  if (
    !isPlainObject(payload) ||
    payload.currency !== "USD" ||
    payload.provisional !== true ||
    typeof payload.pricingVersion !== "string" ||
    !/^sample-v[1-9]\d*$/.test(payload.pricingVersion)
  ) {
    fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  return { rates: validatePricingRates(payload.rates), pricingVersion: payload.pricingVersion };
}

async function getPricingSchedule(env) {
  const config = currentConfig(env);
  if (!config) return samplePricingSchedule(env);
  let response;
  try {
    response = await fetch(`${config.supabaseUrl}/rest/v1/rpc/get_pricing_schedule`, {
      method: "POST",
      headers: {
        apikey: config.supabasePublishableKey,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch {
    fail(502, "pricing_unavailable", "The fare schedule could not be reached.");
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  if (!response.ok) {
    if (response.status === 404 && payload?.code === "PGRST202") return samplePricingSchedule(env);
    readUpstreamJson(new Response(JSON.stringify(payload), { status: response.status }), "database");
    fail(502, "pricing_unavailable", "The fare schedule could not be read.");
  }
  return normalizePricingSchedule(payload);
}

function ratePayload(schedule) {
  const rates = schedule.rates;
  return {
    currency: "USD",
    provisional: true,
    rates: {
      baseFare: rates.baseFare,
      perMile: rates.perMile,
      perMinute: rates.perMinute,
      minimumFare: rates.minimumFare,
      bookingFee: rates.bookingFee,
      stopFeePerStop: rates.stopFeePerStop,
    },
  };
}

async function enforceRateLimit(request, env, bindingName, unavailableMessage = "The public estimate service is not available yet.") {
  const limiter = env[bindingName];
  if (!limiter || typeof limiter.limit !== "function") {
    fail(503, "rate_limit_unavailable", unavailableMessage);
  }
  const ipAddress = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
  let result;
  try {
    result = await limiter.limit({ key: `ip:${ipAddress}` });
  } catch {
    fail(503, "rate_limit_unavailable", unavailableMessage);
  }
  if (result?.success !== true) {
    fail(429, "rate_limit_exceeded", "Too many requests. Wait a minute and try again.");
  }
}

function ensureSameOrigin(request) {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== requestUrl.origin) {
    fail(403, "origin_not_allowed", "This request must come from Steadlane.");
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    fail(403, "origin_not_allowed", "This request must come from Steadlane.");
  }

  const isMutation = !["GET", "HEAD"].includes(request.method.toUpperCase());
  if (isMutation && origin === null) {
    fail(403, "origin_required", "This request must come from Steadlane.");
  }
}

async function readJson(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    fail(415, "json_required", "Send this request as JSON.");
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_API_BODY_BYTES) {
    fail(413, "body_too_large", "The request is too large.");
  }
  if (!request.body) fail(400, "invalid_json", "Send a JSON request body.");

  const reader = request.body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_API_BODY_BYTES) {
        await reader.cancel();
        fail(413, "body_too_large", "The request is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let value;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    fail(400, "invalid_json", "Send a valid JSON request body.");
  }
  if (!isPlainObject(value)) fail(400, "invalid_json", "The JSON body must be an object.");
  return value;
}

async function readUpstreamJson(response, serviceName) {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // The upstream may return a non-JSON failure page. It is never relayed.
  }
  if (!response.ok) {
    if (serviceName === "auth" && response.status === 401) {
      fail(401, "sign_in_required", "Sign in again to continue.");
    }
    if (serviceName === "database" && response.status === 401) {
      fail(401, "sign_in_required", "Sign in again to continue.");
    }
    if (serviceName === "database" && response.status === 403) {
      fail(403, "not_allowed", "You do not have permission to do that.");
    }
    if (serviceName === "database" && response.status === 404 && payload?.code === "PGRST202") {
      fail(503, "database_rpc_unavailable", "The requested database feature is not installed yet.");
    }
    if (serviceName === "database" && payload?.code === "P0002") {
      fail(404, "account_not_found", "That account could not be found.");
    }
    if (serviceName === "database" && payload?.code === "23505") {
      fail(409, "already_processed", "This request was already used or processed.");
    }
    if (serviceName === "database" && payload?.code === "42501") {
      fail(404, "not_found", "The requested record was not found.");
    }
    if (serviceName === "database" && payload?.code === "22023") {
      fail(400, "invalid_request", "Check the request details and try again.");
    }
    if (serviceName === "database" && payload?.code === "P0001") {
      const message = String(payload.message || "").toLowerCase();
      if (message.includes("account email not confirmed")) {
        fail(409, "account_email_unconfirmed", "Only email-confirmed accounts can receive driver access.");
      }
      if (message.includes("driver has an active ride")) {
        fail(409, "driver_has_active_ride", "Wait until this driver’s active ride is finished before switching to passenger-only access.");
      }
      if (message.includes("expired")) fail(409, "quote_expired", "This fare quote has expired. Request a new one.");
      if (message.includes("already used")) fail(409, "quote_used", "This fare quote has already been used.");
      if (message.includes("no longer pending")) fail(409, "not_pending", "This ride request is no longer pending.");
      if (message.includes("contact details")) fail(409, "contact_required", "Add your name and phone number before requesting a ride.");
      if (message.includes("stop pricing")) fail(409, "stop_pricing_required", "A stop fee must be configured before this route can be booked.");
      if (message.includes("decision already recorded")) fail(409, "decision_recorded", "You already responded to this ride request.");
      if (message.includes("driver is not available")) fail(409, "driver_unavailable", "This pickup is outside your saved availability.");
      if (message.includes("requested driver is not listed")) fail(409, "driver_not_listed", "That driver is not currently listed for ride requests.");
      if (message.includes("drivers cannot request themselves")) fail(400, "self_driver_request", "Choose another driver for this ride.");
      if (message.includes("payment method already selected")) fail(409, "payment_method_locked", "This ride already has a payment method. Cancel the pending request to choose another.");
      if (message.includes("weekly rides require")) fail(400, "arrival_payment_required", "Weekly rides need a payment method collected on arrival.");
      if (message.includes("fresh card authorization")) fail(409, "card_authorization_required", "A current card hold is required before a driver can accept this ride.");
      if (message.includes("arrival payment method is required")) fail(409, "arrival_payment_required", "Choose a payment method collected on arrival before this ride can be accepted.");
      if (message.includes("ride is not paid on arrival") || message.includes("arrival payment is not due")) fail(409, "arrival_payment_not_due", "This ride is not ready to record an arrival payment.");
      if (message.includes("accepted before payment")) fail(409, "ride_not_accepted", "The driver must accept this ride before payment is available.");
      if (message.includes("fare is not payable")) fail(409, "fare_unavailable", "This stored fare cannot be paid yet.");
      if (message.includes("feature is disabled")) fail(503, "feature_gate_closed", "This ride feature is not enabled in the database yet.");
      if (message.includes("invalid lifecycle transition")) fail(409, "invalid_lifecycle_transition", "That ride status change is not allowed.");
      if (message.includes("overlapping active ride")) fail(409, "driver_overlap", "This pickup overlaps another ride already assigned to you.");
      if (message.includes("location point is stale")) fail(409, "stale_location", "This location update is too old. Send a fresh position.");
      if (message.includes("limited to one every five seconds")) fail(429, "location_rate_limited", "Wait five seconds before sending another location update.");
      if (message.includes("support request details")) fail(400, "invalid_support_request", "Check the support category and message.");
      if (message.includes("role")) fail(403, "role_required", "This account is not authorized for that action.");
    }
    fail(502, `${serviceName}_unavailable`, "A connected service could not complete the request.");
  }
  return payload;
}

function requireGeoapifyKey(env) {
  if (typeof env.GEOAPIFY_API_KEY !== "string" || env.GEOAPIFY_API_KEY.length < 8) {
    fail(503, "maps_not_configured", "Address and map services are not configured yet.");
  }
  return env.GEOAPIFY_API_KEY;
}

async function fetchGeoapifyJson(url) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(12_000), cache: "no-store" });
  } catch {
    fail(502, "maps_unavailable", "The address or route service could not be reached.");
  }
  if (!response.ok) {
    if (response.status === 429) fail(503, "maps_busy", "The address or route service is busy. Try again shortly.");
    fail(502, "maps_unavailable", "The address or route service could not complete the request.");
  }
  try {
    return await response.json();
  } catch {
    fail(502, "maps_invalid_response", "The address or route service returned an invalid response.");
  }
}

async function fetchGeoapifyRouteJson(url) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(12_000), cache: "no-store" });
  } catch {
    fail(502, "maps_unavailable", "The address or route service could not be reached.");
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    fail(502, "maps_invalid_response", "The address or route service returned an invalid response.");
  }
  if (!response.ok) {
    if (response.status === 429) fail(503, "maps_busy", "The address or route service is busy. Try again shortly.");
    if (
      response.status === 400 &&
      typeof payload?.message === "string" &&
      payload.message.startsWith("No suitable edges near location.")
    ) {
      return null;
    }
    fail(502, "maps_unavailable", "The address or route service could not complete the request.");
  }
  return payload;
}

async function supabaseRequest(env, path, { method = "GET", accessToken, secretKey, body, prefer } = {}) {
  const config = currentConfig(env);
  if (!config) fail(503, "supabase_not_configured", "The booking service is not configured yet.");
  const serverOnlyPostPaths = new Set([
    "/rest/v1/rpc/prepare_booking_capture",
    "/rest/v1/rpc/record_booking_capture_failure",
    "/rest/v1/rpc/prepare_booking_reauthorization",
    "/rest/v1/rpc/prepare_booking_payment_release",
    "/rest/v1/rpc/record_booking_checkout_session",
    "/rest/v1/rpc/record_unavailable_booking_checkout_session",
    "/rest/v1/rpc/expire_booking_checkout_session",
    "/rest/v1/rpc/record_stale_booking_payment_success",
    "/rest/v1/rpc/claim_pending_booking_payment_releases",
    "/rest/v1/rpc/complete_booking_payment_release",
    "/rest/v1/rpc/retry_booking_payment_release",
    "/rest/v1/rpc/review_booking_payment_release",
    "/rest/v1/rpc/process_stripe_webhook_event",
    "/rest/v1/rpc/record_booking_eta",
  ]);
  const allowedSecretOperation =
    (path === "/rest/v1/ride_quotes" && method === "POST") ||
    (serverOnlyPostPaths.has(path) && method === "POST");
  if (secretKey && (!allowedSecretOperation || accessToken)) {
    fail(500, "invalid_server_database_operation", "The server database operation is not allowed.");
  }
  const url = new URL(path, `${config.supabaseUrl}/`);
  const headers = new Headers({
    apikey: secretKey || config.supabasePublishableKey,
    accept: "application/json",
  });
  if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);
  if (body !== undefined) headers.set("content-type", "application/json");
  if (prefer) headers.set("prefer", prefer);

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch {
    fail(502, "supabase_unavailable", "The booking service could not be reached.");
  }

  if (response.status === 204) return null;
  let payload = null;
  try {
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    if (response.ok) fail(502, "supabase_invalid_response", "The booking service returned an invalid response.");
  }
  if (!response.ok) {
    return readUpstreamJson(new Response(JSON.stringify(payload), { status: response.status }), "database");
  }
  return payload;
}

function bearerToken(request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]{20,8192})$/i.exec(authorization);
  if (!match || match[1].split(".").length !== 3) {
    fail(401, "sign_in_required", "Sign in to continue.");
  }
  return match[1];
}

async function requireUser(request, env) {
  const token = bearerToken(request);
  const config = currentConfig(env);
  if (!config) fail(503, "supabase_not_configured", "The booking service is not configured yet.");
  let response;
  try {
    response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: config.supabasePublishableKey,
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    fail(502, "supabase_unavailable", "The sign-in service could not be reached.");
  }

  const user = await readUpstreamJson(response, "auth");
  if (!user || !validUuid(user.id)) fail(401, "sign_in_required", "Sign in again to continue.");
  return { id: user.id, email: typeof user.email === "string" ? user.email : null, token };
}

async function optionalUser(request, env) {
  return request.headers.has("authorization") ? requireUser(request, env) : null;
}

async function getProfile(user, env) {
  const query = new URLSearchParams({
    select: "id,role,full_name,phone,created_at",
    id: `eq.${user.id}`,
    limit: "1",
  });
  const rows = await supabaseRequest(env, `/rest/v1/profiles?${query}`, { accessToken: user.token });
  if (!Array.isArray(rows) || !rows[0]) fail(403, "profile_missing", "This account is not ready for booking yet.");
  return rows[0];
}

async function getPricingAdmin(user, env) {
  try {
    const result = await supabaseRequest(env, "/rest/v1/rpc/get_my_pricing_admin", {
      method: "POST",
      accessToken: user.token,
      body: {},
    });
    if (typeof result !== "boolean") fail(502, "profile_invalid_response", "The account service returned an invalid profile.");
    return result;
  } catch (error) {
    if (error instanceof HttpError && error.code === "database_rpc_unavailable") return false;
    throw error;
  }
}

function normalizeAdminAccount(row) {
  if (
    !isPlainObject(row) ||
    !validUuid(row.id) ||
    !(row.email === null || (
      typeof row.email === "string" &&
      row.email.length > 0 &&
      row.email.length <= 320
    )) ||
    !(row.full_name === null || (
      typeof row.full_name === "string" &&
      row.full_name.length >= 2 &&
      row.full_name.length <= 120
    )) ||
    !["passenger", "driver"].includes(row.role) ||
    !(row.email_confirmed_at === null || (
      typeof row.email_confirmed_at === "string" &&
      Number.isFinite(Date.parse(row.email_confirmed_at))
    )) ||
    typeof row.created_at !== "string" ||
    !Number.isFinite(Date.parse(row.created_at))
  ) {
    fail(502, "admin_accounts_invalid_response", "The account list returned invalid details.");
  }
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    emailConfirmedAt: row.email_confirmed_at,
    createdAt: row.created_at,
  };
}

function adminAccountSearchParams(request) {
  const params = new URL(request.url).searchParams;
  const allowed = new Set(["search", "afterCreatedAt", "afterId"]);
  for (const key of params.keys()) {
    if (!allowed.has(key) || params.getAll(key).length !== 1) {
      fail(400, "invalid_account_query", "Check the account search and try again.");
    }
  }

  const search = params.get("search")?.trim() || "";
  if (
    search.length > MAX_ADMIN_ACCOUNT_SEARCH_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(search)
  ) {
    fail(400, "invalid_account_query", "Search with up to 120 letters or numbers.");
  }

  const afterCreatedAt = params.get("afterCreatedAt");
  const afterId = params.get("afterId");
  if (
    (afterCreatedAt === null) !== (afterId === null) ||
    (afterCreatedAt !== null && (
      afterCreatedAt.length > 64 ||
      !Number.isFinite(Date.parse(afterCreatedAt)) ||
      !validUuid(afterId)
    ))
  ) {
    fail(400, "invalid_account_cursor", "The account list cursor is invalid. Refresh and try again.");
  }
  return { search, afterCreatedAt, afterId };
}

async function listAdminAccounts(request, env, user) {
  await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Owner account management is not enabled for this account.");
  }

  const { search, afterCreatedAt, afterId } = adminAccountSearchParams(request);
  const rows = await supabaseRequest(env, "/rest/v1/rpc/admin_list_accounts", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_search: search || null,
      p_after_created_at: afterCreatedAt,
      p_after_id: afterId,
      p_limit: ADMIN_ACCOUNT_FETCH_SIZE,
    },
  });
  if (!Array.isArray(rows) || rows.length > ADMIN_ACCOUNT_FETCH_SIZE) {
    fail(502, "admin_accounts_invalid_response", "The account list returned invalid details.");
  }
  const normalized = rows.map(normalizeAdminAccount);
  const hasMore = normalized.length > ADMIN_ACCOUNT_PAGE_SIZE;
  const accounts = normalized.slice(0, ADMIN_ACCOUNT_PAGE_SIZE);
  const lastAccount = accounts.at(-1);
  return {
    accounts,
    nextCursor: hasMore && lastAccount
      ? { createdAt: lastAccount.createdAt, id: lastAccount.id }
      : null,
  };
}

async function updateAdminAccountRole(request, env, user, accountId) {
  await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Owner account management is not enabled for this account.");
  }
  if (!validUuid(accountId)) {
    fail(400, "invalid_account_id", "The account ID is invalid.");
  }
  const body = await readJson(request);
  if (
    Object.keys(body).length !== 1 ||
    !Object.hasOwn(body, "role") ||
    !["passenger", "driver"].includes(body.role)
  ) {
    fail(400, "invalid_account_role", "Choose passenger-only or driver and passenger access.");
  }

  const rows = await supabaseRequest(env, "/rest/v1/rpc/admin_set_account_role", {
    method: "POST",
    accessToken: user.token,
    body: { p_account_id: accountId, p_role: body.role },
  });
  if (!Array.isArray(rows) || rows.length !== 1) {
    fail(502, "admin_accounts_invalid_response", "The account role could not be confirmed.");
  }
  const account = normalizeAdminAccount(rows[0]);
  if (account.emailConfirmedAt === null) {
    fail(502, "admin_accounts_invalid_response", "The account role could not be confirmed.");
  }
  return { account };
}

async function requireCustomer(user, env) {
  const profile = await getProfile(user, env);
  if (profile.role !== "passenger" && profile.role !== "driver") {
    fail(403, "customer_access_required", "Customer access is required for this action.");
  }
  return profile;
}

function formatProfile(user, profile, pricingAdmin = false) {
  return {
    id: profile.id,
    email: user.email,
    role: profile.role,
    full_name: profile.full_name,
    phone: profile.phone,
    created_at: profile.created_at,
    pricingAdmin,
  };
}

function validateRateUpdate(rates) {
  const keys = ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee", "stopFeePerStop"];
  if (!isPlainObject(rates) || Object.keys(rates).length !== keys.length || keys.some((key) => !Object.hasOwn(rates, key))) {
    fail(400, "invalid_rates", "Enter all six fare values using whole cents.");
  }
  for (const key of keys.slice(0, 5)) {
    if (!Number.isFinite(rates[key]) || rates[key] < 0 || rates[key] > 5_000 || !isWholeCentAmount(rates[key])) {
      fail(400, "invalid_rates", "Fare values must be between $0 and $5,000 using whole cents.");
    }
  }
  if (rates.stopFeePerStop !== null && (
    !Number.isFinite(rates.stopFeePerStop) || rates.stopFeePerStop < 0.01 || rates.stopFeePerStop > 5_000 ||
    !isWholeCentAmount(rates.stopFeePerStop)
  )) {
    fail(400, "invalid_rates", "The optional stop fee must be null or between $0.01 and $5,000 using whole cents.");
  }
  return { ...rates };
}

function normalizeDirectoryProfile(payload) {
  const profile = payload?.profile;
  if (
    !isPlainObject(profile) || typeof profile.visible !== "boolean" ||
    !(profile.displayName === null || (typeof profile.displayName === "string" && profile.displayName.length >= 2 && profile.displayName.length <= 120)) ||
    (profile.visible && profile.displayName === null)
  ) {
    fail(502, "directory_invalid_response", "The driver directory returned an invalid profile.");
  }
  return { profile: { visible: profile.visible, displayName: profile.displayName } };
}

async function listCustomerDrivers(request, env, user) {
  const profile = await requireCustomer(user, env);
  const pickupParam = new URL(request.url).searchParams.get("pickupAt");
  const pickupAt = pickupParam === null ? null : validatePickupAt(pickupParam);
  const result = await supabaseRequest(env, "/rest/v1/rpc/list_customer_drivers", {
    method: "POST",
    accessToken: user.token,
    body: { p_pickup_at: pickupAt },
  });
  if (!isPlainObject(result) || !Array.isArray(result.drivers) || result.drivers.length > 500) {
    fail(502, "directory_invalid_response", "The driver directory returned invalid results.");
  }
  const seen = new Set();
  const drivers = result.drivers.map((driver) => {
    if (
      !isPlainObject(driver) || !validUuid(driver.id) || driver.id === user.id ||
      typeof driver.displayName !== "string" || driver.displayName.trim().length < 2 || driver.displayName.length > 120 ||
      !(driver.available === null || typeof driver.available === "boolean") ||
      typeof driver.isFavorite !== "boolean" ||
      !(driver.favoritePosition === null || (Number.isInteger(driver.favoritePosition) && driver.favoritePosition >= 1 && driver.favoritePosition <= 20)) ||
      seen.has(driver.id)
    ) {
      fail(502, "directory_invalid_response", "The driver directory returned invalid results.");
    }
    seen.add(driver.id);
    return {
      id: driver.id,
      displayName: driver.displayName,
      available: driver.available,
      isFavorite: driver.isFavorite,
      favoritePosition: driver.favoritePosition,
    };
  });
  return { drivers };
}

async function getCustomerFavorites(env, user) {
  await requireCustomer(user, env);
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_customer_favorites", {
    method: "POST", accessToken: user.token, body: {},
  });
  if (!isPlainObject(result) || !Array.isArray(result.driverIds) || result.driverIds.length > 20 ||
    result.driverIds.some((id) => !validUuid(id)) || new Set(result.driverIds).size !== result.driverIds.length) {
    fail(502, "favorites_invalid_response", "The saved driver list is invalid.");
  }
  return { driverIds: result.driverIds };
}

async function setCustomerFavorites(request, env, user) {
  await requireCustomer(user, env);
  const body = await readJson(request);
  if (
    Object.keys(body).some((key) => key !== "driverIds") || !Array.isArray(body.driverIds) ||
    body.driverIds.length > 20 || body.driverIds.some((id) => !validUuid(id) || id === user.id) ||
    new Set(body.driverIds).size !== body.driverIds.length
  ) {
    fail(400, "invalid_favorites", "Choose up to 20 unique listed drivers.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/set_customer_favorites", {
    method: "POST", accessToken: user.token, body: { p_driver_ids: body.driverIds },
  });
  if (!isPlainObject(result) || !Array.isArray(result.driverIds) ||
    result.driverIds.length !== body.driverIds.length || result.driverIds.some((id, index) => id !== body.driverIds[index])) {
    fail(502, "favorites_invalid_response", "The saved driver list could not be confirmed.");
  }
  return { driverIds: result.driverIds };
}

async function getDirectoryProfile(env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_driver_directory_profile", {
    method: "POST", accessToken: user.token, body: {},
  });
  return normalizeDirectoryProfile(result);
}

async function updateDirectoryProfile(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  if (
    Object.keys(body).length !== 2 || !Object.hasOwn(body, "visible") || !Object.hasOwn(body, "displayName") ||
    typeof body.visible !== "boolean"
  ) {
    fail(400, "invalid_directory_profile", "Choose whether to list your driver profile and provide a display name.");
  }
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : null;
  if (
    (body.visible && (displayName === null || displayName.length < 2 || displayName.length > 120)) ||
    (displayName !== null && (displayName.length < 2 || displayName.length > 120))
  ) {
    fail(400, "invalid_directory_profile", "The directory display name must contain 2 to 120 characters.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/update_driver_directory_profile", {
    method: "POST", accessToken: user.token,
    body: { p_visible: body.visible, p_display_name: displayName },
  });
  return normalizeDirectoryProfile(result);
}

async function updatePricingRates(request, env, user) {
  await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Pricing administration is not enabled for this account.");
  }
  const body = await readJson(request);
  if (Object.keys(body).some((key) => key !== "rates")) fail(400, "invalid_rates", "Send a fare schedule only.");
  const rates = validateRateUpdate(body.rates);
  const result = await supabaseRequest(env, "/rest/v1/rpc/update_pricing_schedule", {
    method: "POST", accessToken: user.token, body: { p_rates: rates },
  });
  return ratePayload(normalizePricingSchedule(result));
}

function validateNameAndPhone(body) {
  if (Object.keys(body).some((key) => !["fullName", "phone"].includes(key))) {
    fail(400, "invalid_profile", "Only name and phone number can be changed here.");
  }
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (fullName.length < 2 || fullName.length > 120) {
    fail(400, "invalid_name", "Enter a name between 2 and 120 characters.");
  }
  const phoneDigits = (phone.match(/[0-9]/g) ?? []).length;
  const validPhone = (
    /^\+?[0-9 .-]+$/.test(phone) ||
    /^\+?[0-9 .-]*\([0-9]+\)[0-9 .-]*$/.test(phone)
  ) &&
    (!phone.startsWith("+") || /^\+[0-9]/.test(phone)) &&
    phoneDigits >= 7 &&
    phoneDigits <= 15 &&
    /[1-9]/.test(phone);
  if (!validPhone) {
    fail(400, "invalid_phone", "Enter a phone number with 7 to 15 digits.");
  }
  return { full_name: fullName, phone };
}

async function patchProfile(request, env, user) {
  const body = validateNameAndPhone(await readJson(request));
  const query = new URLSearchParams({ id: `eq.${user.id}`, select: "id,role,full_name,phone,created_at" });
  const rows = await supabaseRequest(env, `/rest/v1/profiles?${query}`, {
    method: "PATCH",
    accessToken: user.token,
    body,
    prefer: "return=representation",
  });
  if (!Array.isArray(rows) || !rows[0]) fail(403, "profile_missing", "This account is not ready for booking yet.");
  return formatProfile(user, rows[0], await getPricingAdmin(user, env));
}

function validatePlaceId(value, name) {
  if (typeof value !== "string" || value.length < 8 || value.length > 512 || /[\s\u0000-\u001f]/.test(value)) {
    fail(400, "invalid_place", `Choose a valid ${name} from the address suggestions.`);
  }
  return value;
}

function validatePickupAt(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    fail(400, "invalid_pickup_time", "Choose a pickup date and time with a timezone.");
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now()) {
    fail(400, "invalid_pickup_time", "Choose a pickup time in the future.");
  }
  if (timestamp > Date.now() + 365 * 24 * 60 * 60 * 1000) {
    fail(400, "invalid_pickup_time", "Choose a pickup time within the next year.");
  }
  return new Date(timestamp).toISOString();
}

function validCoordinate(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function normalizeServiceStateCode(properties) {
  if (typeof properties?.country_code !== "string" || properties.country_code.trim().toLowerCase() !== "us") {
    return null;
  }
  const candidates = [properties.state_code, properties.state];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    let normalized = candidate.trim().toUpperCase();
    if (normalized.startsWith("US-")) normalized = normalized.slice(3);
    if (SERVICE_STATE_CODES.has(normalized)) return normalized;
    const namedCode = SERVICE_STATE_NAMES.get(normalized);
    if (namedCode) return namedCode;
  }
  return null;
}

function isInsideServiceArea(place) {
  return Boolean(
    place &&
    validCoordinate(place.latitude, place.longitude) &&
    place.countryCode === "us" &&
    SERVICE_STATE_CODES.has(place.stateCode),
  );
}

async function getPlaceDetails(placeId, apiKey) {
  const url = new URL("https://api.geoapify.com/v2/place-details");
  url.searchParams.set("id", placeId);
  url.searchParams.set("apiKey", apiKey);
  const result = await fetchGeoapifyJson(url);
  const detailsFeature = Array.isArray(result?.features)
    ? result.features.find((feature) => feature?.properties?.feature_type === "details")
    : null;
  const properties = detailsFeature?.properties;
  const latitude = Number(properties?.lat);
  const longitude = Number(properties?.lon);
  const label = typeof properties?.formatted === "string" ? properties.formatted.trim() : "";
  const returnedPlaceId = properties?.place_id;
  const countryCode = typeof properties?.country_code === "string"
    ? properties.country_code.trim().toLowerCase()
    : "";
  const stateCode = normalizeServiceStateCode(properties);
  const sourceName = typeof properties?.datasource?.sourcename === "string"
    ? properties.datasource.sourcename.trim().toLowerCase()
    : "";
  const rawOsmType = properties?.datasource?.raw?.osm_type;
  const osmType = typeof rawOsmType === "string" && /^[nwr]$/i.test(rawOsmType)
    ? rawOsmType.toLowerCase()
    : "";
  const rawOsmId = Number(properties?.datasource?.raw?.osm_id);
  const osmId = Number.isSafeInteger(rawOsmId) && rawOsmId > 0 ? rawOsmId : null;
  if (
    !validCoordinate(latitude, longitude) ||
    !label ||
    typeof returnedPlaceId !== "string" ||
    returnedPlaceId.length < 8 ||
    returnedPlaceId.length > 512 ||
    /[\s\u0000-\u001f]/.test(returnedPlaceId) ||
    label.length > MAX_LABEL_LENGTH
  ) {
    fail(400, "invalid_place", "Choose an address returned by the address suggestions.");
  }
  const name = typeof properties?.name === "string" ? properties.name.trim() : "";
  return {
    label,
    latitude,
    longitude,
    placeId: returnedPlaceId,
    requestedPlaceId: placeId,
    countryCode,
    stateCode,
    sourceName,
    osmType,
    osmId,
    name: name.length <= MAX_LABEL_LENGTH ? name : "",
  };
}

async function resolveRouteablePlace(place, apiKey) {
  if (!place.name) return place;
  const result = await fetchGeoapifyJson(
    createGeoapifyAddressUrl("search", place.name, apiKey, { type: "amenity", nameSearch: true }),
  );
  const acceptedPlaceIds = new Set([place.placeId, place.requestedPlaceId]);
  const inAreaSuggestions = addressSuggestions(result?.features);
  const matchingPlace = inAreaSuggestions.find((suggestion) =>
    acceptedPlaceIds.has(suggestion.placeId) && suggestion.label === place.label,
  );
  const matchingFeature = Array.isArray(result?.features)
    ? result.features.find((feature) => {
        const properties = feature?.properties;
        const featureLabel = typeof properties?.formatted === "string" ? properties.formatted.trim() : "";
        return properties?.place_id === matchingPlace?.placeId &&
          properties?.result_type === "amenity" &&
          featureLabel === place.label &&
          isInsideServiceArea({
            latitude: Number(properties?.lat),
            longitude: Number(properties?.lon),
            countryCode: typeof properties?.country_code === "string" ? properties.country_code.trim().toLowerCase() : "",
            stateCode: normalizeServiceStateCode(properties),
          });
      })
    : null;
  const matchingSourceName = typeof matchingFeature?.properties?.datasource?.sourcename === "string"
    ? matchingFeature.properties.datasource.sourcename.trim().toLowerCase()
    : "";
  if (
    !matchingPlace ||
    !place.sourceName ||
    !place.osmType ||
    !place.osmId ||
    matchingSourceName !== place.sourceName
  ) return place;
  return {
    ...place,
    latitude: Number(matchingFeature.properties.lat),
    longitude: Number(matchingFeature.properties.lon),
  };
}

function createGeoapifyRouteUrl(places, stopCount, apiKey) {
  const url = new URL("https://api.geoapify.com/v1/routing");
  url.searchParams.set(
    "waypoints",
    places.map((place) => `${place.latitude},${place.longitude}`).join("|"),
  );
  url.searchParams.set("mode", "drive");
  if (stopCount) url.searchParams.set("intermediate_waypoint_mode", "stopover");
  url.searchParams.set("apiKey", apiKey);
  return url;
}

function normalizeRouteGeometry(geometry) {
  let coordinates;
  if (geometry?.type === "LineString" && Array.isArray(geometry.coordinates)) {
    coordinates = geometry.coordinates;
  } else if (
    geometry?.type === "MultiLineString" &&
    Array.isArray(geometry.coordinates) &&
    geometry.coordinates.length >= 1 &&
    geometry.coordinates.length <= 4
  ) {
    coordinates = [];
    for (const line of geometry.coordinates) {
      if (!Array.isArray(line) || line.length < 2) return null;
      for (const coordinate of line) {
        const previous = coordinates.at(-1);
        if (
          previous &&
          Array.isArray(coordinate) &&
          coordinate.length >= 2 &&
          Number(previous[0]) === Number(coordinate[0]) &&
          Number(previous[1]) === Number(coordinate[1])
        ) continue;
        coordinates.push(coordinate);
      }
    }
  } else {
    return null;
  }

  if (coordinates.length < 2 || coordinates.length > MAX_ROUTE_POINTS) return null;
  if (!coordinates.every((coordinate) =>
    Array.isArray(coordinate) && coordinate.length >= 2 && validCoordinate(Number(coordinate[1]), Number(coordinate[0]))
  )) return null;
  return { type: "LineString", coordinates };
}

function cents(amount) {
  const value = Math.round((amount + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(value) || value < 0) fail(400, "invalid_fare", "The fare is outside the supported range.");
  return value;
}

async function createRouteQuote(request, env) {
  const user = await optionalUser(request, env);
  if (user) await requireCustomer(user, env);
  const body = await readJson(request);
  if (!isPlainObject(body.pickup) || !isPlainObject(body.destination)) {
    fail(400, "invalid_route", "Choose a pickup and destination from the address suggestions.");
  }
  const pickupPlaceId = validatePlaceId(body.pickup.placeId, "pickup");
  const destinationPlaceId = validatePlaceId(body.destination.placeId, "destination");
  const rawStops = body.stops === undefined ? [] : body.stops;
  if (!Array.isArray(rawStops) || rawStops.length > 3) {
    fail(400, "invalid_stops", "Choose up to three intermediate stops from the address suggestions.");
  }
  const stopPlaceIds = rawStops.map((stop, index) => {
    if (!isPlainObject(stop)) fail(400, "invalid_stops", `Choose a valid stop ${index + 1} from the address suggestions.`);
    return validatePlaceId(stop.placeId, `stop ${index + 1}`);
  });
  const selectedPlaceIds = [pickupPlaceId, ...stopPlaceIds, destinationPlaceId];
  if (new Set(selectedPlaceIds).size !== selectedPlaceIds.length) {
    fail(400, "duplicate_address", "Choose a different pickup, stop, and destination for each route point.");
  }
  const pickupAt = validatePickupAt(body.pickupAt);
  const passengerCount = Number(body.passengerCount);
  if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 6) {
    fail(400, "invalid_passenger_count", "Choose between one and six passengers.");
  }

  const pricingSchedule = await getPricingSchedule(env);
  const rates = pricingSchedule.rates;
  const apiKey = requireGeoapifyKey(env);
  const resolvedPlaces = await Promise.all(
    selectedPlaceIds.map((placeId) => getPlaceDetails(placeId, apiKey)),
  );
  if (new Set(resolvedPlaces.map((place) => place.placeId)).size !== resolvedPlaces.length) {
    fail(400, "duplicate_address", "Choose a different pickup, stop, and destination for each route point.");
  }
  if (resolvedPlaces.some((place) => !isInsideServiceArea(place))) {
    fail(422, "outside_service_area", "Pickup, stops, and destination must be within Ohio, Kentucky, or Indiana.");
  }
  let routePlaces = resolvedPlaces;
  let routePayload = await fetchGeoapifyRouteJson(
    createGeoapifyRouteUrl(routePlaces, stopPlaceIds.length, apiKey),
  );
  if (routePayload === null) {
    const routeablePlaces = await Promise.all(resolvedPlaces.map((place) => resolveRouteablePlace(place, apiKey)));
    const hasAlternateWaypoint = routeablePlaces.some((place, index) =>
      place.latitude !== resolvedPlaces[index].latitude || place.longitude !== resolvedPlaces[index].longitude,
    );
    if (hasAlternateWaypoint) {
      routePlaces = routeablePlaces;
      routePayload = await fetchGeoapifyRouteJson(
        createGeoapifyRouteUrl(routePlaces, stopPlaceIds.length, apiKey),
      );
    }
  }
  if (routePayload === null) {
    fail(422, "route_unavailable", "A valid driving route could not be calculated for those addresses.");
  }

  const pickup = routePlaces[0];
  const destination = routePlaces.at(-1);
  const stops = routePlaces.slice(1, -1).map((place) => ({
    place_id: place.placeId,
    label: place.label,
    latitude: place.latitude,
    longitude: place.longitude,
  }));
  const routeFeature = Array.isArray(routePayload?.features) ? routePayload.features[0] : null;
  const distanceMeters = Number(routeFeature?.properties?.distance);
  const durationSeconds = Math.ceil(Number(routeFeature?.properties?.time));
  const geometry = normalizeRouteGeometry(routeFeature?.geometry);

  if (
    !Number.isFinite(distanceMeters) ||
    !Number.isFinite(durationSeconds) ||
    distanceMeters <= 0 ||
    durationSeconds <= 0 ||
    distanceMeters > MAX_DISTANCE_MILES * 1609.344 ||
    durationSeconds > MAX_DURATION_MINUTES * 60 ||
    !geometry
  ) {
    fail(422, "route_unavailable", "A valid driving route could not be calculated for those addresses.");
  }

  const distanceMiles = distanceMeters / 1609.344;
  const durationMinutes = Math.ceil(durationSeconds / 60);
  let fare;
  try {
    fare = calculateFareBreakdown(
      { distanceMiles, durationMinutes, stopCount: stops.length },
      rates,
    );
  } catch {
    fail(422, "fare_unavailable", "A fare estimate could not be calculated for this route.");
  }

  const fareCents = {
    base: cents(fare.baseFare),
    distance: cents(fare.distanceCharge),
    duration: cents(fare.durationCharge),
    minimumAdjustment: cents(fare.minimumAdjustment),
    bookingFee: cents(fare.bookingFee),
    stopCharge: fare.stopCharge === null ? null : cents(fare.stopCharge),
    knownSubtotal: cents(fare.knownSubtotal),
    total: fare.total === null ? null : cents(fare.total),
  };
  const displayedParts =
    fareCents.base +
    fareCents.distance +
    fareCents.duration +
    fareCents.minimumAdjustment +
    fareCents.bookingFee +
    (fareCents.stopCharge ?? 0);
  const amountToMatch = fareCents.total ?? fareCents.knownSubtotal;
  const roundingDifference = amountToMatch - displayedParts;
  if (roundingDifference !== 0) {
    const adjustmentKey = fareCents.minimumAdjustment > 0 ? "minimumAdjustment" : "distance";
    fareCents[adjustmentKey] += roundingDifference;
    if (fareCents[adjustmentKey] < 0) fail(422, "fare_unavailable", "A fare estimate could not be calculated for this route.");
  }
  if (amountToMatch > 500_000) fail(422, "fare_unavailable", "The fare estimate is outside the supported range.");

  const bookingEligible = Boolean(bookingRequestsEnabled(env) && user && fare.bookable);
  const quoteId = bookingEligible ? crypto.randomUUID() : null;
  const expiresAt = bookingEligible
    ? new Date(Date.now() + QUOTE_LIFETIME_MS).toISOString()
    : null;

  if (bookingEligible) {
    if (typeof env.SUPABASE_SECRET_KEY !== "string" || !env.SUPABASE_SECRET_KEY.startsWith("sb_secret_")) {
      fail(503, "quote_storage_not_configured", "Fare requests are not configured for booking yet.");
    }
    const quoteRow = {
      id: quoteId,
      passenger_id: user.id,
      pickup_label: pickup.label,
      pickup_latitude: pickup.latitude,
      pickup_longitude: pickup.longitude,
      destination_label: destination.label,
      destination_latitude: destination.latitude,
      destination_longitude: destination.longitude,
      stops,
      stop_count: stops.length,
      pickup_at: pickupAt,
      passenger_count: passengerCount,
      distance_meters: distanceMeters,
      duration_seconds: durationSeconds,
      distance_miles: distanceMiles,
      duration_minutes: durationMinutes,
      route_geometry: geometry,
      fare_base_cents: fareCents.base,
      fare_distance_cents: fareCents.distance,
      fare_duration_cents: fareCents.duration,
      fare_minimum_adjustment_cents: fareCents.minimumAdjustment,
      fare_booking_fee_cents: fareCents.bookingFee,
      fare_stop_cents: fareCents.stopCharge,
      fare_known_subtotal_cents: fareCents.knownSubtotal,
      fare_total_cents: fareCents.total,
      bookable: fare.bookable,
      currency: "USD",
      pricing_version: pricingSchedule.pricingVersion,
      provisional: true,
      expires_at: expiresAt,
    };

    await supabaseRequest(env, "/rest/v1/ride_quotes", {
      method: "POST",
      secretKey: env.SUPABASE_SECRET_KEY,
      body: quoteRow,
      prefer: "return=minimal",
    });
  }

  return {
    quote: {
      id: quoteId,
      expiresAt,
      currency: "USD",
      provisional: true,
      bookingEligible,
      stops: stops.map(({ place_id, label, latitude, longitude }) => ({
        placeId: place_id,
        label,
        latitude,
        longitude,
      })),
      route: {
        distanceMeters,
        durationSeconds,
        distanceMiles,
        durationMinutes,
        geometry,
      },
      fare: {
        baseFare: fareCents.base / 100,
        distanceCharge: fareCents.distance / 100,
        durationCharge: fareCents.duration / 100,
        minimumAdjustment: fareCents.minimumAdjustment / 100,
        bookingFee: fareCents.bookingFee / 100,
        stopCount: fare.stopCount,
        stopCharge: fareCents.stopCharge === null ? null : fareCents.stopCharge / 100,
        knownSubtotal: fareCents.knownSubtotal / 100,
        bookable: fare.bookable,
        total: fareCents.total === null ? null : fareCents.total / 100,
      },
    },
  };
}

async function searchAddresses(request, env) {
  const requestUrl = new URL(request.url);
  const query = requestUrl.searchParams.get("q")?.trim() || "";
  const mode = requestUrl.searchParams.get("mode") || "autocomplete";
  if (query.length < 2 || query.length > 160 || /[\u0000-\u001f]/.test(query)) {
    fail(400, "invalid_query", "Enter a location between 2 and 160 characters.");
  }
  if (mode !== "autocomplete" && mode !== "full") {
    fail(400, "invalid_query", "Choose a supported location search mode.");
  }
  const apiKey = requireGeoapifyKey(env);
  const endpoint = mode === "full" ? "search" : "autocomplete";
  const addressResult = await fetchGeoapifyJson(createGeoapifyAddressUrl(endpoint, query, apiKey));
  const addressMatches = addressSuggestions(addressResult?.features);
  const nameQuery = placeNameSearchQuery(query);
  const isCvgAirportAlias = /^cvg(?:\s+airport)?$/i.test(nameQuery);
  const resolvedNameQuery = isCvgAirportAlias ? CVG_AIRPORT_OFFICIAL_NAME : nameQuery;
  if (!isCvgAirportAlias && !shouldSearchPlaceName(nameQuery, addressResult?.features, addressMatches)) {
    return { suggestions: addressMatches };
  }

  const placeResult = await fetchGeoapifyJson(
    createGeoapifyAddressUrl("search", resolvedNameQuery, apiKey, { type: "amenity", nameSearch: true }),
  );
  let placeMatches = addressSuggestions(placeResult?.features);
  if (isCvgAirportAlias && !placeMatches.some(isCvgAirportSuggestion)) {
    const fallbackResult = await fetchGeoapifyJson(
      createGeoapifyAddressUrl("search", CVG_AIRPORT_OFFICIAL_NAME, apiKey),
    );
    const fallbackMatches = addressSuggestions(fallbackResult?.features);
    placeMatches = mergeAddressSuggestions(fallbackMatches, placeMatches);
  }
  const prioritizedPlaceMatches = isCvgAirportAlias
    ? prioritizeCvgAirportSuggestion(placeMatches)
    : placeMatches;
  return { suggestions: mergeAddressSuggestions(prioritizedPlaceMatches, addressMatches) };
}

function isCvgAirportSuggestion({ label }) {
  const normalizedLabel = label.toLowerCase();
  const officialName = CVG_AIRPORT_OFFICIAL_NAME.toLowerCase();
  return normalizedLabel === officialName || normalizedLabel.startsWith(officialName + ",");
}

function prioritizeCvgAirportSuggestion(suggestions) {
  const officialName = CVG_AIRPORT_OFFICIAL_NAME.toLowerCase();
  const airportIndex = suggestions.findIndex(({ label }) => {
    const normalizedLabel = label.toLowerCase();
    return normalizedLabel === officialName || normalizedLabel.startsWith(`${officialName},`);
  });
  if (airportIndex <= 0) return suggestions;
  return [
    suggestions[airportIndex],
    ...suggestions.slice(0, airportIndex),
    ...suggestions.slice(airportIndex + 1),
  ];
}

function placeNameSearchQuery(query) {
  let withoutLocation = query.trim();
  if (/\b(?:OH|Ohio|KY|Kentucky|IN|Indiana)\s*$/i.test(withoutLocation)) {
    const locationSeparator = withoutLocation.toLowerCase().lastIndexOf(" in ");
    if (locationSeparator > 0) {
      withoutLocation = withoutLocation.slice(0, locationSeparator).trim();
    } else {
      withoutLocation = withoutLocation
        .replace(/,\s*[^,]+,\s*(?:OH|Ohio|KY|Kentucky|IN|Indiana)\s*$/i, "")
        .replace(/,\s*[^,]*\b(?:OH|Ohio|KY|Kentucky|IN|Indiana)\s*$/i, "")
        .trim();
    }
  }
  const streetNameSuffix = /(?:^|\s)(?:street|st\.?|road|rd\.?|avenue|ave\.?|boulevard|blvd\.?|drive|dr\.?|lane|ln\.?|court|ct\.?|circle|cir\.?|highway|hwy\.?|parkway|pkwy\.?|route)\s*$/i;
  if (
    !withoutLocation ||
    /^\d/.test(withoutLocation) ||
    streetNameSuffix.test(withoutLocation)
  ) {
    return "";
  }
  return withoutLocation;
}

function shouldSearchPlaceName(nameQuery, features, addressMatches) {
  if (!nameQuery) return false;
  if (/\b(?:airport|hospital|clinic|university|college|school|hotel|mall|terminal|station|stadium|arena|museum|park)\b/i.test(nameQuery)) {
    return true;
  }
  const matchedPlaceIds = new Set(addressMatches.map(({ placeId }) => placeId));
  const clearAddressTypes = new Set(["building", "street", "suburb", "district", "postcode", "city", "county", "state", "country"]);
  return !(
    Array.isArray(features) &&
    features.some((feature) =>
      matchedPlaceIds.has(feature?.properties?.place_id) &&
      clearAddressTypes.has(feature?.properties?.result_type),
    )
  );
}

function createGeoapifyAddressUrl(endpoint, query, apiKey, { type, nameSearch = false } = {}) {
  const url = new URL(`https://api.geoapify.com/v1/geocode/${endpoint}`);
  url.searchParams.set(nameSearch ? "name" : "text", query);
  url.searchParams.set("limit", nameSearch ? "10" : "20");
  url.searchParams.set("lang", "en");
  if (type) url.searchParams.set("type", type);
  url.searchParams.set(
    "filter",
    `rect:${ADDRESS_SEARCH_AREA.westLongitude},${ADDRESS_SEARCH_AREA.southLatitude},${ADDRESS_SEARCH_AREA.eastLongitude},${ADDRESS_SEARCH_AREA.northLatitude}|countrycode:us`,
  );
  url.searchParams.set("format", "geojson");
  url.searchParams.set("apiKey", apiKey);
  return url;
}

function addressSuggestions(features) {
  const addressFeatures = Array.isArray(features) ? features : [];
  const seen = new Set();
  const suggestions = [];
  for (const feature of addressFeatures) {
    const properties = feature?.properties;
    const placeId = properties?.place_id;
    const label = typeof properties?.formatted === "string" ? properties.formatted.trim() : "";
    const latitude = Number(properties?.lat);
    const longitude = Number(properties?.lon);
    const place = {
      latitude,
      longitude,
      countryCode: typeof properties?.country_code === "string" ? properties.country_code.trim().toLowerCase() : "",
      stateCode: normalizeServiceStateCode(properties),
    };
    if (
      typeof placeId !== "string" ||
      placeId.length < 8 ||
      placeId.length > 512 ||
      !label ||
      label.length > MAX_LABEL_LENGTH ||
      !isInsideServiceArea(place) ||
      seen.has(placeId)
    ) continue;
    seen.add(placeId);
    suggestions.push({ placeId, label, lat: latitude, lon: longitude });
  }
  return suggestions;
}

function mergeAddressSuggestions(preferredSuggestions, otherSuggestions) {
  const seen = new Set();
  return [...preferredSuggestions, ...otherSuggestions].filter((suggestion) => {
    if (seen.has(suggestion.placeId)) return false;
    seen.add(suggestion.placeId);
    return true;
  });
}

function validateAvailability(input) {
  if (!Array.isArray(input) || input.length > 7) {
    fail(400, "invalid_availability", "Availability must contain no more than one window per weekday.");
  }
  const days = new Set();
  const availability = input.map((entry) => {
    if (!isPlainObject(entry)) fail(400, "invalid_availability", "Each availability window must be an object.");
    const { dayOfWeek, startTime, endTime } = entry;
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7 || days.has(dayOfWeek)) {
      fail(400, "invalid_availability", "Choose each ISO weekday once (Monday 1 through Sunday 7).");
    }
    if (
      typeof startTime !== "string" ||
      typeof endTime !== "string" ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime) ||
      startTime >= endTime
    ) {
      fail(400, "invalid_availability", "Each window must be a same-day 24-hour time range that does not cross midnight.");
    }
    days.add(dayOfWeek);
    return { dayOfWeek, startTime, endTime };
  });
  return availability.sort((left, right) => left.dayOfWeek - right.dayOfWeek);
}

function normalizeAvailabilityTime(value) {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/.test(value)) {
    fail(502, "availability_invalid_response", "The availability service returned an invalid response.");
  }
  return value.slice(0, 5);
}

async function getDriverAvailability(user, env) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const query = new URLSearchParams({
    select: "day_of_week,start_time,end_time",
    driver_id: `eq.${user.id}`,
    order: "day_of_week.asc",
  });
  const rows = await supabaseRequest(env, `/rest/v1/driver_weekly_availability?${query}`, {
    accessToken: user.token,
  });
  if (!Array.isArray(rows)) fail(502, "availability_invalid_response", "The availability service returned an invalid response.");
  return {
    availability: rows.map((row) => ({
      dayOfWeek: Number(row.day_of_week),
      startTime: normalizeAvailabilityTime(row.start_time),
      endTime: normalizeAvailabilityTime(row.end_time),
    })),
  };
}

async function saveDriverAvailability(request, user, env) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  if (Object.keys(body).some((key) => key !== "availability")) {
    fail(400, "invalid_availability", "Only the availability schedule can be changed here.");
  }
  const availability = validateAvailability(body.availability);
  const databaseAvailability = availability.map((window) => ({
    day_of_week: window.dayOfWeek,
    start_time: window.startTime,
    end_time: window.endTime,
  }));
  await supabaseRequest(env, "/rest/v1/rpc/set_driver_availability", {
    method: "POST",
    accessToken: user.token,
    body: { p_availability: databaseAvailability },
  });
  return { availability };
}

async function createRecurringBooking(request, user, env) {
  await requireCustomer(user, env);
  const body = await readJson(request);
  const hasRequestedDriver = Object.hasOwn(body, "requestedDriverId");
  if (
    Object.keys(body).some((key) => !["quoteId", "idempotencyKey", "weekdays", "startDate", "endDate", "pickupTime", "paymentMethod", "requestedDriverId"].includes(key)) ||
    !validUuid(body.quoteId) || !validUuid(body.idempotencyKey) ||
    !paymentMethodIsValid(body.paymentMethod) || body.paymentMethod === "card" ||
    (hasRequestedDriver && body.requestedDriverId !== null && !validUuid(body.requestedDriverId)) ||
    (validUuid(body.requestedDriverId) && body.requestedDriverId === user.id)
  ) {
    fail(400, "invalid_booking", "Check the quote and weekly schedule details.");
  }
  let schedule;
  try {
    schedule = validateWeeklySchedule({
      weekdays: body.weekdays,
      startDate: body.startDate,
      endDate: body.endDate,
      pickupTime: body.pickupTime,
      timeZone: WEEKLY_SCHEDULE_TIME_ZONE,
    });
  } catch (error) {
    fail(400, "invalid_recurring_schedule", error instanceof Error ? error.message : "Check the weekly schedule and try again.");
  }

  const result = await supabaseRequest(env, "/rest/v1/rpc/create_recurring_bookings_with_dispatch", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_quote_id: body.quoteId,
      p_idempotency_key: body.idempotencyKey,
      p_weekdays: schedule.weekdays,
      p_start_date: schedule.startDate,
      p_end_date: schedule.endDate,
      p_pickup_time: schedule.pickupTime,
      p_payment_method: body.paymentMethod,
      p_requested_driver_id: body.requestedDriverId ?? null,
    },
  });
  if (
    !isPlainObject(result) ||
    !isPlainObject(result.series) ||
    !validUuid(result.series.id) ||
    !Array.isArray(result.bookings)
  ) {
    fail(502, "booking_invalid_response", "The recurring booking service returned an invalid response.");
  }
  const bookingIds = result.bookings.map((booking) => booking?.id).filter(validUuid);
  if (bookingIds.length !== result.bookings.length || bookingIds.length === 0) {
    fail(502, "booking_invalid_response", "The recurring booking service returned invalid ride requests.");
  }
  const withContacts = await attachContacts(env, user, result.bookings);
  return {
    series: result.series,
    bookings: await attachDispatchMetadata(env, user, withContacts),
  };
}

async function cancelRecurringBooking(user, env, seriesId) {
  await requireCustomer(user, env);
  if (!validUuid(seriesId)) fail(400, "invalid_series_id", "The recurring series ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/cancel_recurring_booking_series", {
    method: "POST",
    accessToken: user.token,
    body: { p_series_id: seriesId },
  });
  if (!isPlainObject(result) || !validUuid(result.id)) {
    fail(502, "booking_invalid_response", "The recurring booking service returned an invalid response.");
  }
  return { series: result };
}

async function attachContacts(env, user, rows) {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id).filter(validUuid);
  if (ids.length === 0) return rows;
  const filter = `in.(${ids.join(",")})`;
  const query = new URLSearchParams({
    select: "booking_id,passenger_name,passenger_phone",
    booking_id: filter,
  });
  const contacts = await supabaseRequest(env, `/rest/v1/booking_contacts?${query}`, { accessToken: user.token });
  const contactById = new Map(
    (Array.isArray(contacts) ? contacts : []).map((contact) => [contact.booking_id, contact]),
  );
  return rows.map((row) => ({ ...row, ...(contactById.get(row.id) || {}) }));
}

async function attachDispatchMetadata(env, user, rows) {
  const ids = rows.map((row) => row?.id).filter(validUuid);
  if (ids.length === 0) return rows;
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_booking_dispatch_metadata", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_ids: [...new Set(ids)] },
  });
  if (!isPlainObject(result) || !Array.isArray(result.metadata) || result.metadata.length > ids.length) {
    fail(502, "booking_invalid_response", "The ride dispatch service returned invalid details.");
  }
  const metadataById = new Map();
  for (const item of result.metadata) {
    if (
      !isPlainObject(item) || !validUuid(item.bookingId) ||
      typeof item.isOwnRequest !== "boolean" ||
      !(item.requestedDriverName === null || (typeof item.requestedDriverName === "string" && item.requestedDriverName.length <= 120)) ||
      !(item.driverName === null || (typeof item.driverName === "string" && item.driverName.length <= 120)) ||
      !Array.isArray(item.dispatchEvents) || item.dispatchEvents.length > 20
    ) {
      fail(502, "booking_invalid_response", "The ride dispatch service returned invalid details.");
    }
    const messages = item.dispatchEvents.map((event) => {
      if (
        !isPlainObject(event) || !validUuid(event.id) || event.type !== "dispatch_updated" ||
        typeof event.message !== "string" || event.message.length > 240 ||
        typeof event.createdAt !== "string" || !Number.isFinite(Date.parse(event.createdAt))
      ) {
        fail(502, "booking_invalid_response", "The ride dispatch service returned invalid activity.");
      }
      return event.message;
    });
    metadataById.set(item.bookingId, {
      isOwnRequest: item.isOwnRequest,
      requestedDriverName: item.requestedDriverName,
      driverName: item.driverName,
      dispatchMessage: messages[0] || null,
    });
  }
  return rows.map((row) => {
    const { passenger_id: passengerId, ...safeRow } = row;
    const metadata = metadataById.get(row.id);
    const dispatchStatus = row.dispatch_status ?? row.dispatchStatus;
    return {
      ...safeRow,
      isOwnRequest: metadata?.isOwnRequest === true || passengerId === user.id,
      dispatchStatus: ["waiting", "fallback", "cancelled_no_drivers"].includes(dispatchStatus) ? dispatchStatus : null,
      cancellationReason: typeof (row.cancellation_reason ?? row.cancellationReason) === "string"
        ? row.cancellation_reason ?? row.cancellationReason
        : null,
      requestedDriverName: metadata?.requestedDriverName ?? null,
      driverName: metadata?.driverName ?? null,
      dispatchMessage: metadata?.dispatchMessage ?? null,
    };
  });
}

async function createBooking(request, env, user) {
  await requireCustomer(user, env);
  const body = await readJson(request);
  const hasRequestedDriver = Object.hasOwn(body, "requestedDriverId");
  if (
    Object.keys(body).some((key) => !["quoteId", "idempotencyKey", "paymentMethod", "requestedDriverId"].includes(key)) ||
    !validUuid(body.quoteId) || !validUuid(body.idempotencyKey) ||
    !paymentMethodIsValid(body.paymentMethod) ||
    (hasRequestedDriver && body.requestedDriverId !== null && !validUuid(body.requestedDriverId)) ||
    (validUuid(body.requestedDriverId) && body.requestedDriverId === user.id)
  ) {
    fail(400, "invalid_booking", "Check the ride request details and try again.");
  }
  if (body.paymentMethod === "card") requireStripeTestKey(env);
  const result = await supabaseRequest(env, "/rest/v1/rpc/create_booking_with_dispatch", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_quote_id: body.quoteId,
      p_idempotency_key: body.idempotencyKey,
      p_payment_method: body.paymentMethod,
      p_requested_driver_id: body.requestedDriverId ?? null,
    },
  });
  if (!isPlainObject(result?.booking) || !validUuid(result.booking.id)) {
    fail(502, "booking_invalid_response", "The booking service returned an invalid response.");
  }
  if (result.booking.status === "cancelled" && result.booking.payment_method === "card") {
    await processPendingCardReleases(env, [result.booking.id]);
  }
  let [booking] = await attachContacts(env, user, [result.booking]);
  [booking] = await attachDispatchMetadata(env, user, [booking]);
  return { booking };
}

async function listBookings(request, env, user) {
  await getProfile(user, env);
  await processPendingCardReleases(env);
  const requestedLimit = Number(new URL(request.url).searchParams.get("limit") || "50");
  const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(100, requestedLimit)) : 50;
  const query = new URLSearchParams({
    select: BOOKING_COLUMNS,
    order: "created_at.desc",
    limit: String(limit),
  });
  const rows = await supabaseRequest(env, `/rest/v1/bookings?${query}`, { accessToken: user.token });
  if (!Array.isArray(rows)) fail(502, "booking_invalid_response", "The booking service returned an invalid response.");
  const bookings = await attachDispatchMetadata(env, user, await attachContacts(env, user, rows));
  return { bookings };
}

async function respondToBooking(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  if (!validUuid(body.bookingId) || !["accept", "decline"].includes(body.decision)) {
    fail(400, "invalid_driver_response", "Choose a ride request and accept or decline it.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/respond_to_booking", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: body.bookingId, p_decision: body.decision },
  });
  if (!isPlainObject(result) || !validUuid(result.id)) fail(502, "booking_invalid_response", "The booking service returned an invalid response.");
  let bookingResult = result;
  if (body.decision === "accept" && result.payment_method === "card") {
    const capture = await captureAcceptedBooking(env, result.id);
    bookingResult = { ...result, payment_status: capture.paymentStatus };
  }
  if (body.decision === "decline" && result.status === "cancelled") {
    await processPendingCardReleases(env, [result.id]);
  }
  const [bookingWithContact] = await attachContacts(env, user, [bookingResult]);
  const [bookingWithMetadata] = await attachDispatchMetadata(env, user, [bookingWithContact]);
  return { booking: bookingWithMetadata };
}

async function cancelBooking(request, env, user, bookingId) {
  await requireCustomer(user, env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  await readJson(request);
  const result = await supabaseRequest(env, "/rest/v1/rpc/cancel_booking", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || !validUuid(result.id)) fail(502, "booking_invalid_response", "The booking service returned an invalid response.");
  if (result.payment_method === "card") await releaseCancelledBookingPayment(env, bookingId);
  const [booking] = await attachContacts(env, user, [result]);
  return { booking };
}

async function markBookingPaymentReceived(request, env, user, bookingId) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  await readJson(request);
  const result = await supabaseRequest(env, "/rest/v1/rpc/mark_booking_payment_received", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || result.id !== bookingId) {
    fail(502, "payment_invalid_response", "The payment service returned an invalid receipt.");
  }
  const [booking] = await attachContacts(env, user, [result]);
  return { booking };
}

async function updateBookingLifecycle(request, env, user, bookingId) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (
    Object.keys(body).some((key) => key !== "status") ||
    typeof body.status !== "string" ||
    !RIDE_LIFECYCLE_STATUSES.has(body.status)
  ) {
    fail(400, "invalid_lifecycle_status", "Choose the next valid ride status.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/update_booking_lifecycle", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId, p_status: body.status },
  });
  if (!isPlainObject(result) || result.id !== bookingId || !BOOKING_STATUSES.has(result.status)) {
    fail(502, "booking_invalid_response", "The lifecycle service returned an invalid ride status.");
  }
  return { booking: result };
}

function validateRecordedAt(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    fail(400, "invalid_location", "Send a location timestamp with a timezone.");
  }
  const timestamp = Date.parse(value);
  const now = Date.now();
  if (!Number.isFinite(timestamp) || timestamp < now - 30_000 || timestamp > now + 5_000) {
    fail(400, "stale_location", "Send a fresh location timestamp no more than 30 seconds old.");
  }
  return new Date(timestamp).toISOString();
}

function normalizeLocation(value, errorCode = "location_invalid_response") {
  if (
    !isPlainObject(value) ||
    !validCoordinate(value.latitude, value.longitude) ||
    typeof value.recordedAt !== "string" ||
    !Number.isFinite(Date.parse(value.recordedAt))
  ) {
    fail(502, errorCode, "The tracking service returned an invalid location.");
  }
  return {
    latitude: value.latitude,
    longitude: value.longitude,
    recordedAt: value.recordedAt,
  };
}

async function updateDriverLocation(request, env, user, bookingId) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).some((key) => !["latitude", "longitude", "recordedAt"].includes(key))) {
    fail(400, "invalid_location", "Only latitude, longitude, and recordedAt can be sent.");
  }
  if (
    typeof body.latitude !== "number" ||
    typeof body.longitude !== "number" ||
    !validCoordinate(body.latitude, body.longitude)
  ) {
    fail(400, "invalid_location", "The driver location coordinates are invalid.");
  }
  const recordedAt = validateRecordedAt(body.recordedAt);
  const result = await supabaseRequest(env, "/rest/v1/rpc/update_booking_location", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_booking_id: bookingId,
      p_latitude: body.latitude,
      p_longitude: body.longitude,
      p_recorded_at: recordedAt,
    },
  });
  if (!isPlainObject(result)) fail(502, "location_invalid_response", "The tracking service returned an invalid location.");
  return { location: normalizeLocation(result.location) };
}

async function clearDriverLocation(user, env, bookingId) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/clear_booking_location", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || result.location !== null) {
    fail(502, "location_invalid_response", "The tracking service did not confirm location removal.");
  }
  return { location: null };
}

function normalizeTracking(result) {
  const tracking = result?.tracking;
  if (
    !isPlainObject(tracking) ||
    !validUuid(tracking.bookingId) ||
    !BOOKING_STATUSES.has(tracking.status) ||
    typeof tracking.pickupAt !== "string" || !Number.isFinite(Date.parse(tracking.pickupAt)) ||
    !(tracking.driverName === null || (typeof tracking.driverName === "string" && tracking.driverName.length <= 120)) ||
    !(tracking.location === null || isPlainObject(tracking.location)) ||
    !(tracking.distanceMeters === null || (Number.isFinite(tracking.distanceMeters) && tracking.distanceMeters > 0)) ||
    !(tracking.etaSeconds === null || (Number.isInteger(tracking.etaSeconds) && tracking.etaSeconds > 0)) ||
    !(tracking.etaUpdatedAt === null || (typeof tracking.etaUpdatedAt === "string" && Number.isFinite(Date.parse(tracking.etaUpdatedAt)))) ||
    !Array.isArray(tracking.activity) || tracking.activity.length > 50
  ) {
    fail(502, "tracking_invalid_response", "The tracking service returned an invalid ride update.");
  }
  const location = tracking.location === null ? null : normalizeLocation(tracking.location, "tracking_invalid_response");
  const activity = tracking.activity.map((entry) => {
    if (
      !isPlainObject(entry) ||
      !validUuid(entry.id) ||
      entry.type !== "status_changed" ||
      !BOOKING_STATUSES.has(entry.status) ||
      typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt))
    ) {
      fail(502, "tracking_invalid_response", "The tracking service returned invalid activity.");
    }
    return { id: entry.id, type: entry.type, status: entry.status, createdAt: entry.createdAt };
  });
  return {
    bookingId: tracking.bookingId,
    status: tracking.status,
    pickupAt: tracking.pickupAt,
    driverName: tracking.driverName,
    location,
    distanceMeters: tracking.distanceMeters,
    etaSeconds: tracking.etaSeconds,
    etaUpdatedAt: tracking.etaUpdatedAt,
    activity,
  };
}

async function getBookingTracking(env, user, bookingId) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_booking_tracking", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  let tracking = normalizeTracking(result);
  if (result.etaRefreshDue === true && tracking.location && Array.isArray(result.routePoints)) {
    const routePoints = result.routePoints;
    if (
      routePoints.length >= 2 && routePoints.length <= 5 &&
      routePoints.every((point) => isPlainObject(point) && validCoordinate(point.latitude, point.longitude)) &&
      typeof result.etaClaimedAt === "string" && Number.isFinite(Date.parse(result.etaClaimedAt))
    ) {
      try {
        const route = await fetchGeoapifyRouteJson(
          createGeoapifyRouteUrl(routePoints, routePoints.length - 2, requireGeoapifyKey(env)),
        );
        const routeFeature = Array.isArray(route?.features) ? route.features[0] : null;
        const distanceMeters = Number(routeFeature?.properties?.distance);
        const etaSeconds = Math.ceil(Number(routeFeature?.properties?.time));
        if (
          Number.isFinite(distanceMeters) && distanceMeters > 0 && distanceMeters <= MAX_DISTANCE_MILES * 1609.344 &&
          Number.isInteger(etaSeconds) && etaSeconds > 0 && etaSeconds <= MAX_DURATION_MINUTES * 60
        ) {
          const saved = await supabaseRequest(env, "/rest/v1/rpc/record_booking_eta", {
            method: "POST",
            secretKey: requireSupabaseSecretKey(env),
            body: {
              p_booking_id: bookingId,
              p_recorded_at: tracking.location.recordedAt,
              p_claimed_at: result.etaClaimedAt,
              p_distance_meters: distanceMeters,
              p_eta_seconds: etaSeconds,
            },
          });
          if (isPlainObject(saved) && saved.recorded === true) {
            tracking = {
              ...tracking,
              distanceMeters,
              etaSeconds,
              etaUpdatedAt: new Date().toISOString(),
            };
          }
        }
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        // A routing outage should not hide the latest participant-authorized location and activity.
      }
    }
  }
  return { tracking };
}

function normalizeSupportTicket(ticket) {
  if (
    !isPlainObject(ticket) ||
    !validUuid(ticket.id) ||
    !(ticket.bookingId === null || validUuid(ticket.bookingId)) ||
    !SUPPORT_CATEGORIES.has(ticket.category) ||
    typeof ticket.message !== "string" || ticket.message.length < 1 || ticket.message.length > 2000 ||
    !["new", "in_review", "resolved"].includes(ticket.status) ||
    typeof ticket.createdAt !== "string" || !Number.isFinite(Date.parse(ticket.createdAt))
  ) {
    fail(502, "support_invalid_response", "The support service returned an invalid ticket.");
  }
  return {
    id: ticket.id,
    bookingId: ticket.bookingId,
    category: ticket.category,
    message: ticket.message,
    status: ticket.status,
    createdAt: ticket.createdAt,
  };
}

async function createSupportTicket(request, env, user, bookingId = null) {
  if (bookingId !== null && !validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (
    Object.keys(body).some((key) => !["category", "message"].includes(key)) ||
    !SUPPORT_CATEGORIES.has(body.category) ||
    typeof body.message !== "string" ||
    body.message.trim().length < 1 || body.message.trim().length > 2000
  ) {
    fail(400, "invalid_support_request", "Check the support category and enter a message of up to 2,000 characters.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/create_booking_support_ticket", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_booking_id: bookingId,
      p_category: body.category,
      p_message: body.message.trim(),
    },
  });
  return { ticket: normalizeSupportTicket(result) };
}

async function listSupportTickets(env, user, bookingId = null) {
  if (bookingId !== null && !validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/list_booking_support_tickets", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || !Array.isArray(result.tickets) || result.tickets.length > 50) {
    fail(502, "support_invalid_response", "The support service returned invalid ticket history.");
  }
  return { tickets: result.tickets.map(normalizeSupportTicket) };
}

async function getDriverEarnings(env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_driver_earnings", {
    method: "POST",
    accessToken: user.token,
    body: {},
  });
  if (
    !isPlainObject(result) || !isPlainObject(result.summary) || result.summary.currency !== "USD" ||
    !Number.isSafeInteger(result.summary.completedRideCount) || result.summary.completedRideCount < 0 ||
    !Number.isSafeInteger(result.summary.grossCompletedFareCents) || result.summary.grossCompletedFareCents < 0 ||
    result.summary.provisional !== true ||
    result.summary.description !== "Gross completed provisional fares; not net earnings or a payout." ||
    !Array.isArray(result.activity) || result.activity.length > 100
  ) {
    fail(502, "earnings_invalid_response", "The earnings service returned an invalid summary.");
  }
  const activity = result.activity.map((entry) => {
    if (
      !isPlainObject(entry) || !validUuid(entry.bookingId) ||
      typeof entry.completedAt !== "string" || !Number.isFinite(Date.parse(entry.completedAt)) ||
      typeof entry.pickupLabel !== "string" || typeof entry.destinationLabel !== "string" ||
      !Number.isSafeInteger(entry.grossFareCents) || entry.grossFareCents < 0 || entry.currency !== "USD" ||
      typeof entry.paymentStatus !== "string" || entry.provisional !== true
    ) {
      fail(502, "earnings_invalid_response", "The earnings service returned an invalid completed ride.");
    }
    return {
      bookingId: entry.bookingId,
      completedAt: entry.completedAt,
      pickupLabel: entry.pickupLabel,
      destinationLabel: entry.destinationLabel,
      grossFareCents: entry.grossFareCents,
      currency: entry.currency,
      paymentStatus: entry.paymentStatus,
      provisional: true,
    };
  });
  return {
    summary: {
      currency: "USD",
      completedRideCount: result.summary.completedRideCount,
      grossCompletedFareCents: result.summary.grossCompletedFareCents,
      provisional: true,
      description: result.summary.description,
    },
    activity,
  };
}

function requireStripeTestKey(env) {
  if (!stripePaymentsAreEnabled(env)) {
    fail(503, "stripe_not_configured", "Test-mode payments are not configured yet.");
  }
}

function requireSupabaseSecretKey(env) {
  if (typeof env.SUPABASE_SECRET_KEY !== "string" || !env.SUPABASE_SECRET_KEY.startsWith("sb_secret_")) {
    fail(503, "payment_storage_not_configured", "The payment service is not configured for booking updates yet.");
  }
  return env.SUPABASE_SECRET_KEY;
}

async function prepareBookingCapture(env, bookingId) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/prepare_booking_capture", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || typeof result.should_capture !== "boolean") {
    fail(502, "payment_invalid_response", "The payment service returned an invalid capture request.");
  }
  if (!result.should_capture) {
    if (typeof result.payment_status !== "string") {
      fail(502, "payment_invalid_response", "The payment service returned an invalid capture status.");
    }
    return { shouldCapture: false, paymentStatus: result.payment_status };
  }
  if (
    !validUuid(result.payment_attempt_id) ||
    typeof result.payment_intent_id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(result.payment_intent_id) ||
    !Number.isSafeInteger(result.amount_cents) || result.amount_cents < 1 || result.amount_cents > 500_000 ||
    result.currency !== "usd"
  ) {
    fail(502, "payment_invalid_response", "The payment service returned invalid capture details.");
  }
  return {
    shouldCapture: true,
    paymentAttemptId: result.payment_attempt_id,
    paymentIntentId: result.payment_intent_id,
    amountCents: result.amount_cents,
  };
}

async function recordBookingCaptureFailure(env, paymentAttemptId, paymentStatus) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/record_booking_capture_failure", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: { p_payment_attempt_id: paymentAttemptId, p_payment_status: paymentStatus },
  });
  if (!isPlainObject(result) || result.recorded !== true) {
    fail(502, "payment_storage_unavailable", "The payment status could not be saved. Try again shortly.");
  }
}

async function prepareBookingReauthorization(env, bookingId, paymentAttemptId, paymentStatus) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/prepare_booking_reauthorization", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: {
      p_booking_id: bookingId,
      p_payment_attempt_id: paymentAttemptId,
      p_payment_status: paymentStatus,
    },
  });
  if (!isPlainObject(result) || result.prepared !== true || result.payment_status !== paymentStatus) {
    fail(502, "payment_storage_unavailable", "The card retry could not be prepared. Refresh the ride and try again.");
  }
}

async function captureAcceptedBooking(env, bookingId) {
  requireStripeTestKey(env);
  const prepared = await prepareBookingCapture(env, bookingId);
  if (!prepared.shouldCapture) return { paymentStatus: prepared.paymentStatus };
  try {
    const paymentIntent = await captureStripePaymentIntent(env, prepared);
    return { paymentStatus: paymentIntent.status === "succeeded" ? "capture_pending" : "capture_failed" };
  } catch (error) {
    await recordBookingCaptureFailure(env, prepared.paymentAttemptId, "capture_failed");
    throw error;
  }
}

async function cancelStripeAuthorizationIfOpen(env, paymentIntentId) {
  const paymentIntent = await retrieveStripePaymentIntent(env, paymentIntentId);
  if (["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"].includes(paymentIntent.status)) {
    await cancelStripePaymentIntent(env, paymentIntentId);
  } else if (!["canceled", "succeeded"].includes(paymentIntent.status)) {
    throw new Error("The card authorization is no longer open for release.");
  }
}

async function closeQueuedPayment(env, payment) {
  let paymentIntentId = payment.paymentIntentId;
  let sessionPaymentStatus = null;
  if (payment.checkoutSessionId) {
    let session = await retrieveStripeCheckoutSession(env, payment.checkoutSessionId);
    if (session.status === "open") session = await expireStripeCheckoutSession(env, session.id);
    if (!["complete", "expired"].includes(session.status)) {
      throw new Error("The cancelled ride’s Checkout session could not be safely closed.");
    }
    paymentIntentId ||= stripeEventId(session.payment_intent);
    sessionPaymentStatus = session.payment_status;
  }
  if (!paymentIntentId) {
    if (sessionPaymentStatus === "paid") return { needsReview: true };
    return { needsReview: false };
  }
  const intent = await retrieveStripePaymentIntent(env, paymentIntentId);
  if (intent.status === "succeeded") return { needsReview: true };
  if (["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status)) {
    const cancelled = await cancelStripePaymentIntent(env, paymentIntentId);
    if (!isPlainObject(cancelled) || cancelled.status !== "canceled") {
      throw new Error("Stripe did not confirm release of the card hold.");
    }
    return { needsReview: false };
  }
  if (intent.status === "canceled") return { needsReview: false };
  throw new Error("The card authorization is still processing.");
}

async function processPendingCardReleases(env, bookingIds = null) {
  if (!currentConfig(env) || typeof env.SUPABASE_SECRET_KEY !== "string" ||
    !env.SUPABASE_SECRET_KEY.startsWith("sb_secret_") || typeof env.STRIPE_SECRET_KEY !== "string" ||
    !env.STRIPE_SECRET_KEY.startsWith("sk_test_")) return;
  let claimed;
  try {
    claimed = await supabaseRequest(env, "/rest/v1/rpc/claim_pending_booking_payment_releases", {
      method: "POST",
      secretKey: requireSupabaseSecretKey(env),
      body: { p_booking_ids: bookingIds, p_limit: 1 },
    });
  } catch {
    return;
  }
  if (!isPlainObject(claimed) || !Array.isArray(claimed.releases) || claimed.releases.length > 25) return;
  for (const release of claimed.releases) {
    if (
      !isPlainObject(release) || !validUuid(release.id) || !validUuid(release.bookingId) ||
      !validUuid(release.claimToken) || !Array.isArray(release.payments) || release.payments.length > 20 ||
      release.payments.some((payment) => !isPlainObject(payment) || !validUuid(payment.paymentAttemptId) ||
        (payment.checkoutSessionId !== null && (typeof payment.checkoutSessionId !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(payment.checkoutSessionId))) ||
        (payment.paymentIntentId !== null && (typeof payment.paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(payment.paymentIntentId))) ||
        (!payment.checkoutSessionId && !payment.paymentIntentId))
    ) {
      continue;
    }
    let needsReview = false;
    let failed = false;
    for (const payment of release.payments) {
      try {
        const result = await closeQueuedPayment(env, payment);
        needsReview ||= result.needsReview;
      } catch {
        failed = true;
        break;
      }
    }
    const rpc = failed
      ? "retry_booking_payment_release"
      : needsReview ? "review_booking_payment_release" : "complete_booking_payment_release";
    try {
      await supabaseRequest(env, `/rest/v1/rpc/${rpc}`, {
        method: "POST",
        secretKey: requireSupabaseSecretKey(env),
        body: { p_release_id: release.id, p_claim_token: release.claimToken },
      });
    } catch {
      // The database lease expires and the same release is claimed again later.
    }
  }
}

async function releaseCancelledBookingPayment(env, bookingId) {
  await processPendingCardReleases(env, [bookingId]);
}

async function prepareBookingCheckout(env, user, bookingId) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/prepare_booking_checkout", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (
    !isPlainObject(result) ||
    !validUuid(result.payment_attempt_id) ||
    !["pending", "authorized", "capture_pending", "capture_failed", "authorization_failed", "authorization_expired", "paid", "failed", "expired", "partially_refunded", "refunded"].includes(result.payment_status) ||
    !Number.isSafeInteger(result.amount_cents) ||
    result.amount_cents < 1 ||
    result.amount_cents > 500_000 ||
    result.currency !== "usd" ||
    !["pending", "assigned"].includes(result.booking_status) ||
    typeof result.pickup_at !== "string" ||
    !Number.isFinite(Date.parse(result.pickup_at)) ||
    (result.checkout_session_id !== null && (typeof result.checkout_session_id !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(result.checkout_session_id))) ||
    (result.checkout_url !== null && (typeof result.checkout_url !== "string" || !/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_[A-Za-z0-9]+(?:[?#].*)?$/.test(result.checkout_url))) ||
    ((result.checkout_session_id === null) !== (result.checkout_url === null)) ||
    (result.payment_intent_id !== null && (typeof result.payment_intent_id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(result.payment_intent_id))) ||
    !Array.isArray(result.stale_payments) || result.stale_payments.some((payment) =>
      !isPlainObject(payment) ||
      !validUuid(payment.payment_attempt_id) ||
      !Number.isSafeInteger(payment.amount_cents) || payment.amount_cents < 1 || payment.amount_cents > 500_000 ||
      (payment.checkout_session_id !== null && (typeof payment.checkout_session_id !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(payment.checkout_session_id))) ||
      (payment.payment_intent_id !== null && (typeof payment.payment_intent_id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(payment.payment_intent_id))) ||
      (payment.checkout_session_id === null && payment.payment_intent_id === null)
    )
  ) {
    fail(502, "payment_invalid_response", "The payment service returned an invalid response.");
  }
  return result;
}

async function closeStaleBookingPayments(env, bookingId, stalePayments) {
  for (const payment of stalePayments) {
    let paymentIntentId = payment.payment_intent_id;
    if (payment.checkout_session_id) {
      let session;
      try {
        session = await retrieveStripeCheckoutSession(env, payment.checkout_session_id);
        if (session.status === "open") {
          session = await expireStripeCheckoutSession(env, session.id);
        } else if (!["complete", "expired"].includes(session.status)) {
          fail(502, "stripe_invalid_response", "The earlier payment page returned an invalid session state.");
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        fail(502, "stripe_unavailable", "An earlier payment page could not be closed yet. Try again shortly.");
      }
      if (!paymentIntentId) paymentIntentId = stripeEventId(session.payment_intent);
    }
    if (paymentIntentId) {
      try {
        const paymentIntent = await retrieveStripePaymentIntent(env, paymentIntentId);
        if (paymentIntent.status === "succeeded") {
          if (paymentIntent.amount !== payment.amount_cents || paymentIntent.amount_received !== payment.amount_cents) {
            fail(502, "stripe_invalid_response", "An earlier card payment does not match the saved ride fare.");
          }
          const result = await supabaseRequest(env, "/rest/v1/rpc/record_stale_booking_payment_success", {
            method: "POST",
            secretKey: requireSupabaseSecretKey(env),
            body: {
              p_booking_id: bookingId,
              p_payment_attempt_id: payment.payment_attempt_id,
              p_payment_intent_id: paymentIntentId,
              p_amount_received_cents: paymentIntent.amount_received,
            },
          });
          if (!isPlainObject(result) || result.recorded !== true) {
            fail(502, "payment_storage_unavailable", "The completed earlier payment could not be recorded for review.");
          }
          fail(409, "payment_reconciliation_required", "An earlier card payment completed and needs review. Do not retry payment until it is reviewed.");
        }
        if (["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"].includes(paymentIntent.status)) {
          await cancelStripePaymentIntent(env, paymentIntentId);
        } else if (paymentIntent.status !== "canceled") {
          fail(502, "stripe_invalid_response", "An earlier card payment is still processing and cannot be safely retried yet.");
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        fail(502, "stripe_unavailable", "An earlier card hold could not be released yet. Try again shortly.");
      }
    }
  }
}

async function expireBookingCheckout(env, paymentAttemptId, sessionId) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/expire_booking_checkout_session", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: {
      p_payment_attempt_id: paymentAttemptId,
      p_checkout_session_id: sessionId,
    },
  });
  if (!isPlainObject(result) || result.expired !== true) {
    fail(502, "payment_invalid_response", "The payment service returned an invalid response.");
  }
}

async function storeBookingCheckoutSession(env, paymentAttemptId, session) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/record_booking_checkout_session", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: {
      p_payment_attempt_id: paymentAttemptId,
      p_checkout_session_id: session.id,
      p_checkout_url: session.url,
      p_checkout_expires_at: new Date(session.expires_at * 1000).toISOString(),
    },
  });
  if (!isPlainObject(result) || result.recorded !== true) {
    fail(502, "payment_storage_unavailable", "The payment session could not be saved. Try again shortly.");
  }
}

async function storeUnavailableBookingCheckoutSession(env, paymentAttemptId, bookingId, session) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/record_unavailable_booking_checkout_session", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: {
      p_payment_attempt_id: paymentAttemptId,
      p_booking_id: bookingId,
      p_checkout_session_id: session.id,
      p_checkout_url: `https://checkout.stripe.com/c/pay/${session.id}`,
      p_checkout_expires_at: new Date(session.expires_at * 1000).toISOString(),
      p_payment_intent_id: stripeEventId(session.payment_intent),
      p_checkout_status: session.status,
    },
  });
  if (!isPlainObject(result) || result.recorded !== true || result.checkout_status !== session.status) {
    fail(502, "payment_storage_unavailable", "The completed or expired payment session could not be saved. Try again shortly.");
  }
}

async function readStripeWebhookBody(request) {
  if (!request.body) fail(400, "invalid_webhook", "The payment notification is invalid.");
  const reader = request.body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > MAX_STRIPE_WEBHOOK_BYTES) {
        await reader.cancel();
        fail(413, "webhook_too_large", "The payment notification is too large.");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(400, "invalid_webhook", "The payment notification is invalid.");
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fail(400, "invalid_webhook", "The payment notification is invalid.");
  }
}

async function createBookingCheckoutSession(request, env, user, bookingId) {
  await requireCustomer(user, env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 0) {
    fail(400, "invalid_checkout_request", "Checkout uses the saved ride fare and does not accept payment details here.");
  }
  requireStripeTestKey(env);
  let prepared = await prepareBookingCheckout(env, user, bookingId);
  await closeStaleBookingPayments(env, bookingId, prepared.stale_payments);
  if (["paid", "partially_refunded", "refunded"].includes(prepared.payment_status)) {
    fail(409, "payment_already_processed", "A payment is already recorded for this ride.");
  }
  if (["authorized", "capture_pending"].includes(prepared.payment_status) && prepared.booking_status === "assigned") {
    const capture = await captureAcceptedBooking(env, bookingId);
    return { status: 202, payload: { paymentStatus: capture.paymentStatus } };
  }
  if (["authorized", "capture_pending"].includes(prepared.payment_status)) {
    return { status: 202, payload: { paymentStatus: "authorization_pending" } };
  }
  if (prepared.payment_status === "capture_failed" && prepared.booking_status !== "assigned") {
    fail(409, "payment_not_due", "The ride is not ready to charge. Wait for a driver to accept it.");
  }
  if (prepared.payment_status === "capture_failed") {
    if (!prepared.payment_intent_id) {
      fail(502, "payment_invalid_response", "The earlier card authorization could not be verified.");
    }
    const paymentIntent = await retrieveStripePaymentIntent(env, prepared.payment_intent_id);
    if (paymentIntent.amount !== prepared.amount_cents) {
      fail(502, "stripe_invalid_response", "The earlier card authorization does not match the saved ride fare.");
    }
    if (["requires_capture", "succeeded"].includes(paymentIntent.status)) {
      const capture = await captureAcceptedBooking(env, bookingId);
      return { status: 202, payload: { paymentStatus: capture.paymentStatus } };
    }
    if (!["requires_payment_method", "requires_confirmation", "requires_action", "canceled"].includes(paymentIntent.status)) {
      fail(409, "payment_capture_processing", "The card payment is still processing. Refresh the ride before trying again.");
    }
    await prepareBookingReauthorization(
      env,
      bookingId,
      prepared.payment_attempt_id,
      paymentIntent.status === "canceled" ? "authorization_expired" : "authorization_failed",
    );
    prepared = await prepareBookingCheckout(env, user, bookingId);
    await closeStaleBookingPayments(env, bookingId, prepared.stale_payments);
  }
  if (prepared.payment_status !== "pending") {
    fail(409, "payment_not_due", "This ride is not ready for payment. Refresh the ride list and try again.");
  }

  if (prepared.checkout_session_id) {
    let existingSession;
    try {
      existingSession = await retrieveStripeCheckoutSession(env, prepared.checkout_session_id);
    } catch {
      fail(502, "stripe_unavailable", "The payment page could not be checked. Try again shortly.");
    }
    if (existingSession.status === "open") {
      if (typeof existingSession.url !== "string") {
        fail(502, "stripe_invalid_response", "The payment service returned an invalid Checkout address.");
      }
      return { status: 200, payload: { url: existingSession.url, paymentStatus: "authorization_pending" } };
    }
    if (existingSession.status === "complete") {
      return { status: 202, payload: { paymentStatus: "authorization_pending" } };
    }
    if (existingSession.status !== "expired") {
      fail(502, "stripe_invalid_response", "The payment service returned an invalid session state.");
    }
    await expireBookingCheckout(env, prepared.payment_attempt_id, prepared.checkout_session_id);
    prepared = await prepareBookingCheckout(env, user, bookingId);
    await closeStaleBookingPayments(env, bookingId, prepared.stale_payments);
    if (prepared.payment_status !== "pending" || prepared.checkout_session_id) {
      fail(409, "payment_state_changed", "The payment state changed. Refresh the ride list and try again.");
    }
  }

  const returnUrl = new URL("/", request.url);
  returnUrl.searchParams.set("checkout", "return");
  returnUrl.searchParams.set("booking_id", bookingId);
  for (let attemptNumber = 0; attemptNumber < 3; attemptNumber += 1) {
    let session;
    try {
      session = await createStripeCheckoutSession(env, {
        paymentAttemptId: prepared.payment_attempt_id,
        bookingId,
        amountCents: prepared.amount_cents,
        currency: prepared.currency,
        pickupAt: prepared.pickup_at,
        successUrl: returnUrl.href,
        cancelUrl: returnUrl.href,
      });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Stripe Tax")) {
        fail(503, "tax_configuration_incomplete", "Automatic tax is not configured for this ride service yet.");
      }
      fail(502, "stripe_unavailable", "The payment page could not be created. Try again shortly.");
    }

    if (session.status === "open") {
      await storeBookingCheckoutSession(env, prepared.payment_attempt_id, session);
      return { status: 200, payload: { url: session.url, paymentStatus: "authorization_pending" } };
    }

    await storeUnavailableBookingCheckoutSession(env, prepared.payment_attempt_id, bookingId, session);
    if (session.status === "complete") {
      return { status: 202, payload: { paymentStatus: "authorization_pending" } };
    }

    prepared = await prepareBookingCheckout(env, user, bookingId);
    await closeStaleBookingPayments(env, bookingId, prepared.stale_payments);
    if (prepared.payment_status !== "pending" || prepared.checkout_session_id) {
      fail(409, "payment_state_changed", "The payment state changed. Refresh the ride list and try again.");
    }
  }

  fail(409, "checkout_session_expired", "The payment page expired before it could be opened. Try again.");
}

function stripeEventId(value) {
  if (typeof value === "string" && /^pi_[A-Za-z0-9]+$/.test(value)) return value;
  if (isPlainObject(value) && typeof value.id === "string" && /^pi_[A-Za-z0-9]+$/.test(value.id)) return value.id;
  return null;
}

async function handleStripeWebhook(request, env) {
  if (typeof env.STRIPE_WEBHOOK_SECRET !== "string" || !/^whsec_[A-Za-z0-9_]{20,}$/.test(env.STRIPE_WEBHOOK_SECRET.trim())) {
    fail(503, "stripe_webhook_not_configured", "The payment notification endpoint is not configured yet.");
  }
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    fail(415, "json_required", "The payment notification must be JSON.");
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_STRIPE_WEBHOOK_BYTES) {
    fail(413, "webhook_too_large", "The payment notification is too large.");
  }
  const rawBody = await readStripeWebhookBody(request);
  let event;
  try {
    event = await verifyStripeWebhook(
      rawBody,
      request.headers.get("stripe-signature"),
      env.STRIPE_WEBHOOK_SECRET.trim(),
    );
  } catch {
    event = null;
  }
  if (!event) fail(400, "invalid_stripe_signature", "The payment notification could not be verified.");

  const supportedEvents = new Set([
    "checkout.session.completed",
    "checkout.session.expired",
    "payment_intent.amount_capturable_updated",
    "payment_intent.succeeded",
    "payment_intent.payment_failed",
    "payment_intent.canceled",
    "charge.refunded",
  ]);
  if (!supportedEvents.has(event.type)) return { received: true, ignored: true };

  const object = event.data.object;
  if (
    typeof event.id !== "string" || !/^evt_[A-Za-z0-9]+$/.test(event.id) ||
    event.livemode !== false ||
    !Number.isSafeInteger(event.created) || event.created < 0 || event.created > Math.floor(Date.now() / 1000) + 300 ||
    !isPlainObject(object)
  ) {
    fail(400, "invalid_stripe_event", "The payment notification is invalid.");
  }
  const fields = {
    p_event_id: event.id,
    p_event_type: event.type,
    p_livemode: event.livemode,
    p_payment_attempt_id: null,
    p_booking_id: null,
    p_checkout_session_id: null,
    p_payment_intent_id: null,
    p_amount_cents: null,
    p_amount_received_cents: null,
    p_amount_capturable_cents: null,
    p_amount_refunded_cents: null,
    p_currency: typeof object.currency === "string" ? object.currency : null,
    p_session_payment_status: typeof object.payment_status === "string" ? object.payment_status : null,
    p_intent_status: typeof object.status === "string" ? object.status : null,
    p_capture_method: typeof object.capture_method === "string" ? object.capture_method : null,
    p_event_created_at: new Date(event.created * 1000).toISOString(),
  };

  if (event.type === "charge.refunded") {
    fields.p_payment_intent_id = stripeEventId(object.payment_intent);
    fields.p_amount_refunded_cents = Number.isSafeInteger(object.amount_refunded) ? object.amount_refunded : null;
    if (!fields.p_payment_intent_id || fields.p_amount_refunded_cents === null) {
      return { received: true, ignored: true };
    }
  } else if (event.type.startsWith("checkout.session.")) {
    const attemptId = object.metadata?.steadlane_payment_attempt_id || object.metadata?.payment_attempt_id;
    const bookingId = object.metadata?.steadlane_booking_id || object.metadata?.booking_id;
    if (!validUuid(attemptId) || !validUuid(bookingId) || typeof object.id !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(object.id)) {
      return { received: true, ignored: true };
    }
    fields.p_payment_attempt_id = attemptId;
    fields.p_checkout_session_id = object.id;
    fields.p_payment_intent_id = stripeEventId(object.payment_intent);
    fields.p_booking_id = bookingId;
    fields.p_amount_cents = Number.isSafeInteger(object.amount_total) ? object.amount_total : null;
  } else {
    const attemptId = object.metadata?.steadlane_payment_attempt_id || object.metadata?.payment_attempt_id;
    const bookingId = object.metadata?.steadlane_booking_id || object.metadata?.booking_id;
    if (!validUuid(attemptId) || !validUuid(bookingId) || typeof object.id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(object.id)) {
      return { received: true, ignored: true };
    }
    fields.p_payment_attempt_id = attemptId;
    fields.p_booking_id = bookingId;
    fields.p_payment_intent_id = object.id;
    fields.p_amount_cents = Number.isSafeInteger(object.amount) ? object.amount : null;
    fields.p_amount_received_cents = Number.isSafeInteger(object.amount_received) ? object.amount_received : null;
    fields.p_amount_capturable_cents = Number.isSafeInteger(object.amount_capturable) ? object.amount_capturable : null;
    fields.p_capture_method = typeof object.capture_method === "string" ? object.capture_method : null;
  }

  const result = await supabaseRequest(env, "/rest/v1/rpc/process_stripe_webhook_event", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: fields,
  });
  if (!isPlainObject(result) || typeof result.duplicate !== "boolean" || typeof result.applied !== "boolean") {
    fail(502, "payment_invalid_response", "The payment service returned an invalid response.");
  }
  if (result.cancel_payment_intent === true && fields.p_payment_intent_id) {
    try {
      await cancelStripeAuthorizationIfOpen(env, fields.p_payment_intent_id);
    } catch {
      fail(502, "stripe_unavailable", "The cancelled ride’s card hold could not be released yet.");
    }
  }
  if (result.should_capture === true && validUuid(result.booking_id)) {
    await captureAcceptedBooking(env, result.booking_id);
  }
  return { received: true, duplicate: result.duplicate };
}

async function proxyMapTile(request, env, match) {
  const zoom = Number(match[1]);
  const x = Number(match[2]);
  const y = Number(match[3]);
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 20) fail(400, "invalid_tile", "The map tile is invalid.");
  const tileCount = 2 ** zoom;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= tileCount || y >= tileCount) {
    fail(400, "invalid_tile", "The map tile is invalid.");
  }
  const apiKey = requireGeoapifyKey(env);
  const url = new URL(`https://maps.geoapify.com/v1/tile/osm-bright/${zoom}/${x}/${y}.png`);
  url.searchParams.set("apiKey", apiKey);
  let upstream;
  try {
    upstream = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  } catch {
    fail(502, "map_tile_unavailable", "The map tile could not be loaded.");
  }
  if (!upstream.ok || !upstream.headers.get("content-type")?.toLowerCase().startsWith("image/png")) {
    fail(502, "map_tile_unavailable", "The map tile could not be loaded.");
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/api/stripe/webhook") {
    if (request.method !== "POST") {
      return jsonResponse({ error: { code: "method_not_allowed", message: "Method not allowed." } }, 405, { allow: "POST" });
    }
    return jsonResponse(await handleStripeWebhook(request, env));
  }

  if (path === "/api/config" && request.method === "GET") {
    ensureSameOrigin(request);
    const config = currentConfig(env);
    if (!config) return jsonResponse({ error: { code: "configuration_incomplete", message: "Steadlane sign-in is not configured yet." } }, 503);
    return jsonResponse({
      supabaseUrl: config.supabaseUrl,
      supabasePublishableKey: config.supabasePublishableKey,
      bookingRequestsEnabled: bookingRequestsEnabled(env),
      rideLifecycleEnabled: featureEnabled(env, "RIDE_LIFECYCLE_ENABLED"),
      driverTrackingEnabled: featureEnabled(env, "DRIVER_TRACKING_ENABLED"),
      driverEarningsEnabled: featureEnabled(env, "DRIVER_EARNINGS_ENABLED"),
      supportTicketsEnabled: featureEnabled(env, "SUPPORT_TICKETS_ENABLED"),
      stripePaymentsEnabled: stripePaymentsAreEnabled(env),
    });
  }

  if (path === "/api/rates" && request.method === "GET") {
    ensureSameOrigin(request);
    return jsonResponse(ratePayload(await getPricingSchedule(env)));
  }

  const tileMatch = /^\/api\/map\/(\d{1,2})\/(\d{1,10})\/(\d{1,10})\.png$/.exec(path);
  if (tileMatch && request.method === "GET") {
    ensureSameOrigin(request);
    await enforceRateLimit(request, env, "MAP_TILE_RATE_LIMITER");
    return proxyMapTile(request, env, tileMatch);
  }

  if (!path.startsWith("/api/")) return jsonResponse({ error: { code: "not_found", message: "Not found." } }, 404);
  ensureSameOrigin(request);

  if (path === "/api/me" && request.method === "GET") {
    const user = await requireUser(request, env);
    const profile = await getProfile(user, env);
    return jsonResponse({ profile: formatProfile(user, profile, await getPricingAdmin(user, env)) });
  }

  if (path === "/api/me" && request.method === "PATCH") {
    const user = await requireUser(request, env);
    return jsonResponse({ profile: await patchProfile(request, env, user) });
  }

  if (path === "/api/admin/accounts" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listAdminAccounts(request, env, user));
  }

  const accountRoleMatch = /^\/api\/admin\/accounts\/([^/]+)\/role$/.exec(path);
  if (accountRoleMatch && request.method === "PATCH") {
    const user = await requireUser(request, env);
    let accountId;
    try {
      accountId = decodeURIComponent(accountRoleMatch[1]);
    } catch {
      fail(400, "invalid_account_id", "The account ID is invalid.");
    }
    return jsonResponse(await updateAdminAccountRole(request, env, user, accountId));
  }

  if (path === "/api/customer/drivers" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listCustomerDrivers(request, env, user));
  }

  if (path === "/api/customer/favorites" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getCustomerFavorites(env, user));
  }

  if (path === "/api/customer/favorites" && request.method === "PUT") {
    const user = await requireUser(request, env);
    return jsonResponse(await setCustomerFavorites(request, env, user));
  }

  if (path === "/api/driver/directory-profile" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getDirectoryProfile(env, user));
  }

  if (path === "/api/driver/directory-profile" && request.method === "PATCH") {
    const user = await requireUser(request, env);
    return jsonResponse(await updateDirectoryProfile(request, env, user));
  }

  if (path === "/api/admin/rates" && request.method === "PATCH") {
    const user = await requireUser(request, env);
    return jsonResponse(await updatePricingRates(request, env, user));
  }

  if (path === "/api/address" && request.method === "GET") {
    await enforceRateLimit(request, env, "ADDRESS_RATE_LIMITER");
    return jsonResponse(await searchAddresses(request, env));
  }

  if (path === "/api/route-quote" && request.method === "POST") {
    await enforceRateLimit(request, env, "ROUTE_RATE_LIMITER");
    const result = await createRouteQuote(request, env);
    return jsonResponse(result, result.quote.id ? 201 : 200);
  }

  if (path === "/api/driver/availability" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getDriverAvailability(user, env));
  }

  if (path === "/api/driver/availability" && request.method === "PUT") {
    const user = await requireUser(request, env);
    return jsonResponse(await saveDriverAvailability(request, user, env));
  }

  if (path === "/api/recurring-bookings" && request.method === "POST") {
    requireBookingRequestsEnabled(env);
    const user = await requireUser(request, env);
    return jsonResponse(await createRecurringBooking(request, user, env), 201);
  }

  if (path === "/api/bookings" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listBookings(request, env, user));
  }

  if (path === "/api/bookings" && request.method === "POST") {
    requireBookingRequestsEnabled(env);
    const user = await requireUser(request, env);
    return jsonResponse(await createBooking(request, env, user), 201);
  }

  if (path === "/api/support" && request.method === "GET") {
    requireFeatureEnabled(env, "SUPPORT_TICKETS_ENABLED", "support_not_enabled", "Support requests are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await listSupportTickets(env, user));
  }

  if (path === "/api/support" && request.method === "POST") {
    requireFeatureEnabled(env, "SUPPORT_TICKETS_ENABLED", "support_not_enabled", "Support requests are not available yet.");
    await enforceRateLimit(request, env, "SUPPORT_RATE_LIMITER", "Support requests are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await createSupportTicket(request, env, user), 201);
  }

  if (path === "/api/driver/earnings" && request.method === "GET") {
    requireFeatureEnabled(env, "DRIVER_EARNINGS_ENABLED", "earnings_not_enabled", "Driver earnings summaries are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await getDriverEarnings(env, user));
  }

  const lifecycleMatch = /^\/api\/bookings\/([^/]+)\/lifecycle$/.exec(path);
  if (lifecycleMatch && request.method === "POST") {
    requireFeatureEnabled(env, "RIDE_LIFECYCLE_ENABLED", "ride_lifecycle_not_enabled", "Ride status updates are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(lifecycleMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await updateBookingLifecycle(request, env, user, bookingId));
  }

  const locationMatch = /^\/api\/bookings\/([^/]+)\/location$/.exec(path);
  if (locationMatch && request.method === "PUT") {
    requireFeatureEnabled(env, "DRIVER_TRACKING_ENABLED", "driver_tracking_not_enabled", "Driver location sharing is not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(locationMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await updateDriverLocation(request, env, user, bookingId));
  }

  if (locationMatch && request.method === "DELETE") {
    requireFeatureEnabled(env, "DRIVER_TRACKING_ENABLED", "driver_tracking_not_enabled", "Driver location sharing is not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(locationMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await clearDriverLocation(user, env, bookingId));
  }

  const trackingMatch = /^\/api\/bookings\/([^/]+)\/tracking$/.exec(path);
  if (trackingMatch && request.method === "GET") {
    requireFeatureEnabled(env, "DRIVER_TRACKING_ENABLED", "driver_tracking_not_enabled", "Ride tracking is not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(trackingMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await getBookingTracking(env, user, bookingId));
  }

  const rideSupportMatch = /^\/api\/bookings\/([^/]+)\/support$/.exec(path);
  if (rideSupportMatch && ["GET", "POST"].includes(request.method)) {
    requireFeatureEnabled(env, "SUPPORT_TICKETS_ENABLED", "support_not_enabled", "Support requests are not available yet.");
    if (request.method === "POST") {
      await enforceRateLimit(request, env, "SUPPORT_RATE_LIMITER", "Support requests are not available yet.");
    }
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(rideSupportMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return request.method === "GET"
      ? jsonResponse(await listSupportTickets(env, user, bookingId))
      : jsonResponse(await createSupportTicket(request, env, user, bookingId), 201);
  }

  const checkoutMatch = /^\/api\/bookings\/([^/]+)\/checkout-session$/.exec(path);
  if (checkoutMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(checkoutMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    const result = await createBookingCheckoutSession(request, env, user, bookingId);
    return jsonResponse(result.payload, result.status);
  }

  const cancelMatch = /^\/api\/bookings\/([^/]+)\/cancel$/.exec(path);
  if (cancelMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(cancelMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await cancelBooking(request, env, user, bookingId));
  }

  const paymentReceivedMatch = /^\/api\/bookings\/([^/]+)\/payment-received$/.exec(path);
  if (paymentReceivedMatch && request.method === "POST") {
    requireBookingRequestsEnabled(env);
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(paymentReceivedMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await markBookingPaymentReceived(request, env, user, bookingId));
  }

  const cancelSeriesMatch = /^\/api\/recurring-bookings\/([^/]+)\/cancel$/.exec(path);
  if (cancelSeriesMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let seriesId;
    try {
      seriesId = decodeURIComponent(cancelSeriesMatch[1]);
    } catch {
      fail(400, "invalid_series_id", "The recurring series ID is invalid.");
    }
    return jsonResponse(await cancelRecurringBooking(user, env, seriesId));
  }

  if (path === "/api/driver-response" && request.method === "POST") {
    requireBookingRequestsEnabled(env);
    const user = await requireUser(request, env);
    return jsonResponse(await respondToBooking(request, env, user));
  }

  if (path.startsWith("/api/")) return jsonResponse({ error: { code: "not_found", message: "Not found." } }, 404);
  return jsonResponse({ error: { code: "method_not_allowed", message: "Method not allowed." } }, 405, { allow: "GET, POST, PATCH" });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const localHostname = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "http:" && !localHostname) {
      url.protocol = "https:";
      if (url.port === "80") url.port = "";
      const response = new Response(null, {
        status: 308,
        headers: {
          "cache-control": "no-store",
          location: url.toString(),
        },
      });
      return addSecurityHeaders(response, env, false);
    }

    let response;
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/")) {
      response = publicStaticResponse(request) || await fetchAssetWithBrandedNotFound(request, env);
    } else {
      try {
        response = await handleApiRequest(request, env);
      } catch (error) {
        if (error instanceof HttpError) {
          response = jsonResponse({ error: { code: error.code, message: error.message } }, error.status);
        } else {
          response = jsonResponse({ error: { code: "internal_error", message: "The request could not be completed." } }, 500);
        }
      }
    }
    return addSecurityHeaders(response, env, url.protocol === "https:");
  },
};
