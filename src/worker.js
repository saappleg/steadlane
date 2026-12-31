import { calculateFareBreakdown, calculateDriverOfferPay, DEFAULT_RATES } from "./pricing.js";
import { validateWeeklySchedule } from "./scheduling.js";
import {
  extraTimeIntent,
  cancelStripePaymentIntent,
  refundCancelledRide,
  captureStripePaymentIntent,
  createStripeCheckoutSession,
  createStripeConnectAccount,
  createStripeConnectOnboardingLink,
  createStripeRidePaymentIntent,
  confirmSavedStripeRidePayment,
  createStripeTipPaymentIntent,
  createStripeTipTransfer,
  createStripeCustomer,
  createStripeBackupSetupIntent,
  createStripeWalletTopupIntent,
  chargeStripeBackupPaymentMethod,
  retrieveStripeSetupIntent,
  retrieveStripePaymentMethod,
  retrieveStripeWalletTopupIntent,
  expireStripeCheckoutSession,
  retrieveStripePaymentIntent,
  retrieveStripePaymentIntentFee,
  retrieveStripeRidePaymentIntent,
  retrieveStripeTipPaymentIntent,
  retrieveStripeConnectAccount,
  retrieveStripeCheckoutSession,
  verifyStripeWebhook, liveRides, validStripeKey,
} from "./stripe.js";
import {
  paypalConfigured,
  venmoConfigured,
  cashAppConfigured,
  cashAppDetails,
  zelleRecipient,
  venmoRecipient,
  createPayPalOrder,
  getPayPalOrder,
  authorizePayPalOrder,
  capturePayPalOrder,
  capturePayPalAuthorization,
  voidPayPalAuthorization,
  verifyPayPalWebhook,
} from "./payments.js";
import { sendWebPushMessage, webPushConfigured } from "./web-push.js";
import { fcmConfigured, sendFcmMessage } from "./fcm.js";

const MAX_API_BODY_BYTES = 20_000;
const ADMIN_ACCOUNT_PAGE_SIZE = 25;
const ADMIN_ACCOUNT_FETCH_SIZE = ADMIN_ACCOUNT_PAGE_SIZE + 1;
const MAX_ADMIN_ACCOUNT_SEARCH_LENGTH = 120;
const ADMIN_DRIVER_ACCESS_APPLICATION_PAGE_SIZE = 25;
const ADMIN_DRIVER_ACCESS_APPLICATION_FETCH_SIZE = ADMIN_DRIVER_ACCESS_APPLICATION_PAGE_SIZE + 1;
const MAX_ADMIN_DRIVER_ACCESS_APPLICATION_SEARCH_LENGTH = 120;
const DRIVER_ACCESS_APPLICATION_STATUSES = new Set(["pending", "approved", "declined"]);
const DRIVER_ACCESS_APPLICATION_DECISIONS = new Set(["approved", "declined"]);
const MAX_LABEL_LENGTH = 240;
const MAX_ROUTE_POINTS = 10_000;
const MAX_STRIPE_WEBHOOK_BYTES = 1_000_000;
const MAX_DISTANCE_MILES = 2_500;
const MAX_DURATION_MINUTES = 1_440;
const QUOTE_LIFETIME_MS = 10 * 60 * 1000;
const PRICING_VERSION = "sample-v1";
const CANONICAL_PUBLIC_ROOT = "https://steadlane.now/";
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
const PAYMENT_METHODS = new Set(["card", "cash", "wallet", "paypal", "venmo", "venmo_manual", "cash_app", "zelle"]);
const WALLET_TOPUP_AMOUNTS = new Set([2500, 5000, 10000]);
const SUPPORT_ALERT_FROM = "Steadlane Support <no-reply@steadlane.now>";
const SUPPORT_ALERT_RECIPIENT_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,188}[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;
const RECEIPT_FROM_PATTERN = /^(?:[^<>\r\n]{1,80}\s*<[^<>\s@]+@[^<>\s@]+\.[A-Za-z]{2,63}>|[^<>\s@]+@[^<>\s@]+\.[A-Za-z]{2,63})$/;
const CLIENT_EVENT_FIELDS = new Set(["type", "name", "message", "source", "path", "at"]);
const CLIENT_EVENT_TYPES = new Set(["error", "funnel"]);
const TRIP_SHARE_TTL_SECONDS = 12 * 60 * 60;
const ADDRESS_CACHE_TTL_SECONDS = 12 * 60 * 60;
const DEFAULT_ADDRESS_DAILY_LIMIT = 5000;
const MAX_CLIENT_EVENTS = 10;
const MAX_CLIENT_EVENT_FIELD_LENGTH = 300;
const TERMS_VERSION = "2026-12-28";
const MAX_ADDRESS_BUDGET_TEXT_BYTES = 32;
const RIDE_LIFECYCLE_STATUSES = new Set(["driver_en_route", "arrived", "in_progress", "completed"]);
const SUPPORT_CATEGORIES = new Set(["safety", "ride", "payment", "account", "other"]);
const SUPPORT_CONVERSATION_STATUSES = new Set(["open", "escalated", "resolved"]);
const QUICK_MESSAGE_TEMPLATE_KEYS = new Set([
  "at_pickup", "coming_out", "two_minutes", "on_my_way",
  "rideshare_zone", "at_door", "running_late", "waiting",
]);
const QUICK_MESSAGE_SENDER_ROLES = new Set(["passenger", "driver"]);
const QUICK_MESSAGE_MAX = 50;
const DRIVER_PHOTO_BUCKET = "driver-profile-private";
const DRIVER_PHOTO_MAX_BYTES = 2_097_152;
const DRIVER_PHOTO_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const BOOKING_STATUSES = new Set([
  "pending", "assigned", "driver_en_route", "arrived", "in_progress", "completed", "cancelled",
]);
const ADDRESS_SEARCH_AREA = Object.freeze({
  westLongitude: -90,
  eastLongitude: -80,
  southLatitude: 36,
  northLatitude: 42.2,
});
const SERVICE_STATE_CODES = new Set(["OH", "KY", "IN"]);
const SERVICE_STATE_NAMES = new Map([
  ["OHIO", "OH"],
  ["KENTUCKY", "KY"],
  ["INDIANA", "IN"],
]);
const US_STATE_CODES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN",
  "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH",
  "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT",
  "VT", "VA", "WA", "WV", "WI", "WY",
]);
const US_STATE_NAMES_BY_CODE = new Map([
  ["AL", "alabama"], ["AK", "alaska"], ["AZ", "arizona"], ["AR", "arkansas"], ["CA", "california"],
  ["CO", "colorado"], ["CT", "connecticut"], ["DE", "delaware"], ["DC", "district of columbia"],
  ["FL", "florida"], ["GA", "georgia"], ["HI", "hawaii"], ["ID", "idaho"], ["IL", "illinois"],
  ["IN", "indiana"], ["IA", "iowa"], ["KS", "kansas"], ["KY", "kentucky"], ["LA", "louisiana"],
  ["ME", "maine"], ["MD", "maryland"], ["MA", "massachusetts"], ["MI", "michigan"], ["MN", "minnesota"],
  ["MS", "mississippi"], ["MO", "missouri"], ["MT", "montana"], ["NE", "nebraska"], ["NV", "nevada"],
  ["NH", "new hampshire"], ["NJ", "new jersey"], ["NM", "new mexico"], ["NY", "new york"],
  ["NC", "north carolina"], ["ND", "north dakota"], ["OH", "ohio"], ["OK", "oklahoma"], ["OR", "oregon"],
  ["PA", "pennsylvania"], ["RI", "rhode island"], ["SC", "south carolina"], ["SD", "south dakota"],
  ["TN", "tennessee"], ["TX", "texas"], ["UT", "utah"], ["VT", "vermont"], ["VA", "virginia"],
  ["WA", "washington"], ["WV", "west virginia"], ["WI", "wisconsin"], ["WY", "wyoming"],
]);
const US_STATE_CODES_BY_NAME = new Map([...US_STATE_NAMES_BY_CODE].map(([code, name]) => [name, code]));
const BOOKING_COLUMNS = [
  "id",
  "boarding_pin_required",
  "pickup_label",
  "destination_label",
  "pickup_at",
  "passenger_count",
  "distance_miles",
  "duration_minutes",
  "fare_total_cents",
  "amount_due_cents",
  "loyalty_discount_cents",
  "loyalty_coupon_discount_cents",
  "loyalty_bucks_applied_cents",
  "loyalty_coupon_percent",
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
  "driver_on_other_ride_at",
  "driver_en_route_at",
  "arrived_at",
  "in_progress_at",
  "completed_at",
  "assigned_driver_id",
  "recurring_series_id",
  "created_at",
  "route_geometry",
  "stops",
  "extra_time_v1", "extra_time_failed",
  "travel_pause_seconds",
  "extra_travel_seconds",
  "extra_time_cents",
  "extra_time_paid_at",
  "extra_time_refunded_cents",
  "wait_started_at",
  "wait_seconds",
  "wait_rate_per_minute",
  "wait_fee_cents",
  "pickup_distance_miles",
  "pickup_rate_per_mile",
  "pickup_fee_cents",
  "pickup_fee_approved_at",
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
  const imageSources = ["'self'", "blob:"];
  const supabaseSource = supabaseConnectSource(env.SUPABASE_URL);
  if (supabaseSource) {
    connectSources.push(supabaseSource);
    imageSources.push(supabaseSource);
  }
  connectSources.push("https://api.stripe.com", "https://cloudflareinsights.com");

  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src https://js.stripe.com https://hooks.stripe.com",
    "form-action 'self'",
    "script-src 'self' https://js.stripe.com https://static.cloudflareinsights.com",
    "style-src 'self'",
    `img-src ${imageSources.join(" ")}`,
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
  if (path === "/favicon.ico" && ["GET", "HEAD"].includes(request.method)) {
    return Response.redirect(new URL("/assets/steadlane-icon.svg", request.url), 302);
  }
  const entry = path === "/robots.txt"
    ? { body: ROBOTS_CONTENT, contentType: "text/plain; charset=utf-8" }
    : path === "/sitemap.xml"
      ? { body: SITEMAP_CONTENT, contentType: "application/xml; charset=utf-8" }
      : path === "/trip-share.css"
        ? { body: TRIP_SHARE_CSS, contentType: "text/css; charset=utf-8" }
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
    notFoundAsset = await env.ASSETS.fetch(new Request(new URL("/404", request.url)));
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
    validStripeKey(env, env.STRIPE_SECRET_KEY, "sk") &&
    typeof env.STRIPE_PUBLISHABLE_KEY === "string" &&
    validStripeKey(env, env.STRIPE_PUBLISHABLE_KEY, "pk") &&
    typeof env.SUPABASE_SECRET_KEY === "string" &&
    env.SUPABASE_SECRET_KEY.trim().startsWith("sb_secret_") &&
    typeof env.STRIPE_WEBHOOK_SECRET === "string" &&
    /^whsec_[A-Za-z0-9_]{20,}$/.test(env.STRIPE_WEBHOOK_SECRET.trim()) &&
    taxDisabled;
}

function weeklyRequestsEnabled(env) {
  return !liveRides(env) && bookingRequestsEnabled(env) && env.WEEKLY_BOOKINGS_ENABLED === "true";
}

function walletIsEnabled(env) {
  return env.WALLET_ENABLED === "true" && stripePaymentsAreEnabled(env);
}

function cashRidesAreEnabled(env) {
  return env.CASH_RIDES_ENABLED === "true" && stripePaymentsAreEnabled(env);
}

function loyaltyIsEnabled(env) {
  return env.LOYALTY_ENABLED === "true";
}

function directPaymentsAreEnabled(env) {
  return env.DIRECT_PAYMENTS_ENABLED === "true";
}

function directProviderIsEnabled(env, provider) {
  if (!directPaymentsAreEnabled(env)) return false;
  if (provider === "paypal") return paypalConfigured(env);
  if (provider === "venmo") return venmoConfigured(env);
  if (provider === "cash_app") return cashAppConfigured(env);
  if (provider === "zelle") return zelleRecipient(env) !== null;
  if (provider === "venmo_manual") return venmoRecipient(env) !== null;
  return false;
}

function paymentMethodIsEnabled(env, method) {
  if (method === "card" || method === "stripe") return stripePaymentsAreEnabled(env);
  if (method === "cash") return cashRidesAreEnabled(env);
  if (method === "wallet") return walletIsEnabled(env);
  if (["paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(method)) return directProviderIsEnabled(env, method);
  return false;
}

function requirePaymentMethodEnabled(env, method) {
  if (!paymentMethodIsValid(method)) {
    fail(400, "invalid_payment_method", "Choose an available payment method.");
  }
  if (!paymentMethodIsEnabled(env, method)) {
    if (method === "card") fail(400, "card_payment_only", "Ride requests require in-app card checkout.");
    fail(503, "payment_method_not_enabled", "This payment method is not available yet.");
  }
}

function cashCommissionRateBps(env) {
  const raw = env.CASH_COMMISSION_RATE_BPS;
  if (raw === undefined || raw === null || raw === "") return null;
  if (!["string", "number"].includes(typeof raw)) {
    fail(503, "invalid_cash_commission", "The cash commission setting is invalid.");
  }
  const text = String(raw);
  if (!/^\d{1,4}$/.test(text)) fail(503, "invalid_cash_commission", "The cash commission setting is invalid.");
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > 5000) {
    fail(503, "invalid_cash_commission", "The cash commission setting is invalid.");
  }
  return value;
}

function rideMessagesEnabled(env) {
  return featureEnabled(env, "RIDE_MESSAGES_ENABLED");
}

function bookingRequestsEnabled(env) {
  return (!liveRides(env) || (env.RIDE_LIFECYCLE_ENABLED === "true" && env.SOLO_LAUNCH_APPROVED === "true")) &&
    env.BOOKING_ENABLED === "true" && env.STRIPE_REFUNDS_ENABLED === "true" && stripePaymentsAreEnabled(env);
}

function tipCheckoutIsEnabled(env) {
  return featureEnabled(env, "STRIPE_TIPS_ENABLED") &&
    stripePaymentsAreEnabled(env);
}

function requireTipCheckoutEnabled(env) {
  if (!tipCheckoutIsEnabled(env)) {
    fail(503, "tips_not_enabled", "Tips are unavailable until test payments and driver settlement are ready.");
  }
}

function featureEnabled(env, name) {
  return env[name] === "true";
}

function requireFeatureEnabled(env, name, code, message) {
  if (!featureEnabled(env, name)) fail(503, code, message);
}

function supportAlertSettings(env) {
  const apiKey = typeof env.RESEND_API_KEY === "string" ? env.RESEND_API_KEY.trim() : "";
  const recipient = typeof env.SUPPORT_ALERT_TO === "string" ? env.SUPPORT_ALERT_TO.trim() : "";
  if (!/^re_[A-Za-z0-9_]{20,}$/.test(apiKey) || recipient.length > 254 || !SUPPORT_ALERT_RECIPIENT_PATTERN.test(recipient)) return null;
  return { apiKey, recipient };
}

function supportAssistantIsReady(env) {
  return featureEnabled(env, "SUPPORT_AI_ENABLED") && typeof env.AI?.run === "function";
}

function supportStorageIsReady(env) {
  const key = typeof env.SUPABASE_SECRET_KEY === "string" ? env.SUPABASE_SECRET_KEY.trim() : "";
  return /^sb_secret_[A-Za-z0-9_-]{12,}$/.test(key);
}

function supportTicketsAreEnabled(env) {
  return featureEnabled(env, "SUPPORT_TICKETS_ENABLED") && supportAlertSettings(env) !== null &&
    supportAssistantIsReady(env) && supportStorageIsReady(env);
}

function requireSupportEnabled(env) {
  if (!featureEnabled(env, "SUPPORT_TICKETS_ENABLED")) {
    fail(503, "support_not_enabled", "Support is not available yet.");
  }
  if (!supportAlertSettings(env)) {
    fail(503, "support_alerts_not_configured", "Support is not available yet.");
  }
  if (!supportAssistantIsReady(env)) {
    fail(503, "support_assistant_not_configured", "Support is not available yet.");
  }
  if (!supportStorageIsReady(env)) {
    fail(503, "support_storage_not_configured", "Support is not available yet.");
  }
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
    stopFeePerStop: configuredStopFee === null ? DEFAULT_RATES.stopFeePerStop : configuredStopFee / 100,
  };
}

function isWholeCentAmount(value) {
  const cents = value * 100;
  const roundedCents = Math.round(cents);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(cents));
  return Number.isSafeInteger(roundedCents) && Math.abs(cents - roundedCents) <= tolerance;
}

function validatePricingRates(rates) {
  const requiredKeys = ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee", "stopFeePerStop"];
  const hasWait = isPlainObject(rates) && Object.hasOwn(rates, "stopWaitPerMinute");
  const expectedLength = requiredKeys.length + (hasWait ? 1 : 0);
  if (!isPlainObject(rates) || Object.keys(rates).length !== expectedLength || requiredKeys.some((key) => !Object.hasOwn(rates, key))) {
    fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  for (const key of requiredKeys.slice(0, 5)) {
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
  if (hasWait && (
    !Number.isFinite(rates.stopWaitPerMinute) || rates.stopWaitPerMinute < 0 || rates.stopWaitPerMinute > 5_000 ||
    !isWholeCentAmount(rates.stopWaitPerMinute)
  )) {
    fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  return { ...rates, stopWaitPerMinute: hasWait ? rates.stopWaitPerMinute : DEFAULT_RATES.stopWaitPerMinute };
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
  // A preview may show local sample rates. Never issue a bookable quote
  // when the authoritative schedule is missing or unreachable.
  const preview = env.BOOKING_ENABLED !== "true";
  if (!config) {
    if (preview) return samplePricingSchedule(env);
    fail(503, "pricing_unavailable", "The fare schedule is not configured.");
  }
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
    if (preview) return samplePricingSchedule(env);
    fail(502, "pricing_unavailable", "The fare schedule could not be reached.");
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) fail(502, "pricing_invalid_response", "The pricing service returned an invalid schedule.");
  }
  if (!response.ok) {
    if (preview && (response.status >= 500 || (response.status === 404 && payload?.code === "PGRST202"))) {
      return samplePricingSchedule(env);
    }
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
      stopWaitPerMinute: Number.isFinite(rates.stopWaitPerMinute) ? rates.stopWaitPerMinute : DEFAULT_RATES.stopWaitPerMinute,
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
    if (serviceName === "auth" && (response.status === 401 || response.status === 403)) {
      fail(401, "sign_in_required", "Sign in again to continue.");
    }
    if (serviceName === "database" && response.status === 401) {
      fail(401, "sign_in_required", "Sign in again to continue.");
    }
    if (serviceName === "database" && (response.status === 403 || payload?.code === "42501") &&
        String(payload?.message || "").toLowerCase().includes("quick message")) {
      fail(403, "booking_access_denied", "You do not have access to this ride.");
    }
    if (serviceName === "database" && response.status === 403) {
      fail(403, "not_allowed", "You do not have permission to do that.");
    }
    if (serviceName === "database" && response.status === 404 && payload?.code === "PGRST202") {
      fail(503, "database_rpc_unavailable", "The requested database feature is not installed yet.");
    }
    if (serviceName === "database" && payload?.code === "P0002") {
      if (String(payload.message || "").toLowerCase().includes("quick message")) {
        fail(404, "booking_not_found", "That ride could not be found.");
      }
      if (String(payload.message || "").toLowerCase().includes("application")) {
        fail(404, "driver_access_application_not_found", "That driver access request could not be found.");
      }
      fail(404, "account_not_found", "That account could not be found.");
    }
    if (serviceName === "database" && payload?.code === "23505") {
      fail(409, "already_processed", "This request was already used or processed.");
    }
    if (serviceName === "database" && payload?.code === "42501") {
      if (String(payload.message || "").toLowerCase().includes("quick message")) {
        fail(403, "booking_access_denied", "You do not have access to this ride.");
      }
      fail(404, "not_found", "The requested record was not found.");
    }
    if (serviceName === "database" && payload?.code === "22023") {
      fail(400, "invalid_request", "Check the request details and try again.");
    }
    if (serviceName === "database" && payload?.code === "P0001") {
      const message = String(payload.message || "").toLowerCase();
      if (message.includes("coupon not found")) fail(409, "coupon_invalid", "That coupon code is not valid for this account.");
      if (message.includes("coupon was already used")) fail(409, "coupon_already_used", "This coupon was already used.");
      if (message.includes("coupon has expired")) fail(409, "coupon_expired", "This coupon has expired.");
      if (message.includes("coupon requires a higher fare")) fail(409, "coupon_min_fare", "This coupon needs a higher ride fare.");
      if (message.includes("steadlane bucks balance is too low")) fail(409, "loyalty_balance_low", "Your Steadlane Bucks balance is too low.");
      if (message.includes("ride fare is too low to apply rewards")) fail(409, "loyalty_fare_too_low", "Rewards cannot be applied to this fare.");
      if (message.includes("coupon code is already in use")) fail(409, "coupon_code_taken", "That coupon code is already in use.");
      if (message.includes("coupon expiry must be in the future")) fail(400, "invalid_coupon_expiry", "Choose a future expiry date for this coupon.");
      if (message.includes("extra travel payment failed")) fail(409, "extra_payment_hold", "New rides are paused. Open ride history and pay any failed extra time balances to resume booking.");
      if (message.includes("review cancellation again")) fail(409, "ride_changed", "The ride or payment status changed. Refresh and review the cancellation fee again.");
      if (message.includes("administrators cannot grant themselves driver access")) {
        fail(403, "driver_self_promotion_not_allowed", "A different account administrator must grant your driver access.");
      }
      if (message.includes("owner attestation is required")) {
        fail(409, "driver_checks_attestation_required", "Confirm that the off-app license, insurance, and background checks are complete before approval.");
      }
      if (message.includes("driver access is already enabled")) {
        fail(409, "driver_access_already_enabled", "Driver and passenger access is already enabled for this account.");
      }
      if (message.includes("driver access application is already approved")) {
        fail(409, "driver_access_application_already_approved", "This driver access request has already been approved.");
      }
      if (message.includes("driver access application is no longer pending")) {
        fail(409, "driver_access_application_not_pending", "This driver access request is no longer pending.");
      }
      if (message.includes("account email not confirmed")) {
        fail(409, "account_email_unconfirmed", "Only email-confirmed accounts can receive driver access.");
      }
      if (message.includes("driver has an active ride")) {
        fail(409, "driver_has_active_ride", "Wait until this driver’s active ride is finished before switching to passenger-only access.");
      }
      if (message.includes("assigned driver payout account is not ready to receive tips")) {
        fail(409, "driver_payout_not_ready", "The assigned driver is not ready to receive tips. The rider can retry after payout setup is complete.");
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
      if (message.includes("wallet balance is too low")) fail(409, "wallet_balance_low", "Your Steadlane Wallet balance is too low. Add funds and try again.");
      if (message.includes("verified backup payment method is required")) fail(409, "backup_payment_method_required", "Add a verified backup card before requesting a cash ride.");
      if (message.includes("backup card is in use by an active cash ride")) fail(409, "backup_method_in_use", "This backup card is linked to an active cash ride. Remove it after the ride ends.");
      if (message.includes("payment is not ready for driver acceptance")) fail(409, "payment_not_ready", "The ride payment is not ready for driver acceptance yet.");
      if (message.includes("payment method does not match") || message.includes("payment is already complete") || message.includes("not ready for direct payment")) fail(409, "direct_payment_conflict", "This ride payment changed. Refresh the ride and try again.");
      if (message.includes("cash app payment not found") || message.includes("cash app payment reference") || message.includes("cash app reference")) fail(409, "cash_app_reference_invalid", "Submit a valid Cash App payment reference for the pending ride payment.");
      if (message.includes("stripe customer already exists")) fail(409, "stripe_customer_conflict", "Your saved card profile is already set up. Refresh and try again.");
      if (message.includes("choose a supported payment method")) fail(400, "invalid_payment_method", "Choose an available payment method.");
      if (message.includes("cash commission rate")) fail(503, "invalid_cash_commission", "The cash commission setting is invalid.");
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
      if (message.includes("too many quick messages")) fail(429, "message_rate_limited", "Too many quick messages. Wait a moment and try again.");
      if (message.includes("only for an active ride")) fail(409, "quick_message_unavailable", "Quick messages are available only for an active ride.");
      if (message.includes("support request details")) fail(400, "invalid_support_request", "Check the support category and message.");
      if (message.includes("role")) fail(403, "role_required", "This account is not authorized for that action.");
    }
    fail(502, `${serviceName}_unavailable`, "A connected service could not complete the request.");
  }
  return payload;
}

async function supabaseRequest(env, path, { method = "GET", accessToken, secretKey, body, prefer } = {}) {
  const config = currentConfig(env);
  if (!config) fail(503, "supabase_not_configured", "The booking service is not configured yet.");
  const serverOnlyPostPaths = new Set([
    "/rest/v1/rpc/extra_time_payment",
    "/rest/v1/rpc/solo_payment_ready",
    "/rest/v1/rpc/claim_ride_refund",
    "/rest/v1/rpc/note_ride_refund",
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
    "/rest/v1/rpc/record_stripe_payment_risk_event",
    "/rest/v1/rpc/list_payment_risk_events",
    "/rest/v1/rpc/record_booking_stripe_fee",
    "/rest/v1/rpc/record_booking_eta",
    "/rest/v1/rpc/record_booking_payment_intent",
    "/rest/v1/rpc/fail_booking_payment_intent_creation",
    "/rest/v1/rpc/record_driver_profile_photo_upload",
    "/rest/v1/rpc/get_driver_profile_photo_upload",
    "/rest/v1/rpc/finalize_driver_profile_photo_upload",
    "/rest/v1/rpc/get_assigned_booking_driver_profile",
    "/rest/v1/rpc/get_driver_stripe_connect_account_id",
    "/rest/v1/rpc/record_driver_stripe_connect_account",
    "/rest/v1/rpc/sync_driver_stripe_connect_account",
    "/rest/v1/rpc/apply_ride_tip_stripe_event",
    "/rest/v1/rpc/claim_pending_ride_tip_transfers",
    "/rest/v1/rpc/complete_ride_tip_transfer",
    "/rest/v1/rpc/retry_ride_tip_transfer",
    "/rest/v1/rpc/get_ride_tip_event_context",
    "/rest/v1/rpc/record_ride_tip_payment_intent",
    "/rest/v1/rpc/list_push_subscriptions_for_user",
    "/rest/v1/rpc/delete_stale_push_subscription",
    "/rest/v1/rpc/get_booking_push_recipients",
    "/rest/v1/rpc/append_support_assistant_reply",
    "/rest/v1/rpc/claim_support_alert",
    "/rest/v1/rpc/record_support_alert_attempt",
    "/rest/v1/rpc/record_wallet_topup_provider",
    "/rest/v1/rpc/complete_wallet_topup",
    "/rest/v1/rpc/fail_wallet_topup",
    "/rest/v1/rpc/get_wallet_topup_context",
    "/rest/v1/rpc/record_rider_stripe_customer",
    "/rest/v1/rpc/save_rider_payment_method",
    "/rest/v1/rpc/get_saved_ride_card",
    "/rest/v1/rpc/get_rider_payment_method_context",
    "/rest/v1/rpc/record_direct_payment_order",
    "/rest/v1/rpc/confirm_direct_payment",
    "/rest/v1/rpc/get_direct_payment_context",
    "/rest/v1/rpc/get_direct_payment_context_by_order",
    "/rest/v1/rpc/record_direct_payment_event",
    "/rest/v1/rpc/list_pending_direct_verifications",
    "/rest/v1/rpc/resolve_cash_app_verification",
    "/rest/v1/rpc/release_cancelled_booking_funds",
    "/rest/v1/rpc/claim_cancellation_charges",
    "/rest/v1/rpc/complete_cancellation_charge",
    "/rest/v1/rpc/fail_cancellation_charge",
    "/rest/v1/rpc/claim_direct_settlements",
    "/rest/v1/rpc/complete_direct_settlement",
    "/rest/v1/rpc/fail_direct_settlement",
    "/rest/v1/rpc/set_cash_commission_rate",
    "/rest/v1/rpc/admin_get_loyalty",
    "/rest/v1/rpc/admin_grant_loyalty_bucks",
    "/rest/v1/rpc/admin_set_loyalty_earn_rate",
    "/rest/v1/rpc/admin_create_loyalty_coupon",
    "/rest/v1/rpc/admin_revoke_loyalty_coupon",
  ]);
  // Owner operations reads run only after the Worker's pricing-admin check.
  // RLS on public.bookings exposes just a user's own or assigned rides, so
  // these bounded owner queues must read with the server key.
  const ownerOperationsRead = method === "GET" && path.startsWith("/rest/v1/bookings?");
  const allowedSecretOperation =
    (path === "/rest/v1/ride_quotes" && method === "POST") ||
    (serverOnlyPostPaths.has(path) && method === "POST") ||
    ownerOperationsRead;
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
  const driverRole = body.role === "driver";
  if (
    !Object.hasOwn(body, "role") ||
    !["passenger", "driver"].includes(body.role)
  ) {
    fail(400, "invalid_account_role", "Choose passenger-only or driver and passenger access.");
  }
  if (driverRole) {
    if (
      Object.keys(body).length !== 2 ||
      !Object.hasOwn(body, "checksAttested") ||
      body.checksAttested !== true
    ) {
      fail(400, "driver_checks_attestation_required", "Confirm that the off-app license, insurance, and background checks are complete before granting driver access.");
    }
  } else if (Object.keys(body).length !== 1) {
    fail(400, "invalid_account_role", "Passenger-only access does not include a driver-check attestation.");
  }
  if (driverRole && accountId === user.id) {
    fail(403, "driver_self_promotion_not_allowed", "A different account administrator must grant your driver access.");
  }

  const rows = await supabaseRequest(env, "/rest/v1/rpc/admin_set_account_role", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_account_id: accountId,
      p_role: body.role,
      p_checks_attested: driverRole,
    },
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

function normalizeMyDriverAccessApplication(row) {
  if (row === null) return null;
  if (
    !isPlainObject(row) ||
    !validUuid(row.id) ||
    !DRIVER_ACCESS_APPLICATION_STATUSES.has(row.status) ||
    typeof row.submitted_at !== "string" ||
    !Number.isFinite(Date.parse(row.submitted_at)) ||
    !(row.reviewed_at === null || (
      typeof row.reviewed_at === "string" && Number.isFinite(Date.parse(row.reviewed_at))
    )) ||
    !Number.isInteger(row.submission_count) ||
    row.submission_count < 1 ||
    typeof row.checks_attested !== "boolean" ||
    !(row.attested_at === null || (
      typeof row.attested_at === "string" && Number.isFinite(Date.parse(row.attested_at))
    )) ||
    row.checks_attested !== (row.status === "approved") ||
    row.checks_attested !== (row.attested_at !== null) ||
    !Array.isArray(row.history) || row.history.length > 40 ||
    typeof row.history_has_more !== "boolean"
  ) {
    fail(502, "driver_access_application_invalid_response", "The driver access request returned invalid details.");
  }

  const history = row.history.map((event) => {
    if (
      !isPlainObject(event) ||
      !["submitted", "approved", "declined"].includes(event.status) ||
      !Number.isInteger(event.submission_number) ||
      event.submission_number < 1 || event.submission_number > row.submission_count ||
      typeof event.created_at !== "string" || !Number.isFinite(Date.parse(event.created_at)) ||
      typeof event.checks_attested !== "boolean" ||
      !(event.attested_at === null || (
        typeof event.attested_at === "string" && Number.isFinite(Date.parse(event.attested_at))
      )) ||
      event.checks_attested !== (event.status === "approved") ||
      event.checks_attested !== (event.attested_at !== null)
    ) {
      fail(502, "driver_access_application_invalid_response", "The driver access request returned invalid history.");
    }
    return {
      status: event.status,
      submissionNumber: event.submission_number,
      createdAt: event.created_at,
      checksAttested: event.checks_attested,
      attestedAt: event.attested_at,
    };
  });

  return {
    id: row.id,
    status: row.status,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    submissionCount: row.submission_count,
    checksAttested: row.checks_attested,
    attestedAt: row.attested_at,
    history,
    historyHasMore: row.history_has_more,
  };
}

function normalizeAdminDriverAccessApplication(row) {
  if (
    !isPlainObject(row) ||
    !validUuid(row.id) ||
    !validUuid(row.account_id) ||
    !(row.email === null || (
      typeof row.email === "string" && row.email.length > 0 && row.email.length <= 320
    )) ||
    !(row.full_name === null || (
      typeof row.full_name === "string" && row.full_name.length >= 2 && row.full_name.length <= 120
    )) ||
    !DRIVER_ACCESS_APPLICATION_STATUSES.has(row.status) ||
    typeof row.submitted_at !== "string" || !Number.isFinite(Date.parse(row.submitted_at)) ||
    !(row.reviewed_at === null || (
      typeof row.reviewed_at === "string" && Number.isFinite(Date.parse(row.reviewed_at))
    )) ||
    !(row.email_confirmed_at === null || (
      typeof row.email_confirmed_at === "string" && Number.isFinite(Date.parse(row.email_confirmed_at))
    )) ||
    typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at)) ||
    typeof row.checks_attested !== "boolean" ||
    !(row.attested_at === null || (
      typeof row.attested_at === "string" && Number.isFinite(Date.parse(row.attested_at))
    )) ||
    !(row.attested_by === null || validUuid(row.attested_by)) ||
    row.checks_attested !== (row.status === "approved") ||
    row.checks_attested !== (row.attested_at !== null) ||
    row.checks_attested !== (row.attested_by !== null)
  ) {
    fail(502, "driver_access_applications_invalid_response", "The driver access list returned invalid details.");
  }
  return {
    id: row.id,
    accountId: row.account_id,
    email: row.email,
    fullName: row.full_name,
    status: row.status,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    emailConfirmedAt: row.email_confirmed_at,
    createdAt: row.created_at,
    checksAttested: row.checks_attested,
    attestedAt: row.attested_at,
    attestedBy: row.attested_by,
  };
}

function adminDriverAccessApplicationSearchParams(request) {
  const params = new URL(request.url).searchParams;
  const allowed = new Set(["status", "search", "afterSubmittedAt", "afterId"]);
  for (const key of params.keys()) {
    if (!allowed.has(key) || params.getAll(key).length !== 1) {
      fail(400, "invalid_driver_access_application_query", "Check the driver access search and try again.");
    }
  }

  const status = params.get("status") || "pending";
  if (status !== "all" && !DRIVER_ACCESS_APPLICATION_STATUSES.has(status)) {
    fail(400, "invalid_driver_access_application_query", "Choose a valid driver access status.");
  }
  const search = params.get("search")?.trim() || "";
  if (
    search.length > MAX_ADMIN_DRIVER_ACCESS_APPLICATION_SEARCH_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(search)
  ) {
    fail(400, "invalid_driver_access_application_query", "Search with up to 120 letters or numbers.");
  }

  const afterSubmittedAt = params.get("afterSubmittedAt");
  const afterId = params.get("afterId");
  if (
    (afterSubmittedAt === null) !== (afterId === null) ||
    (afterSubmittedAt !== null && (
      afterSubmittedAt.length > 64 ||
      !Number.isFinite(Date.parse(afterSubmittedAt)) ||
      !validUuid(afterId)
    ))
  ) {
    fail(400, "invalid_driver_access_application_cursor", "The driver access list cursor is invalid. Refresh and try again.");
  }
  return { status, search, afterSubmittedAt, afterId };
}

async function getMyDriverAccessApplication(env, user) {
  await getProfile(user, env);
  const row = await supabaseRequest(env, "/rest/v1/rpc/get_my_driver_access_application", {
    method: "POST",
    accessToken: user.token,
    body: {},
  });
  return { application: normalizeMyDriverAccessApplication(row) };
}

async function submitDriverAccessApplication(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "passenger") {
    fail(403, "passenger_access_required", "Only passenger accounts can request driver access.");
  }
  const body = await readJson(request);
  if (Object.keys(body).length !== 0) {
    fail(400, "invalid_driver_access_application", "A driver access request uses the profile already on your account.");
  }
  const row = await supabaseRequest(env, "/rest/v1/rpc/submit_driver_access_application", {
    method: "POST",
    accessToken: user.token,
    body: {},
  });
  const application = normalizeMyDriverAccessApplication(row);
  if (!application) {
    fail(502, "driver_access_application_invalid_response", "The driver access request could not be confirmed.");
  }
  return { application };
}

async function listAdminDriverAccessApplications(request, env, user) {
  await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Driver access review is not enabled for this account.");
  }

  const { status, search, afterSubmittedAt, afterId } = adminDriverAccessApplicationSearchParams(request);
  const rows = await supabaseRequest(env, "/rest/v1/rpc/admin_list_driver_access_applications", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_status: status,
      p_search: search || null,
      p_after_submitted_at: afterSubmittedAt,
      p_after_id: afterId,
      p_limit: ADMIN_DRIVER_ACCESS_APPLICATION_FETCH_SIZE,
    },
  });
  if (!Array.isArray(rows) || rows.length > ADMIN_DRIVER_ACCESS_APPLICATION_FETCH_SIZE) {
    fail(502, "driver_access_applications_invalid_response", "The driver access list returned invalid details.");
  }
  const normalized = rows.map(normalizeAdminDriverAccessApplication);
  const hasMore = normalized.length > ADMIN_DRIVER_ACCESS_APPLICATION_PAGE_SIZE;
  const applications = normalized.slice(0, ADMIN_DRIVER_ACCESS_APPLICATION_PAGE_SIZE);
  const lastApplication = applications.at(-1);
  return {
    applications,
    nextCursor: hasMore && lastApplication
      ? { submittedAt: lastApplication.submittedAt, id: lastApplication.id }
      : null,
  };
}

async function reviewAdminDriverAccessApplication(request, env, user, applicationId) {
  await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Driver access review is not enabled for this account.");
  }
  if (!validUuid(applicationId)) {
    fail(400, "invalid_driver_access_application_id", "The driver access request ID is invalid.");
  }
  const body = await readJson(request);
  const isApproval = body.decision === "approved";
  const expectedKeys = isApproval ? ["decision", "checksAttested"] : ["decision"];
  if (
    !DRIVER_ACCESS_APPLICATION_DECISIONS.has(body.decision) ||
    Object.keys(body).length !== expectedKeys.length ||
    expectedKeys.some((key) => !Object.hasOwn(body, key)) ||
    (isApproval && body.checksAttested !== true)
  ) {
    fail(400, isApproval ? "driver_checks_attestation_required" : "invalid_driver_access_decision",
      isApproval
        ? "Confirm that the off-app license, insurance, and background checks are complete before approval."
        : "Choose approve or decline without adding personal documents.");
  }

  const rows = await supabaseRequest(env, "/rest/v1/rpc/admin_review_driver_access_application", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_application_id: applicationId,
      p_decision: body.decision,
      p_checks_attested: isApproval,
    },
  });
  if (!Array.isArray(rows) || rows.length !== 1) {
    fail(502, "driver_access_applications_invalid_response", "The driver access decision could not be confirmed.");
  }
  const application = normalizeAdminDriverAccessApplication(rows[0]);
  if (
    application.status !== body.decision ||
    application.checksAttested !== isApproval ||
    (isApproval && application.emailConfirmedAt === null)
  ) {
    fail(502, "driver_access_applications_invalid_response", "The driver access decision could not be confirmed.");
  }
  return { application };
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
  const requiredKeys = ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee", "stopFeePerStop"];
  const hasWait = isPlainObject(rates) && Object.hasOwn(rates, "stopWaitPerMinute");
  const expectedLength = requiredKeys.length + (hasWait ? 1 : 0);
  if (!isPlainObject(rates) || Object.keys(rates).length !== expectedLength || requiredKeys.some((key) => !Object.hasOwn(rates, key))) {
    fail(400, "invalid_rates", "Enter all fare values using whole cents.");
  }
  for (const key of requiredKeys.slice(0, 5)) {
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
  if (hasWait && (
    !Number.isFinite(rates.stopWaitPerMinute) || rates.stopWaitPerMinute < 0 || rates.stopWaitPerMinute > 5_000 ||
    !isWholeCentAmount(rates.stopWaitPerMinute)
  )) {
    fail(400, "invalid_rates", "Stop wait rate must be between $0 and $5,000 using whole cents.");
  }
  return { ...rates };
}

function normalizeDirectoryProfile(payload) {
  const profile = payload?.profile;
  if (
    !isPlainObject(profile) || typeof profile.visible !== "boolean" ||
    !(profile.displayName === null || (typeof profile.displayName === "string" && profile.displayName.length >= 2 && profile.displayName.length <= 120)) ||
    (profile.visible && profile.displayName === null) ||
    !(profile.hometown === null || (typeof profile.hometown === "string" && profile.hometown.length <= 100)) ||
    !Array.isArray(profile.languages) || profile.languages.length > 10 ||
    !isPlainObject(profile.vehicle) ||
    !["make", "model", "color"].every((key) => profile.vehicle[key] === null || (typeof profile.vehicle[key] === "string" && profile.vehicle[key].length <= 80)) ||
    !(profile.drivingStory === null || (typeof profile.drivingStory === "string" && profile.drivingStory.length <= 500)) ||
    !(profile.licensePlate === null || (typeof profile.licensePlate === "string" && profile.licensePlate.length <= 20)) ||
    typeof profile.photoAvailable !== "boolean"
  ) {
    fail(502, "directory_invalid_response", "The driver directory returned an invalid profile.");
  }
  return { profile: {
    visible: profile.visible,
    displayName: profile.displayName,
    hometown: profile.hometown,
    languages: profile.languages,
    vehicle: { make: profile.vehicle.make, model: profile.vehicle.model, color: profile.vehicle.color },
    drivingStory: profile.drivingStory,
    licensePlate: profile.licensePlate,
    photoAvailable: profile.photoAvailable,
  } };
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
      typeof driver.hometown !== "string" || driver.hometown.length > 100 ||
      !Array.isArray(driver.languages) || driver.languages.length < 1 || driver.languages.length > 10 ||
      driver.languages.some((language) => typeof language !== "string" || language.length < 1 || language.length > 40) ||
      !isPlainObject(driver.vehicle) ||
      ["make", "model", "color"].some((key) => typeof driver.vehicle[key] !== "string" || driver.vehicle[key].length < 1 || driver.vehicle[key].length > 80) ||
      !(driver.drivingStory === null || (typeof driver.drivingStory === "string" && driver.drivingStory.length <= 500)) ||
      typeof driver.hasPhoto !== "boolean" || !isPlainObject(driver.rating) ||
      typeof driver.rating.average !== "number" || !Number.isFinite(driver.rating.average) || driver.rating.average < 0 || driver.rating.average > 5 ||
      !Number.isSafeInteger(driver.rating.count) || driver.rating.count < 0 ||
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
      hometown: driver.hometown,
      languages: driver.languages,
      vehicle: { make: driver.vehicle.make, model: driver.vehicle.model, color: driver.vehicle.color },
      drivingStory: typeof driver.drivingStory === "string" ? driver.drivingStory : "",
      hasPhoto: driver.hasPhoto,
      rating: { average: driver.rating.average, count: driver.rating.count },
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
    Object.keys(body).length !== 7 ||
    ["visible", "displayName", "hometown", "languages", "vehicle", "drivingStory", "licensePlate"].some((key) => !Object.hasOwn(body, key)) ||
    typeof body.visible !== "boolean" || !Array.isArray(body.languages) || body.languages.length > 10 ||
    !isPlainObject(body.vehicle) || Object.keys(body.vehicle).length !== 3 ||
    ["make", "model", "color"].some((key) => !Object.hasOwn(body.vehicle, key))
  ) {
    fail(400, "invalid_directory_profile", "Complete the driver profile fields before saving.");
  }
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : null;
  const hometown = typeof body.hometown === "string" ? body.hometown.trim() : "";
  const languages = body.languages.map((value) => typeof value === "string" ? value.trim() : "");
  const vehicle = Object.fromEntries(["make", "model", "color"].map((key) => [
    key,
    typeof body.vehicle[key] === "string" ? body.vehicle[key].trim() : "",
  ]));
  const drivingStory = typeof body.drivingStory === "string" ? body.drivingStory.trim() : "";
  const licensePlate = typeof body.licensePlate === "string" ? body.licensePlate.trim().toUpperCase() : "";
  if (
    (body.visible && (displayName === null || displayName.length < 2 || displayName.length > 120)) ||
    (displayName !== null && (displayName.length < 2 || displayName.length > 120)) ||
    (hometown !== "" && (hometown.length < 2 || hometown.length > 100)) ||
    languages.some((language) => language.length < 1 || language.length > 40 || /[\u0000-\u001f\u007f]/.test(language)) ||
    new Set(languages.map((language) => language.toLowerCase())).size !== languages.length ||
    vehicle.make.length > 80 || vehicle.model.length > 80 || vehicle.color.length > 40 ||
    [vehicle.make, vehicle.model, vehicle.color].some((part) => /[\u0000-\u001f\u007f]/.test(part)) ||
    drivingStory.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(drivingStory) ||
    (licensePlate !== "" && (licensePlate.length > 20 || !/^[A-Z0-9 -]+$/.test(licensePlate))) ||
    (body.visible && (hometown.length < 2 || languages.length === 0 || !vehicle.make || !vehicle.model || !vehicle.color || !licensePlate))
  ) {
    fail(400, "invalid_directory_profile", "Check the hometown, languages, vehicle, story, and license plate details.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/update_driver_directory_profile", {
    method: "POST", accessToken: user.token,
    body: {
      p_visible: body.visible,
      p_display_name: displayName,
      p_hometown: hometown || null,
      p_languages: languages,
      p_vehicle_make: vehicle.make || null,
      p_vehicle_model: vehicle.model || null,
      p_vehicle_color: vehicle.color || null,
      p_driving_story: drivingStory || null,
      p_license_plate: licensePlate || null,
    },
  });
  return normalizeDirectoryProfile(result);
}

function encodedStoragePath(path) {
  return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function storageEndpoint(env, path) {
  const config = currentConfig(env);
  if (!config) fail(503, "supabase_not_configured", "The profile service is not configured yet.");
  return new URL(`/storage/v1/${path.replace(/^\/+/, "")}`, `${config.supabaseUrl}/`);
}

async function storageRequest(env, path, { method = "GET", body, headers: extraHeaders = {} } = {}) {
  const serviceKey = requireSupabaseSecretKey(env);
  const headers = new Headers({
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    ...extraHeaders,
  });
  if (body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  let response;
  try {
    response = await fetch(storageEndpoint(env, path), {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
  } catch {
    fail(502, "storage_unavailable", "The private profile photo service could not be reached.");
  }
  return response;
}

function storageSignedUrl(env, signedPath) {
  const config = currentConfig(env);
  const expectedOrigin = new URL(config.supabaseUrl).origin;
  let url;
  let candidate = signedPath;
  if (typeof candidate === "string" && candidate.startsWith("/object/")) candidate = `/storage/v1${candidate}`;
  try { url = new URL(candidate, `${expectedOrigin}/storage/v1/`); } catch { return null; }
  if (
    url.protocol !== "https:" || url.origin !== expectedOrigin || url.username || url.password ||
    url.hash || !url.searchParams.has("token") || !url.pathname.includes("/storage/v1/object/")
  ) return null;
  return url.href;
}

async function createDriverPhotoUploadUrl(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  const extension = DRIVER_PHOTO_TYPES.get(body.contentType);
  if (
    Object.keys(body).length !== 2 || !extension || !Number.isSafeInteger(body.byteLength) ||
    body.byteLength < 1 || body.byteLength > DRIVER_PHOTO_MAX_BYTES
  ) fail(400, "invalid_driver_photo", "Choose a JPEG, PNG, or WebP photo smaller than 2 MiB.");

  const photoId = crypto.randomUUID();
  const objectPath = `${user.id}/${photoId}.${extension}`;
  const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_driver_profile_photo_upload", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: {
      p_driver_id: user.id,
      p_photo_id: photoId,
      p_object_path: objectPath,
      p_content_type: body.contentType,
      p_byte_length: body.byteLength,
    },
  });
  if (!isPlainObject(recorded) || recorded.photoId !== photoId || recorded.objectPath !== objectPath || !Number.isFinite(Date.parse(recorded.expiresAt))) {
    fail(502, "photo_upload_invalid_response", "The photo upload could not be prepared.");
  }

  const path = `object/upload/sign/${DRIVER_PHOTO_BUCKET}/${encodedStoragePath(objectPath)}`;
  const response = await storageRequest(env, path, { method: "POST", headers: { "x-upsert": "true" } });
  let result;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok || !isPlainObject(result) || typeof (result.signedURL || result.url) !== "string") {
    fail(502, "photo_upload_unavailable", "The private photo upload could not be prepared.");
  }
  const url = storageSignedUrl(env, result.signedURL || result.url);
  if (!url || !url.includes(`/object/upload/sign/${DRIVER_PHOTO_BUCKET}/`)) {
    fail(502, "photo_upload_invalid_response", "The photo service returned an invalid upload address.");
  }
  return { upload: {
    photoId,
    url,
    method: "PUT",
    contentType: body.contentType,
    headers: { "x-upsert": "true" },
    expiresAt: recorded.expiresAt,
  } };
}

function photoBytesMatch(contentType, bytes) {
  if (contentType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (contentType === "image/png") return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  if (contentType === "image/webp") return bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
  return false;
}

async function removePrivateDriverPhoto(env, objectPath) {
  if (typeof objectPath !== "string" || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(objectPath)) return;
  try {
    await storageRequest(env, `object/${DRIVER_PHOTO_BUCKET}`, {
      method: "DELETE",
      body: { prefixes: [objectPath] },
    });
  } catch {
    // Orphaned objects remain private; cleanup can be retried without affecting profile access.
  }
}

async function finalizeDriverPhoto(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 1 || !validUuid(body.photoId)) fail(400, "invalid_driver_photo", "The photo upload request is invalid.");
  const reserved = await supabaseRequest(env, "/rest/v1/rpc/get_driver_profile_photo_upload", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_driver_id: user.id, p_photo_id: body.photoId },
  });
  if (!isPlainObject(reserved) || !validUuid(reserved.photoId) || reserved.photoId !== body.photoId ||
    reserved.objectPath?.split("/")[0] !== user.id || !DRIVER_PHOTO_TYPES.has(reserved.contentType) ||
    !Number.isSafeInteger(reserved.byteLength) || reserved.byteLength < 1 || reserved.byteLength > DRIVER_PHOTO_MAX_BYTES) {
    fail(400, "invalid_driver_photo", "The private photo upload is incomplete or expired.");
  }
  const objectPath = reserved.objectPath;
  const objectResponse = await storageRequest(env, `object/authenticated/${DRIVER_PHOTO_BUCKET}/${encodedStoragePath(objectPath)}`);
  const declaredLength = Number(objectResponse.headers.get("content-length"));
  if (!objectResponse.ok || !Number.isSafeInteger(declaredLength) || declaredLength !== reserved.byteLength || declaredLength > DRIVER_PHOTO_MAX_BYTES ||
    objectResponse.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== reserved.contentType) {
    await removePrivateDriverPhoto(env, objectPath);
    fail(400, "invalid_driver_photo", "The uploaded photo does not match its approved size or format.");
  }
  const bytes = new Uint8Array(await objectResponse.arrayBuffer());
  if (bytes.length !== reserved.byteLength || bytes.length > DRIVER_PHOTO_MAX_BYTES || !photoBytesMatch(reserved.contentType, bytes)) {
    await removePrivateDriverPhoto(env, objectPath);
    fail(400, "invalid_driver_photo", "The uploaded photo does not match its approved size or format.");
  }
  const finalized = await supabaseRequest(env, "/rest/v1/rpc/finalize_driver_profile_photo_upload", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_driver_id: user.id, p_photo_id: body.photoId },
  });
  if (!isPlainObject(finalized) || finalized.photoAvailable !== true ||
    !(finalized.oldObjectPath === null || typeof finalized.oldObjectPath === "string")) {
    fail(502, "photo_finalize_invalid_response", "The private driver photo could not be saved.");
  }
  if (finalized.oldObjectPath && finalized.oldObjectPath !== objectPath) await removePrivateDriverPhoto(env, finalized.oldObjectPath);
  const current = await supabaseRequest(env, "/rest/v1/rpc/get_driver_directory_profile", {
    method: "POST", accessToken: user.token, body: {},
  });
  return normalizeDirectoryProfile(current);
}

async function clearDriverPhoto(env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/clear_driver_profile_photo", {
    method: "POST", accessToken: user.token, body: { p_driver_id: user.id },
  });
  if (!isPlainObject(result) || result.photoAvailable !== false ||
    !(result.oldObjectPath === null || typeof result.oldObjectPath === "string")) {
    fail(502, "photo_delete_invalid_response", "The driver photo could not be removed.");
  }
  if (result.oldObjectPath) await removePrivateDriverPhoto(env, result.oldObjectPath);
  const current = await supabaseRequest(env, "/rest/v1/rpc/get_driver_directory_profile", {
    method: "POST", accessToken: user.token, body: {},
  });
  return normalizeDirectoryProfile(current);
}

async function assignedDriverProfile(env, user, bookingId) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_assigned_booking_driver_profile", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_booking_id: bookingId, p_user_id: user.id },
  });
  const profile = result?.profile;
  if (!isPlainObject(profile) || !validUuid(profile.driverId) || typeof profile.displayName !== "string" ||
    typeof profile.hometown !== "string" || !Array.isArray(profile.languages) || !isPlainObject(profile.vehicle) ||
    !(profile.licensePlate === null || typeof profile.licensePlate === "string") ||
    !(profile.photoObjectPath === null || typeof profile.photoObjectPath === "string")) {
    fail(502, "driver_profile_invalid_response", "The assigned driver profile is unavailable.");
  }
  let photoUrl = null;
  if (profile.photoObjectPath) {
    if (!new RegExp(`^${profile.driverId}\\/[0-9a-f-]{36}\\.(jpg|png|webp)$`, "i").test(profile.photoObjectPath)) {
      fail(502, "driver_profile_invalid_response", "The assigned driver photo is unavailable.");
    }
    const signResponse = await storageRequest(env, `object/sign/${DRIVER_PHOTO_BUCKET}/${encodedStoragePath(profile.photoObjectPath)}`, {
      method: "POST", body: { expiresIn: 60 },
    });
    let signed;
    try { signed = await signResponse.json(); } catch { signed = null; }
    const signedUrl = signResponse.ok && isPlainObject(signed) && typeof (signed.signedURL || signed.signedUrl) === "string"
      ? storageSignedUrl(env, signed.signedURL || signed.signedUrl)
      : null;
    if (!signedUrl) fail(502, "driver_photo_unavailable", "The assigned driver photo is unavailable.");
    photoUrl = signedUrl;
  }
  return { profile: {
    driverId: profile.driverId,
    visible: true,
    displayName: profile.displayName,
    hometown: profile.hometown,
    languages: profile.languages,
    vehicle: profile.vehicle,
    drivingStory: profile.drivingStory,
    licensePlate: profile.licensePlate,
    photoAvailable: Boolean(profile.photoObjectPath),
    photoUrl,
  } };
}

async function createDriverRouteEstimate(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 2 || !validUuid(body.bookingId) || !isPlainObject(body.origin) ||
    Object.keys(body.origin).length !== 2 || !validCoordinate(body.origin.latitude, body.origin.longitude)) {
    fail(400, "invalid_route_estimate", "Provide the current location and ride request.");
  }
  const target = await supabaseRequest(env, "/rest/v1/rpc/get_driver_route_estimate_target", {
    method: "POST", accessToken: user.token, body: { p_booking_id: body.bookingId },
  });
  if (!isPlainObject(target?.pickup) || !validCoordinate(target.pickup.latitude, target.pickup.longitude)) {
    fail(502, "route_estimate_invalid_response", "The pickup route is unavailable.");
  }
  const route = await drivingRoute(env, [
    { latitude: body.origin.latitude, longitude: body.origin.longitude },
    { latitude: target.pickup.latitude, longitude: target.pickup.longitude },
  ]);
  const feature = Array.isArray(route?.features) ? route.features[0] : null;
  const distanceMeters = Number(feature?.properties?.distance);
  const durationSeconds = Math.ceil(Number(feature?.properties?.time));
  const geometry = normalizeRouteGeometry(feature?.geometry);
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0 || distanceMeters > 4_100_000 ||
    !Number.isSafeInteger(durationSeconds) || durationSeconds < 0 || durationSeconds > 86_400 || !geometry) {
    fail(502, "route_estimate_invalid_response", "The pickup route is unavailable.");
  }
  const bookingRows = await supabaseRequest(
    env,
    `/rest/v1/bookings?select=id,fare_total_cents,amount_due_cents,currency,distance_miles,duration_minutes,pickup_distance_miles,pickup_rate_per_mile,pickup_fee_cents,pickup_fee_approved_at&id=eq.${encodeURIComponent(body.bookingId)}&limit=1`,
    { accessToken: user.token },
  );
  const bookingRow = Array.isArray(bookingRows) ? bookingRows[0] : null;
  const hasAmountDueCents = bookingRow?.amount_due_cents !== undefined && bookingRow?.amount_due_cents !== null;
  const fareCents = hasAmountDueCents ? bookingRow.amount_due_cents : Number(bookingRow?.fare_total_cents);
  const tripDistanceMiles = Number(bookingRow?.distance_miles);
  const tripDurationMinutes = Number(bookingRow?.duration_minutes);
  const pickupRatePerMile = Number(bookingRow?.pickup_rate_per_mile ?? 0.25);
  const currency = typeof bookingRow?.currency === "string" && /^[A-Za-z]{3}$/.test(bookingRow.currency)
    ? bookingRow.currency.toUpperCase()
    : null;
  if (
    !isPlainObject(bookingRow) || bookingRow.id !== body.bookingId || !currency ||
    !Number.isSafeInteger(fareCents) || fareCents < 0 || fareCents > 100_000_000 ||
    !Number.isFinite(tripDistanceMiles) || tripDistanceMiles < 0 ||
    !Number.isFinite(tripDurationMinutes) || tripDurationMinutes < 0 ||
    !Number.isFinite(pickupRatePerMile) || pickupRatePerMile < 0 || pickupRatePerMile > 100
  ) {
    fail(502, "route_estimate_invalid_response", "The pickup route is unavailable.");
  }
  const routeDistanceMiles = distanceMeters / 1609.344;
  const recordedPickupMiles = Number(bookingRow.pickup_distance_miles);
  const feeMiles = Number.isFinite(recordedPickupMiles) && recordedPickupMiles > 0
    ? Math.min(recordedPickupMiles, 500)
    : Math.min(routeDistanceMiles, 500);
  const computedPickupFeeCents = Math.min(100_000, Math.max(0, Math.round(feeMiles * pickupRatePerMile * 100)));
  const storedPickupFeeCents = Number(bookingRow.pickup_fee_cents);
  const pickupFeeApproved = typeof bookingRow.pickup_fee_approved_at === "string" && bookingRow.pickup_fee_approved_at.length > 0;
  const pickupFeeCents = pickupFeeApproved && Number.isSafeInteger(storedPickupFeeCents) && storedPickupFeeCents > 0
    ? Math.min(100_000, storedPickupFeeCents)
    : computedPickupFeeCents;
  const bookingFeeCents = await currentBookingFeeCents(env);
  let offer;
  try {
    offer = {
      currency,
      ...calculateDriverOfferPay({
        fareTotalCents: fareCents,
        bookingFeeCents,
        pickupFeeCents,
        pickupFeeApproved,
        pickupDistanceMiles: routeDistanceMiles,
        pickupDurationMinutes: durationSeconds / 60,
        tripDistanceMiles,
        tripDurationMinutes,
      }),
    };
  } catch {
    fail(502, "route_estimate_invalid_response", "The pickup route is unavailable.");
  }
  return { route: { distanceMeters, durationSeconds, geometry }, offer };
}

async function submitRideRating(request, env, user, bookingId) {
  await requireCustomer(user, env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (Object.hasOwn(body, "comment") && body.comment !== null && typeof body.comment !== "string") {
    fail(400, "invalid_ride_rating", "Choose one to five stars and an optional comment of up to 1,000 characters.");
  }
  const comment = typeof body.comment === "string" ? body.comment.replace(/\r\n?/g, "\n").trim() : null;
  if (Object.keys(body).some((key) => !["stars", "comment"].includes(key)) || !Number.isInteger(body.stars) || body.stars < 1 || body.stars > 5 ||
    (comment !== null && (comment.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(comment)))) {
    fail(400, "invalid_ride_rating", "Choose one to five stars and an optional comment of up to 1,000 characters.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/submit_ride_feedback", {
    method: "POST", accessToken: user.token,
    body: { p_booking_id: bookingId, p_stars: body.stars, p_comment: comment || null },
  });
  if (!isPlainObject(result?.rating) || result.rating.stars !== body.stars || !Number.isFinite(Date.parse(result.rating.createdAt))) {
    fail(502, "rating_invalid_response", "The ride rating could not be confirmed.");
  }
  return { rating: { stars: result.rating.stars, createdAt: result.rating.createdAt } };
}

async function driverRiderRating(request, env, user, bookingId) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  let body;
  if (request.method === "POST") {
    body = await readJson(request);
    if (Object.hasOwn(body, "comment") && body.comment !== null && typeof body.comment !== "string") {
      fail(400, "invalid_ride_rating", "Choose one to five stars and an optional comment of up to 1,000 characters.");
    }
    const comment = typeof body.comment === "string" ? body.comment.replace(/\r\n?/g, "\n").trim() : null;
    if (Object.keys(body).some((key) => !["rating", "comment"].includes(key)) ||
      !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5 ||
      (comment !== null && (comment.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(comment)))) {
      fail(400, "invalid_ride_rating", "Choose one to five stars and an optional comment of up to 1,000 characters.");
    }
    body = { p_booking_id: bookingId, p_stars: body.rating, p_comment: comment || null };
  }
  const result = await supabaseRequest(env, `/rest/v1/rpc/${body ? "submit_driver_rider_rating" : "get_driver_rider_rating"}`, {
    method: "POST", accessToken: user.token, body: body || { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || !(result.rating === null && !body ||
    isPlainObject(result.rating) && Number.isInteger(result.rating.stars) && result.rating.stars >= 1 &&
      result.rating.stars <= 5 && (!body || result.rating.stars === body.p_stars) &&
      Number.isFinite(Date.parse(result.rating.createdAt)))) {
    fail(502, "rating_invalid_response", "The ride rating could not be confirmed.");
  }
  return { rating: result.rating === null ? null : { stars: result.rating.stars, createdAt: result.rating.createdAt } };
}

async function blockRideParticipant(request, env, user, bookingId) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).length) fail(400, "invalid_ride_block", "The block request is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/block_ride_participant", {
    method: "POST", accessToken: user.token, body: { p_booking_id: bookingId },
  });
  if (result?.blocked !== true) fail(502, "block_invalid_response", "The block could not be confirmed.");
  return { blocked: true };
}

async function getDriverFeedback(request, env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const params = new URL(request.url).searchParams;
  const allowedParams = new Set(["cursorCreatedAt", "cursorBookingId"]);
  if ([...params.keys()].some((key) => !allowedParams.has(key)) ||
    [...allowedParams].some((key) => params.getAll(key).length > 1)) {
    fail(400, "invalid_feedback_cursor", "The feedback list position is invalid.");
  }
  const cursorCreatedAt = params.get("cursorCreatedAt");
  const cursorBookingId = params.get("cursorBookingId");
  const hasCreatedAt = cursorCreatedAt !== null;
  const hasBookingId = cursorBookingId !== null;
  const before = hasCreatedAt && cursorCreatedAt.length <= 64 ? new Date(cursorCreatedAt) : null;
  if (hasCreatedAt !== hasBookingId || (hasCreatedAt && (
    !before || !Number.isFinite(before.getTime()) || !validUuid(cursorBookingId)
  ))) {
    fail(400, "invalid_feedback_cursor", "The feedback list position is invalid.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_driver_feedback", {
    method: "POST", accessToken: user.token,
    body: {
      p_limit: 50,
      p_before_created_at: before?.toISOString() || null,
      p_before_booking_id: hasBookingId ? cursorBookingId : null,
    },
  });
  const nextCursor = result?.nextCursor;
  if (!isPlainObject(result) || !Array.isArray(result.feedback) || result.feedback.length > 50 ||
    !(nextCursor === null || (isPlainObject(nextCursor) && typeof nextCursor.createdAt === "string" &&
      nextCursor.createdAt.length <= 64 && Number.isFinite(Date.parse(nextCursor.createdAt)) && validUuid(nextCursor.bookingId)))) {
    fail(502, "feedback_invalid_response", "Driver feedback could not be loaded.");
  }
  const feedback = result.feedback.map((item) => {
    if (!isPlainObject(item) || !validUuid(item.bookingId) || !Number.isInteger(item.stars) || item.stars < 1 || item.stars > 5 ||
      !(item.comment === null || (typeof item.comment === "string" && item.comment.length <= 1000)) ||
      typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt))) {
      fail(502, "feedback_invalid_response", "Driver feedback could not be loaded.");
    }
    return { bookingId: item.bookingId, stars: item.stars, comment: item.comment, createdAt: item.createdAt };
  });
  return {
    feedback,
    nextCursor: nextCursor === null ? null : {
      createdAt: new Date(nextCursor.createdAt).toISOString(),
      bookingId: nextCursor.bookingId,
    },
  };
}

function normalizePaymentPreparation(result, bookingId) {
  if (!isPlainObject(result) || !validUuid(result.payment_attempt_id) ||
    !["pending", "authorized", "capture_pending", "capture_failed", "authorization_failed", "authorization_expired", "paid", "failed", "expired", "partially_refunded", "refunded"].includes(result.payment_status) ||
    !Number.isSafeInteger(result.amount_cents) || result.amount_cents < 1 || result.amount_cents > 500_000 ||
    result.currency !== "usd" || !["pending", "assigned"].includes(result.booking_status) ||
    (result.payment_intent_id !== null && (typeof result.payment_intent_id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(result.payment_intent_id))) ||
    !Array.isArray(result.stale_payments) || result.stale_payments.length > 20) {
    fail(502, "payment_invalid_response", "The payment service returned invalid ride authorization details.");
  }
  return { ...result, booking_id: bookingId };
}

async function requireSoloReadiness(env) {
  if (!liveRides(env)) return;
  const ready = await supabaseRequest(env, "/rest/v1/rpc/solo_payment_ready", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: {},
  });
  if (ready !== true) fail(503, "solo_service_closed", "Ride requests are closed.");
}

async function createBookingPaymentIntent(env, user, bookingId, request, savedPaymentMethodId = null) {
  requireBookingRequestsEnabled(env);
  await requireSoloReadiness(env);
  requireStripeKey(env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  let savedCard = null;
  if (savedPaymentMethodId !== null) {
    if (!validUuid(savedPaymentMethodId)) fail(400, "invalid_payment_method_id", "The saved card ID is invalid.");
    savedCard = await supabaseRequest(env, "/rest/v1/rpc/get_saved_ride_card", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_user_id: user.id, p_method_id: savedPaymentMethodId },
    });
    if (!isPlainObject(savedCard) || !/^cus_[A-Za-z0-9]+$/.test(savedCard.customerId) ||
      !/^pm_[A-Za-z0-9]+$/.test(savedCard.paymentMethodId)) {
      fail(404, "saved_card_unavailable", "This saved card is unavailable or expired.");
    }
  }
  const raw = await supabaseRequest(env, "/rest/v1/rpc/prepare_booking_payment_intent", {
    method: "POST", accessToken: user.token, body: { p_booking_id: bookingId },
  });
  const prepared = normalizePaymentPreparation(raw, bookingId);
  await closeStaleBookingPayments(env, bookingId, prepared.stale_payments);
  if (!["pending", "failed", "authorization_failed", "authorization_expired"].includes(prepared.payment_status)) {
    fail(409, "payment_already_processed", "This ride payment is already processing. Refresh your rides to check its status.");
  }
  let ride = null;
  if (!prepared.payment_intent_id) {
    // Send the product description, account ID, email, and rider IP with the
    // payment so Stripe Radar and dispute deflection can match the purchase.
    const rideQuery = new URLSearchParams({
      select: "pickup_label,destination_label,pickup_at",
      id: `eq.${bookingId}`,
      limit: "1",
    });
    const rideRows = await supabaseRequest(env, `/rest/v1/bookings?${rideQuery}`, { accessToken: user.token });
    if (!Array.isArray(rideRows) || !isPlainObject(rideRows[0])) {
      fail(409, "ride_unavailable", "This ride request is no longer available.");
    }
    ride = rideRows[0];
  }
  const pickupLabel = typeof ride?.pickup_label === "string" ? ride.pickup_label.trim() : "";
  const destinationLabel = typeof ride?.destination_label === "string" ? ride.destination_label.trim() : "";
  const description = ride
    ? `Steadlane ride: ${pickupLabel || "Pickup"} to ${destinationLabel || "Destination"}`
    : null;
  let payment;
  try {
    payment = prepared.payment_intent_id
      ? await retrieveStripeRidePaymentIntent(env, prepared.payment_intent_id, prepared.amount_cents, savedCard)
      : await createStripeRidePaymentIntent(env, {
        paymentAttemptId: prepared.payment_attempt_id,
        bookingId,
        amountCents: prepared.amount_cents,
        receiptEmail: user.email,
        savedCard,
        accountId: user.id,
        riderIp: request?.headers?.get("cf-connecting-ip")?.trim() || null,
        description,
        pickupAt: typeof ride?.pickup_at === "string" ? ride.pickup_at : null,
      });
  } catch (cause) {
    if (!prepared.payment_intent_id) {
      await supabaseRequest(env, "/rest/v1/rpc/fail_booking_payment_intent_creation", {
        method: "POST", secretKey: requireSupabaseSecretKey(env),
        body: { p_payment_attempt_id: prepared.payment_attempt_id },
      });
    }
    const detail = typeof cause?.stripeDetail === "string" && cause.stripeDetail ? ` (${cause.stripeDetail})` : "";
    console.error("prepare_payment_intent_failed", cause?.message || String(cause), detail);
    fail(502, "stripe_unavailable", "Card authorization could not be prepared. Try again shortly.");
  }
  if (!prepared.payment_intent_id) {
    try {
      const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_booking_payment_intent", {
        method: "POST", secretKey: requireSupabaseSecretKey(env),
        body: { p_payment_attempt_id: prepared.payment_attempt_id, p_booking_id: bookingId, p_payment_intent_id: payment.paymentIntentId },
      });
      if (!isPlainObject(recorded) || recorded.recorded !== true) throw new Error("Payment intent was not recorded.");
    } catch {
      try { await cancelStripePaymentIntent(env, payment.paymentIntentId); } catch { /* Stripe webhook reconciliation remains authoritative. */ }
      fail(502, "payment_storage_unavailable", "The ride authorization could not be saved. Refresh the ride before trying again.");
    }
  }
  if (savedCard && payment.status === "requires_confirmation") {
    try {
      payment = await confirmSavedStripeRidePayment(env, {
        paymentIntentId: payment.paymentIntentId, amountCents: prepared.amount_cents, savedCard,
      });
    } catch (cause) {
      failProvider("confirm_saved_card_failed", cause, "card_confirmation_failed",
        "The saved card could not be authorized. Refresh the ride and try another card if needed.");
    }
  }
  return { payment: {
    ...(savedCard ? { savedPaymentMethodSelected: true, status: payment.status } : {}),
    paymentIntentId: payment.paymentIntentId,
    clientSecret: payment.clientSecret,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY.trim(),
    amountCents: payment.amountCents,
    currency: "usd",
    testMode: !liveRides(env),
  } };
}

async function getDriverConnectAccount(env, user) {
  requireFeatureEnabled(env, "STRIPE_TIPS_ENABLED", "tips_not_enabled", "Driver tips are not available yet.");
  requireStripeKey(env);
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_my_stripe_connect_account", {
    method: "POST", accessToken: user.token, body: {},
  });
  if (!isPlainObject(result) || typeof result.connected !== "boolean" || typeof result.detailsSubmitted !== "boolean" ||
    typeof result.payoutsEnabled !== "boolean" || typeof result.transfersActive !== "boolean") {
    fail(502, "connect_invalid_response", "The driver payout setup status is unavailable.");
  }
  return { account: {
    connected: result.connected,
    detailsSubmitted: result.detailsSubmitted,
    payoutsEnabled: result.payoutsEnabled,
    transfersActive: result.transfersActive,
  } };
}

async function createDriverConnectOnboarding(request, env, user) {
  requireFeatureEnabled(env, "STRIPE_TIPS_ENABLED", "tips_not_enabled", "Driver tips are not available yet.");
  requireStripeKey(env);
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 0) fail(400, "invalid_connect_request", "The payout setup request is invalid.");
  let account = await supabaseRequest(env, "/rest/v1/rpc/get_my_stripe_connect_account", {
    method: "POST", accessToken: user.token, body: {},
  });
  if (!isPlainObject(account)) fail(502, "connect_invalid_response", "The driver payout setup status is unavailable.");
  let accountId = typeof account.accountId === "string" ? account.accountId : null;
  if (!accountId) {
    const created = await createStripeConnectAccount(env, { driverId: user.id, email: user.email });
    const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_driver_stripe_connect_account", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_driver_id: user.id, p_account_id: created.accountId },
    });
    if (!isPlainObject(recorded) || recorded.recorded !== true) fail(502, "connect_storage_unavailable", "The driver payout setup could not be saved.");
    accountId = created.accountId;
  }
  const origin = new URL(request.url).origin;
  let onboarding;
  try {
    onboarding = await createStripeConnectOnboardingLink(env, {
      accountId,
      refreshUrl: `${origin}/?connect=refresh`,
      returnUrl: `${origin}/?connect=return`,
    });
  } catch {
    fail(502, "stripe_connect_unavailable", "The test payout setup page could not be opened.");
  }
  return { onboarding };
}

async function extraTimeRecord(env, action, bookingId, passengerId = null, intent = null, amount = null) {
  return supabaseRequest(env, "/rest/v1/rpc/extra_time_payment", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_action: action, p_booking: bookingId, p_passenger: passengerId, p_intent: intent, p_amount: amount },
  });
}

async function openExtraTimePayment(request, env, bookingId) {
  requireStripeKey(env);
  const user = await requireUser(request, env);
  if (!validUuid(bookingId) || Object.keys(await readJson(request)).length) {
    fail(400, "invalid_extra_time", "The final balance is calculated by Steadlane.");
  }
  const due = await extraTimeRecord(env, "read", bookingId, user.id);
  if (!due?.amountCents) fail(409, "no_balance", "No extra time payment is available. Refresh your ride.");
  let intent;
  try {
    intent = await extraTimeIntent(env, bookingId, due.amountCents, due.intent);
  } catch {
    fail(502, "stripe_unavailable", "Unable to verify the extra time payment. Refresh your ride.");
  }
  const bound = await extraTimeRecord(env, "bind", bookingId, user.id, intent.id, due.amountCents);
  if (bound?.intent !== intent.id || bound.amountCents !== intent.amount) {
    fail(409, "balance_changed", "Refresh the ride to verify the final balance.");
  }
  if (intent.status === "succeeded" && intent.amount_received === intent.amount) {
    await extraTimeRecord(env, "paid", bookingId, null, intent.id, intent.amount_received);
  }
  if (!["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status)) {
    fail(409, "check_balance", "Refresh your ride to check this payment before trying again.");
  }
  return { payment: {
    paymentIntentId: intent.id, clientSecret: intent.client_secret, amountCents: intent.amount,
    currency: "usd", testMode: !liveRides(env), publishableKey: env.STRIPE_PUBLISHABLE_KEY.trim(),
  } };
}

async function createTipPaymentIntent(env, user, bookingId, request) {
  requireTipCheckoutEnabled(env);
  requireStripeKey(env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 1 || !Number.isSafeInteger(body.amountCents) || body.amountCents < 50 || body.amountCents > 10_000) {
    fail(400, "invalid_tip", "Choose a tip from $0.50 to $100.00 during or after a completed ride.");
  }
  const prepared = await supabaseRequest(env, "/rest/v1/rpc/prepare_booking_tip_payment", {
    method: "POST", accessToken: user.token,
    body: { p_booking_id: bookingId, p_amount_cents: body.amountCents },
  });
  if (!isPlainObject(prepared) || !validUuid(prepared.tipId) || !validUuid(prepared.paymentAttemptId) ||
    prepared.amountCents !== body.amountCents || prepared.currency !== "usd" ||
    !(prepared.paymentIntentId === null || (typeof prepared.paymentIntentId === "string" && /^pi_[A-Za-z0-9]+$/.test(prepared.paymentIntentId)))) {
    fail(502, "tip_invalid_response", "The tip payment could not be prepared.");
  }
  if (prepared.status !== "pending") {
    fail(409, "tip_already_processed", "This tip is already being processed. Refresh the ride to check its status.");
  }
  let payment;
  try {
    payment = prepared.paymentIntentId
      ? await retrieveStripeTipPaymentIntent(env, prepared.paymentIntentId, prepared.amountCents)
      : await createStripeTipPaymentIntent(env, {
        tipId: prepared.tipId,
        paymentAttemptId: prepared.paymentAttemptId,
        bookingId,
        amountCents: prepared.amountCents,
        receiptEmail: user.email,
        accountId: user.id,
        riderIp: request?.headers?.get("cf-connecting-ip")?.trim() || null,
      });
  } catch {
    fail(502, "stripe_unavailable", "The test-mode tip payment could not be prepared.");
  }
  if (!prepared.paymentIntentId) {
    const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_ride_tip_payment_intent", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_tip_id: prepared.tipId, p_attempt_id: prepared.paymentAttemptId, p_payment_intent_id: payment.paymentIntentId },
    });
    if (!isPlainObject(recorded) || recorded.recorded !== true) fail(502, "tip_storage_unavailable", "The test tip payment could not be saved.");
  }
  return { payment: {
    paymentIntentId: payment.paymentIntentId,
    clientSecret: payment.clientSecret,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY.trim(),
    amountCents: payment.amountCents,
    currency: "usd",
    testMode: !liveRides(env),
    tipId: prepared.tipId,
  } };
}

async function getBookingTip(env, user, bookingId) {
  requireFeatureEnabled(env, "STRIPE_TIPS_ENABLED", "tips_not_enabled", "Tips are not available yet.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_booking_tip", {
    method: "POST", accessToken: user.token, body: { p_booking_id: bookingId },
  });
  const tip = result?.tip;
  if (tip === null) return { tip: null };
  if (!isPlainObject(tip) || !Number.isSafeInteger(tip.amountCents) || tip.amountCents < 50 || tip.amountCents > 10_000 ||
    !["pending", "transfer_pending", "transferred", "failed", "refunded", "reconciliation_required"].includes(tip.status) ||
    typeof tip.createdAt !== "string" || !Number.isFinite(Date.parse(tip.createdAt))) {
    fail(502, "tip_invalid_response", "The tip status could not be loaded.");
  }
  return { tip: { amountCents: tip.amountCents, status: tip.status, createdAt: tip.createdAt, currency: "USD" } };
}

function normalizeSupportConversationPayload(payload, { includeUser = false } = {}) {
  const conversation = payload?.conversation;
  if (!isPlainObject(conversation) || !validUuid(conversation.id) || !SUPPORT_CONVERSATION_STATUSES.has(conversation.status) ||
    !(conversation.bookingId === null || validUuid(conversation.bookingId)) ||
    typeof conversation.updatedAt !== "string" || !Number.isFinite(Date.parse(conversation.updatedAt)) ||
    (conversation.createdAt !== undefined && (typeof conversation.createdAt !== "string" || !Number.isFinite(Date.parse(conversation.createdAt)))) ||
    !Array.isArray(conversation.messages) || conversation.messages.length > 200) {
    fail(502, "support_invalid_response", "The support conversation returned invalid details.");
  }
  const messages = conversation.messages.map((message) => {
    if (!isPlainObject(message) || !validUuid(message.id) || !["user", "assistant", "owner"].includes(message.role) ||
      typeof message.content !== "string" || message.content.length > 4000 || typeof message.createdAt !== "string" || !Number.isFinite(Date.parse(message.createdAt))) {
      fail(502, "support_invalid_response", "The support conversation returned invalid messages.");
    }
    return { id: message.id, sender: message.role, message: message.content, createdAt: message.createdAt };
  });
  const normalized = {
    id: conversation.id,
    status: conversation.status,
    bookingId: conversation.bookingId,
    createdAt: conversation.createdAt || null,
    updatedAt: conversation.updatedAt,
    escalated: conversation.status === "escalated",
    messages,
  };
  if (includeUser) {
    if (!isPlainObject(conversation.user) || !validUuid(conversation.user.id) ||
      !(conversation.user.fullName === null || typeof conversation.user.fullName === "string") ||
      !(conversation.user.email === null || typeof conversation.user.email === "string")) {
      fail(502, "support_invalid_response", "The support conversation returned invalid account details.");
    }
    normalized.user = conversation.user;
  }
  return normalized;
}

function emergencySupportText(message) {
  return /\b(911|emergency|immediate danger|injur(?:y|ed)|assault|threat|weapon|crash|collision|violence|unsafe right now)\b/i.test(message);
}

function safetySupportText(message) {
  return /\b(safety|unsafe|not safe|don't feel safe|do not feel safe|harass(?:ment|ed)?|assault|threat|weapon|injur(?:y|ed)|crash|collision|violence)\b/i.test(message);
}

function uncertainSupportText(message) {
  return /\b(not sure|unsure|uncertain|unclear|don't know|do not know|can't tell|cannot tell|maybe|might be|possibly|potentially|worried|concerned|afraid|scared)\b/i.test(message);
}

function explicitHumanSupportRequest(message) {
  return /\b(human|real person|owner|support team|talk to someone|speak to someone|escalat(?:e|ion)|review this)\b/i.test(message);
}

function safeSupportReply(result) {
  const value = typeof result === "string" ? result : result?.response;
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return normalized.length > 0 && normalized.length <= 2000 ? normalized : null;
}

function escapeSupportEmailHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function buildSupportAlertEmail(conversationId) {
  const reference = escapeSupportEmailHtml(conversationId);
  const link = escapeSupportEmailHtml(new URL(`?supportReview=${encodeURIComponent(conversationId)}`, CANONICAL_PUBLIC_ROOT).toString());
  return {
    from: SUPPORT_ALERT_FROM,
    subject: "Steadlane support conversation needs review",
    text: [
      "Steadlane support review",
      "A support conversation needs owner review.",
      `Conversation reference: ${conversationId}`,
      `Open the authenticated Steadlane app: ${new URL(`?supportReview=${encodeURIComponent(conversationId)}`, CANONICAL_PUBLIC_ROOT).toString()}`,
      "Sign in with an authorized owner account to review the conversation.",
    ].join("\n\n"),
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f3f6f4;color:#1b302a;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6f4;padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #c5d1cb;">
          <tr><td style="padding:28px 32px 12px;border-bottom:3px solid #123d38;">
            <p style="margin:0;color:#123d38;font-size:13px;font-weight:700;letter-spacing:2px;">STEADLANE</p>
          </td></tr>
          <tr><td style="padding:28px 32px 32px;">
            <p style="margin:0 0 12px;color:#526760;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Support review</p>
            <h1 style="margin:0 0 16px;color:#1b302a;font-size:24px;line-height:1.25;font-weight:600;">A conversation needs your attention</h1>
            <p style="margin:0 0 24px;color:#33443c;font-size:16px;line-height:1.55;">A rider’s support conversation was escalated for owner review.</p>
            <p style="margin:0 0 6px;color:#526760;font-size:13px;">Conversation reference</p>
            <p style="margin:0 0 24px;color:#1b302a;font-family:monospace;font-size:15px;line-height:1.5;">${reference}</p>
            <p style="margin:0 0 22px;">
              <a href="${link}" style="display:inline-block;background:#123d38;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:13px 18px;">Open Steadlane support</a>
            </p>
            <p style="margin:0;color:#526760;font-size:13px;line-height:1.55;">Sign in with an authorized owner account to read and respond in the app.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
  };
}

async function recordSupportAlertAttempt(env, sourceMessageId, claimToken, outcome, providerStatus = null) {
  try {
    const result = await supabaseRequest(env, "/rest/v1/rpc/record_support_alert_attempt", {
      method: "POST",
      secretKey: requireSupabaseSecretKey(env),
      body: {
        p_source_message_id: sourceMessageId,
        p_claim_token: claimToken,
        p_outcome: outcome,
        p_provider_status: providerStatus,
      },
    });
    return result?.recorded === true && result.status === (outcome === "accepted" ? "accepted" : "failed");
  } catch {
    return false;
  }
}

async function sendSupportEscalationAlert(env, conversationId, sourceMessageId) {
  const settings = supportAlertSettings(env);
  if (!settings) return "not_configured";

  let claim;
  try {
    claim = await supabaseRequest(env, "/rest/v1/rpc/claim_support_alert", {
      method: "POST",
      secretKey: requireSupabaseSecretKey(env),
      body: { p_conversation_id: conversationId, p_source_message_id: sourceMessageId },
    });
  } catch {
    return "failed";
  }
  if (!isPlainObject(claim) || typeof claim.claimed !== "boolean" || typeof claim.status !== "string") return "unknown";
  if (!claim.claimed) {
    if (claim.status === "accepted") return "already_accepted";
    if (claim.status === "pending") return "pending";
    return "failed";
  }

  const expectedIdempotencyKey = `steadlane-support-escalation/${sourceMessageId}`;
  if (claim.status !== "sending" || !validUuid(claim.claimToken) || claim.idempotencyKey !== expectedIdempotencyKey) {
    return "unknown";
  }

  const email = buildSupportAlertEmail(conversationId);
  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${settings.apiKey}`,
        "content-type": "application/json",
        "idempotency-key": claim.idempotencyKey,
      },
      body: JSON.stringify({ ...email, to: [settings.recipient] }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    const recorded = await recordSupportAlertAttempt(env, sourceMessageId, claim.claimToken, "network_error");
    return recorded ? "failed" : "unknown";
  }

  if (response.status === 409) {
    let errorName = "";
    try {
      const providerError = await response.json();
      if (isPlainObject(providerError) && typeof providerError.name === "string") errorName = providerError.name;
    } catch {
      errorName = "";
    }
    if (errorName === "concurrent_idempotent_requests") return "pending";
  }

  if (!response.ok) {
    const recorded = await recordSupportAlertAttempt(env, sourceMessageId, claim.claimToken, "provider_error", response.status);
    return recorded ? "failed" : "unknown";
  }

  let providerResult = null;
  try {
    providerResult = await response.json();
  } catch {
    providerResult = null;
  }
  if (!isPlainObject(providerResult) || typeof providerResult.id !== "string" || providerResult.id.length < 1 || providerResult.id.length > 200) {
    const recorded = await recordSupportAlertAttempt(env, sourceMessageId, claim.claimToken, "provider_response_invalid", response.status);
    return recorded ? "failed" : "unknown";
  }
  const recorded = await recordSupportAlertAttempt(env, sourceMessageId, claim.claimToken, "accepted", response.status);
  return recorded ? "accepted" : "unknown";
}

async function sendSupportAssistantMessage(request, env, user) {
  requireSupportEnabled(env);
  await enforceRateLimit(request, env, "SUPPORT_RATE_LIMITER", "Support is not available yet.");
  const body = await readJson(request);
  if (Object.keys(body).some((key) => !["conversationId", "bookingId", "message", "messageId"].includes(key)) ||
    (body.conversationId !== undefined && !validUuid(body.conversationId)) ||
    (body.bookingId !== undefined && !validUuid(body.bookingId)) ||
    (body.messageId !== undefined && !validUuid(body.messageId)) ||
    typeof body.message !== "string" || body.message.trim().length < 1 || body.message.trim().length > 2000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body.message)) {
    fail(400, "invalid_support_message", "Write a support message of up to 2,000 characters.");
  }
  const clientMessageId = body.messageId || crypto.randomUUID();
  const saved = await supabaseRequest(env, "/rest/v1/rpc/submit_support_message", {
    method: "POST", accessToken: user.token,
    body: {
      p_conversation_id: body.conversationId || null,
      p_booking_id: body.bookingId || null,
      p_client_message_id: clientMessageId,
      p_message: body.message.trim(),
    },
  });
  const conversation = saved?.conversation;
  const userMessage = saved?.userMessage;
  if (!isPlainObject(conversation) || !validUuid(conversation.id) || !isPlainObject(userMessage) || !validUuid(userMessage.id)) {
    fail(502, "support_invalid_response", "The support message could not be saved.");
  }

  const emergency = emergencySupportText(body.message);
  const safetyReport = safetySupportText(body.message);
  const deterministicHumanReview = emergency || safetyReport || uncertainSupportText(body.message) || explicitHumanSupportRequest(body.message);
  let reply = "I’ve saved this message for Steadlane support review. If anyone is in immediate danger, call 911 now.";
  let escalated = deterministicHumanReview;
  if (!deterministicHumanReview && supportAssistantIsReady(env)) {
    try {
      const answer = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
        messages: [
          { role: "system", content: "You are Steadlane’s first-line ride support assistant. Give a short, practical next step. Never change rides, promise refunds or outcomes, contact drivers, request passwords or full payment details, or provide legal, medical, or emergency advice. For safety concerns tell the rider that a human review is required. If uncertain, say you are escalating to Steadlane support." },
          { role: "user", content: body.message.trim() },
        ],
        max_tokens: 256,
        temperature: 0.2,
      });
      const candidate = safeSupportReply(answer);
      if (candidate) {
        reply = candidate;
        escalated = /\b(escalat|human|support team|review)\b/i.test(candidate);
      } else {
        escalated = true;
      }
    } catch {
      // Persist the user message and fall back to a human-owned support queue.
      escalated = true;
    }
  }
  if (emergency) reply = "If anyone is in immediate danger, call 911 now. I’ve saved your message for Steadlane support review.";
  else if (safetyReport) reply = "I’ve saved your safety concern for Steadlane support review. If anyone is in immediate danger, call 911 now.";
  else if (deterministicHumanReview) reply = "I’ve saved your message for Steadlane support review. If anyone is in immediate danger, call 911 now.";

  const appended = await supabaseRequest(env, "/rest/v1/rpc/append_support_assistant_reply", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: {
      p_conversation_id: conversation.id,
      p_user_id: user.id,
      p_source_message_id: userMessage.id,
      p_content: reply,
      p_escalated: escalated || deterministicHumanReview,
    },
  });
  if (!isPlainObject(appended?.reply) || !validUuid(appended.reply.id) || typeof appended.reply.content !== "string" ||
    typeof appended.reply.requiresHumanReview !== "boolean") {
    fail(502, "support_invalid_response", "The support response could not be saved.");
  }
  const requiresHumanReview = appended.reply.requiresHumanReview;
  const alertDeliveryStatus = requiresHumanReview
    ? await sendSupportEscalationAlert(env, conversation.id, userMessage.id)
    : "not_required";
  return {
    conversationId: conversation.id,
    reply: appended.reply.content,
    escalated: requiresHumanReview,
    ticketId: conversation.id,
    emergency,
    alertDeliveryStatus,
  };
}

async function getSupportConversation(env, user, conversationId) {
  requireSupportEnabled(env);
  if (!validUuid(conversationId)) fail(400, "invalid_conversation_id", "The support conversation ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_support_conversation", {
    method: "POST", accessToken: user.token, body: { p_conversation_id: conversationId },
  });
  return { conversation: normalizeSupportConversationPayload(result) };
}

async function requireSupportAdmin(env, user) {
  const profile = await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) fail(403, "support_admin_required", "Support owner access is not enabled for this account.");
  return profile;
}

async function listAdminSupportConversations(request, env, user) {
  requireSupportEnabled(env);
  await requireSupportAdmin(env, user);
  const params = new URL(request.url).searchParams;
  const allowedParams = new Set(["status", "before", "beforeId"]);
  if ([...params.keys()].some((key) => !allowedParams.has(key)) ||
    [...allowedParams].some((key) => params.getAll(key).length > 1)) {
    fail(400, "invalid_support_query", "The support queue filter is invalid.");
  }
  const status = params.has("status") ? params.get("status") : "open";
  const before = params.get("before");
  const beforeId = params.get("beforeId");
  const hasBefore = before !== null;
  const hasBeforeId = beforeId !== null;
  const parsedBefore = hasBefore && before.length <= 64 ? new Date(before) : null;
  if (!new Set(["all", "open", "escalated", "resolved"]).has(status) ||
    hasBefore !== hasBeforeId || (hasBefore && (
      !parsedBefore || !Number.isFinite(parsedBefore.getTime()) || !validUuid(beforeId)
    ))) fail(400, "invalid_support_query", "The support queue filter is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/admin_list_support_conversations", {
    method: "POST", accessToken: user.token,
    body: {
      p_status: status,
      p_before: parsedBefore?.toISOString() || null,
      p_before_id: hasBeforeId ? beforeId : null,
      p_limit: 50,
    },
  });
  const nextCursor = result?.nextCursor;
  if (!isPlainObject(result) || !Array.isArray(result.conversations) || result.conversations.length > 50 ||
    !(nextCursor === null || (isPlainObject(nextCursor) && typeof nextCursor.updatedAt === "string" &&
      nextCursor.updatedAt.length <= 64 && Number.isFinite(Date.parse(nextCursor.updatedAt)) && validUuid(nextCursor.id)))) {
    fail(502, "support_invalid_response", "The support queue could not be loaded.");
  }
  const conversations = result.conversations.map((item) => {
    if (!isPlainObject(item) || !validUuid(item.id) || !SUPPORT_CONVERSATION_STATUSES.has(item.status) ||
      !(item.bookingId === null || validUuid(item.bookingId)) || !isPlainObject(item.user) || !validUuid(item.user.id) ||
      !(item.user.fullName === null || typeof item.user.fullName === "string") ||
      !(item.user.email === null || typeof item.user.email === "string") ||
      typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt)) ||
      typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt))) {
      fail(502, "support_invalid_response", "The support queue returned invalid items.");
    }
    return item;
  });
  return {
    conversations,
    nextCursor: nextCursor === null ? null : {
      updatedAt: new Date(nextCursor.updatedAt).toISOString(),
      id: nextCursor.id,
    },
  };
}

async function getAdminSupportConversation(env, user, conversationId) {
  requireSupportEnabled(env);
  await requireSupportAdmin(env, user);
  if (!validUuid(conversationId)) fail(400, "invalid_conversation_id", "The support conversation ID is invalid.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/admin_get_support_conversation", {
    method: "POST", accessToken: user.token, body: { p_conversation_id: conversationId },
  });
  return { conversation: normalizeSupportConversationPayload(result, { includeUser: true }) };
}

async function replyAdminSupportConversation(request, env, user, conversationId) {
  requireSupportEnabled(env);
  await requireSupportAdmin(env, user);
  if (!validUuid(conversationId)) fail(400, "invalid_conversation_id", "The support conversation ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 1 || typeof body.message !== "string" || body.message.trim().length < 1 || body.message.trim().length > 2000) {
    fail(400, "invalid_support_reply", "Write a reply of up to 2,000 characters.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/admin_reply_support_conversation", {
    method: "POST", accessToken: user.token, body: { p_conversation_id: conversationId, p_message: body.message.trim() },
  });
  const message = result?.reply;
  if (!isPlainObject(message) || !validUuid(message.id) || message.role !== "owner" || typeof message.content !== "string" ||
    message.content !== body.message.trim() || typeof message.createdAt !== "string" || !Number.isFinite(Date.parse(message.createdAt))) fail(502, "support_invalid_response", "The support reply could not be confirmed.");
  return { message: { id: message.id, sender: "owner", message: message.content, createdAt: message.createdAt } };
}

async function setAdminSupportConversationStatus(request, env, user, conversationId) {
  requireSupportEnabled(env);
  await requireSupportAdmin(env, user);
  if (!validUuid(conversationId)) fail(400, "invalid_conversation_id", "The support conversation ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 1 || !["open", "escalated", "resolved"].includes(body.status)) {
    fail(400, "invalid_support_status", "Choose open, escalated, or resolved.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/admin_set_support_conversation_status", {
    method: "POST", accessToken: user.token, body: { p_conversation_id: conversationId, p_status: body.status },
  });
  if (!isPlainObject(result?.conversation) || result.conversation.id !== conversationId || result.conversation.status !== body.status ||
    typeof result.conversation.updatedAt !== "string" || !Number.isFinite(Date.parse(result.conversation.updatedAt))) {
    fail(502, "support_invalid_response", "The support status could not be confirmed.");
  }
  return { conversation: result.conversation };
}

async function listAdminRideTipReconciliations(env, user) {
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Owner access is required to review tip transfers.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/admin_list_ride_tip_reconciliations", {
    method: "POST",
    accessToken: user.token,
    body: { p_limit: 50 },
  });
  const errors = new Set([
    "stripe_unavailable", "transfer_invalid_response", "storage_unavailable",
    "late_success_after_closed", "max_attempts", "retry_window_expired", "refund_requires_review",
  ]);
  if (!isPlainObject(result) || !Array.isArray(result.items) || result.items.length > 50) {
    fail(502, "tip_reconciliation_invalid_response", "The tip review queue could not be loaded.");
  }
  const items = result.items.map((item) => {
    if (!isPlainObject(item) || !validUuid(item.bookingId) || !validUuid(item.paymentAttemptId) ||
      !(item.paymentIntentId === null || (typeof item.paymentIntentId === "string" && /^pi_[A-Za-z0-9]+$/.test(item.paymentIntentId))) ||
      !(item.transferId === null || (typeof item.transferId === "string" && /^tr_[A-Za-z0-9]+$/.test(item.transferId))) ||
      !Number.isSafeInteger(item.amountCents) || item.amountCents < 50 || item.amountCents > 10_000 ||
      item.status !== "reconciliation_required" ||
      !(item.lastError === null || errors.has(item.lastError)) ||
      typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt))) {
      fail(502, "tip_reconciliation_invalid_response", "The tip review queue contains an invalid record.");
    }
    return {
      bookingId: item.bookingId,
      paymentAttemptId: item.paymentAttemptId,
      paymentIntentId: item.paymentIntentId,
      transferId: item.transferId,
      amountCents: item.amountCents,
      status: "reconciliation_required",
      lastError: item.lastError,
      updatedAt: new Date(item.updatedAt).toISOString(),
    };
  });
  return { items };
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

function googleMapsApiKey(env) {
  const key = typeof env?.GOOGLE_MAPS_API_KEY === "string" ? env.GOOGLE_MAPS_API_KEY.trim() : "";
  return key.length >= 20 ? key : "";
}

async function getGooglePlaceDetails(prefixedPlaceId, apiKey) {
  const googlePlaceId = prefixedPlaceId.slice(3);
  if (!googlePlaceId || !/^[A-Za-z0-9_-]{8,300}$/.test(googlePlaceId)) {
    fail(400, "invalid_place", "Choose an address returned by the address suggestions.");
  }
  const response = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(googlePlaceId)}`, {
    method: "GET", signal: AbortSignal.timeout(10000),
    headers: {
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "id,displayName,formattedAddress,location,addressComponents",
    },
  });
  if (!response.ok) {
    fail(502, "geocoding_unavailable", "The address lookup service is temporarily unavailable.");
  }
  const place = await response.json().catch(() => null);
  if (!place || typeof place !== "object") {
    fail(502, "geocoding_unavailable", "The address lookup service is temporarily unavailable.");
  }
  const latitude = Number(place?.location?.latitude);
  const longitude = Number(place?.location?.longitude);
  const displayName = typeof place?.displayName?.text === "string" ? place.displayName.text.trim() : "";
  const formattedAddress = typeof place?.formattedAddress === "string" ? place.formattedAddress.trim() : "";
  const label = displayName && formattedAddress && !formattedAddress.toLowerCase().startsWith(displayName.toLowerCase())
    ? `${displayName}, ${formattedAddress}`
    : formattedAddress || displayName;
  const components = Array.isArray(place?.addressComponents) ? place.addressComponents : [];
  const countryComponent = components.find((c) => Array.isArray(c?.types) && c.types.includes("country"));
  const stateComponent = components.find((c) => Array.isArray(c?.types) && c.types.includes("administrative_area_level_1"));
  const countryCode = typeof countryComponent?.shortText === "string" ? countryComponent.shortText.trim().toLowerCase() : "";
  const stateCode = typeof stateComponent?.shortText === "string" ? stateComponent.shortText.trim().toUpperCase() : "";
  if (!validCoordinate(latitude, longitude) || !label || label.length > MAX_LABEL_LENGTH) {
    fail(400, "invalid_place", "Choose an address returned by the address suggestions.");
  }
  return {
    label,
    latitude,
    longitude,
    placeId: prefixedPlaceId,
    requestedPlaceId: prefixedPlaceId,
    countryCode,
    stateCode,
    sourceName: "google_places",
    osmType: "",
    osmId: null,
    name: displayName.length <= MAX_LABEL_LENGTH ? displayName : "",
  };
}

async function getPlaceDetails(placeId, env) {
  if (typeof placeId !== "string" || !placeId.startsWith("gp_")) {
    fail(400, "invalid_place", "Choose an address returned by the address suggestions.");
  }
  const gKey = googleMapsApiKey(env);
  if (!gKey) fail(503, "maps_not_configured", "Address and map services are not configured yet.");
  return getGooglePlaceDetails(placeId, gKey);
}

async function drivingRoute(env, places, departureTime) {
  const key = googleMapsApiKey(env);
  if (!key) fail(503, "maps_not_configured", "Address and map services are not configured yet.");
  // Preserve the selected entrance for large venues. GPS fixes and saved
  // bookings still use coordinates, never client-supplied waypoint strings.
  const routePlaces = places.map(({ latitude, longitude, placeId, sourceName }) => ({
    latitude,
    longitude,
    placeId: sourceName === "google_places" && /^gp_[A-Za-z0-9_-]{8,300}$/.test(placeId) ? placeId.slice(3) : null,
  }));
  const points = routePlaces.map(({ latitude, longitude, placeId }) =>
    placeId ? { placeId } : { location: { latLng: { latitude, longitude } } },
  );
  const body = {
    origin: points[0], destination: points.at(-1),
    travelMode: "DRIVE", routingPreference: "TRAFFIC_AWARE", polylineEncoding: "GEO_JSON_LINESTRING",
  };
  if (points.length > 2) body.intermediates = points.slice(1, -1);
  if (Date.parse(departureTime) > Date.now() + 30000) body.departureTime = new Date(departureTime).toISOString();

  // All attempts share the original deadline. Never retry the enclosing quote or booking.
  const signal = AbortSignal.timeout(12000);
  async function compute(routeBody) {
    try {
      const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline",
        },
        body: JSON.stringify(routeBody),
      });
      return { status: response.status, payload: await response.json().catch(() => null) };
    } catch {
      fail(502, "maps_unavailable", "Google Routes could not be reached. Please try again.");
    }
  }

  async function computeWithRecovery(routeBody) {
    let result = await compute(routeBody);
    for (const [retry, delay] of [450, 1100].entries()) {
      const error = result.payload?.error;
      const detail = String(error?.message || "");
      if (result.status === 400 && routeBody.departureTime && /departure|timestamp/i.test(detail)) {
        delete routeBody.departureTime;
      } else if (result.status === 403 && error && !error.details?.some?.(item => item?.reason)
        && !/billing|payment|quota|disabled|not enabled|not been used|referrer|referer|ip address|blocked|api.key|not authorized|region|country|restriction|credential|forbidden|not allowed/i.test(detail)) {
        // A fresh request recovered intermittent denials on CVG trips. Keep the
        // scheduled traffic estimate on the first retry before trying standard driving.
        await new Promise(resolve => setTimeout(resolve, delay + Math.floor(Math.random() * 150)));
        if (retry === 1) {
          delete routeBody.departureTime;
          delete routeBody.routingPreference;
        }
      } else {
        break;
      }
      if (signal.aborted) break;
      result = await compute(routeBody);
    }
    return result;
  }

  let result = await computeWithRecovery(body);
  let route = result.status === 200 ? result.payload?.routes?.[0] : null;
  if (!route && result.status === 200 && routePlaces.some((place) => place.placeId)) {
    const coordinatePoint = ({ latitude, longitude }) => ({ location: { latLng: { latitude, longitude } } });
    const coordinateBody = {
      ...body,
      origin: coordinatePoint(routePlaces[0]),
      destination: coordinatePoint(routePlaces.at(-1)),
    };
    if (routePlaces.length > 2) coordinateBody.intermediates = routePlaces.slice(1, -1).map(coordinatePoint);
    result = await compute(coordinateBody);
    route = result.status === 200 ? result.payload?.routes?.[0] : null;
  }
  if (result.status !== 200 || !result.payload) {
    const reason = result.payload?.error?.details?.find?.(item => item?.reason)?.reason;
    const messages = new Map([
      ["API_KEY_SERVICE_BLOCKED", "The Steadlane key does not allow Google Routes."],
      ["SERVICE_DISABLED", "Google Routes is disabled for this project."],
      ["BILLING_DISABLED", "Google Routes billing is unavailable."],
      ["API_KEY_HTTP_REFERRER_BLOCKED", "Google Routes requires a server key."],
      ["API_KEY_IP_ADDRESS_BLOCKED", "Google Routes denied the routing server."],
    ]);
    const detail = String(result.payload?.error?.message || "");
    const explanation = [
      [/billing|payment/i, "Google Routes requires an active billing account."],
      [/not enabled|disabled|not been used/i, "Google Routes is disabled for this project."],
      [/referer|referrer/i, "Google Routes rejected the key’s website restriction."],
      [/ip address/i, "Google Routes denied the routing server."],
      [/blocked|api key|not authorized/i, "Google Routes rejected the key’s API permissions."],
      [/quota/i, "Google Routes is at its usage limit."],
      [/region|country/i, "Google Routes is unavailable in this region."],
    ].find(([pattern]) => pattern.test(detail))?.[1];
    const message = messages.get(reason) || explanation || ({

      400: "Google Routes rejected the trip parameters.",
      403: result.payload?.error ? "Google Routes denied access to driving directions." : "The routing service returned an access block before a Google API response.",
      429: "Google Routes is at its usage limit. Please try again later.",
    })[result.status] || "Google Routes is temporarily unavailable. Please try again.";
    if (result.status === 403 && result.payload?.error && !reason && !explanation &&
        !/not authorized|restriction|credential|forbidden|not allowed/i.test(detail)) {
      fail(502, "route_retryable", message);
    }
    fail(502, "maps_unavailable", message);
  }
  if (!route) return null;
  const time = /^\d+(?:\.\d+)?s$/.test(route.duration) ? Number(route.duration.slice(0, -1)) : NaN;
  if (!Number.isFinite(time) || !Number.isSafeInteger(route.distanceMeters)) {
    fail(502, "maps_invalid_response", "Google Maps returned an incomplete route.");
  }
  return { features: [{ geometry: route.polyline?.geoJsonLinestring, properties: { distance: route.distanceMeters, time } }] };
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
  const resolvedPlaces = await Promise.all(
    selectedPlaceIds.map((placeId) => getPlaceDetails(placeId, env)),
  );
  if (new Set(resolvedPlaces.map((place) => place.placeId)).size !== resolvedPlaces.length) {
    fail(400, "duplicate_address", "Choose a different pickup, stop, and destination for each route point.");
  }
  if (resolvedPlaces.some((place) => !isInsideServiceArea(place))) {
    fail(422, "outside_service_area", "Pickup, stops, and destination must be within Ohio, Kentucky, or Indiana.");
  }
  const routePlaces = resolvedPlaces;
  const routePayload = await drivingRoute(env, routePlaces, pickupAt);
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
  return finalizeRouteQuote(env, {
    user,
    pickup,
    destination,
    stops,
    routePayload,
    pickupAt,
    passengerCount,
    extraTimePolicy: body.extraTimePolicy,
    pricingSchedule,
  });
}

async function finalizeRouteQuote(env, {
  user,
  pickup,
  destination,
  stops,
  routePayload,
  pickupAt,
  passengerCount,
  extraTimePolicy,
  pricingSchedule,
}) {
  const rates = pricingSchedule.rates;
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
  const airportGeofences = [
    { lat: 39.0488, lon: -84.6678, radiusMiles: 2.5 }, // CVG
    { lat: 39.9024, lon: -84.2194, radiusMiles: 2.0 }, // DAY
    { lat: 38.1741, lon: -85.7365, radiusMiles: 2.5 }, // SDF
    { lat: 39.7173, lon: -86.2944, radiusMiles: 2.5 }, // IND
    { lat: 39.9980, lon: -82.8919, radiusMiles: 2.0 }, // CMH
    { lat: 38.0365, lon: -84.6059, radiusMiles: 1.8 }, // LEX
    { lat: 39.1033, lon: -84.4186, radiusMiles: 1.5 }, // LUK
    { lat: 39.4279, lon: -83.7921, radiusMiles: 2.0 }, // ILN
  ];
  const airportLabelPattern = /\b(international airport|regional airport|municipal airport|air park|cvg|sdf|dayton intl|john glenn|blue grass airport)\b/i;
  const airportTrip = [pickup, destination].some((point) => {
    if (!point) return false;
    if (typeof point.label === "string" && airportLabelPattern.test(point.label)) return true;
    const lat = Number(point.latitude);
    const lon = Number(point.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    return airportGeofences.some((a) => {
      const toRad = (deg) => (deg * Math.PI) / 180;
      const dLat = toRad(lat - a.lat);
      const dLon = toRad(lon - a.lon);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(lat)) * Math.sin(dLon / 2) ** 2;
      const meters = 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
      return meters <= a.radiusMiles * 1609.344;
    });
  });
  const appliedRates = airportTrip
    ? {
        ...rates,
        perMile: Math.max(Number(rates.perMile) || 0, 1.25),
        perMinute: Math.max(Number(rates.perMinute) || 0, 0.15),
      }
    : rates;
  let fare;
  try {
    fare = calculateFareBreakdown(
      { distanceMiles, durationMinutes, stopCount: stops.length },
      appliedRates,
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
      ...(extraTimePolicy === "v1" ? { extra_time_v1: true } : {}),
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

function savedBookingCoordinate(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return NaN;
}

function savedBookingPoint(entry) {
  if (!isPlainObject(entry)) return null;
  const label = typeof entry.label === "string" ? entry.label.trim() : "";
  const latitude = savedBookingCoordinate(entry.latitude);
  const longitude = savedBookingCoordinate(entry.longitude);
  if (!label || label.length > MAX_LABEL_LENGTH || !validCoordinate(latitude, longitude)) return null;
  return {
    label,
    latitude,
    longitude,
    placeId: typeof entry.place_id === "string" && entry.place_id ? entry.place_id : null,
  };
}

function savedBookingRoutePlaces(booking) {
  // Authenticated users can read route_geometry and stops snapshots, but not the
  // top-level pickup/destination coordinate columns. The polyline endpoints are
  // the saved pickup and destination.
  const geometry = normalizeRouteGeometry(booking.route_geometry);
  const start = geometry?.coordinates?.[0];
  const end = geometry?.coordinates?.at(-1);
  const pickup = savedBookingPoint({
    label: booking.pickup_label,
    latitude: start ? Number(start[1]) : NaN,
    longitude: start ? Number(start[0]) : NaN,
  });
  const destination = savedBookingPoint({
    label: booking.destination_label,
    latitude: end ? Number(end[1]) : NaN,
    longitude: end ? Number(end[0]) : NaN,
  });
  const rawStops = booking.stops === undefined || booking.stops === null ? [] : booking.stops;
  if (!pickup || !destination || !Array.isArray(rawStops) || rawStops.length > 3) return null;
  const stops = [];
  for (const stop of rawStops) {
    const point = savedBookingPoint(stop);
    if (!point) return null;
    stops.push(point);
  }
  return [pickup, ...stops, destination].map((point) => {
    const googlePlaceId = /^gp_[A-Za-z0-9_-]{8,300}$/.test(point.placeId || "") ? point.placeId : null;
    return {
      placeId: point.placeId,
      sourceName: googlePlaceId ? "google_places" : "saved_booking",
      latitude: point.latitude,
      longitude: point.longitude,
      label: point.label,
    };
  });
}

async function createRebookQuote(request, env, user, bookingId) {
  const body = await readJson(request);
  if (
    !isPlainObject(body) ||
    Object.keys(body).some((key) => !["pickupAt", "passengerCount", "extraTimePolicy"].includes(key)) ||
    (body.extraTimePolicy !== undefined && body.extraTimePolicy !== "v1")
  ) {
    fail(400, "invalid_rebook_request", "Check the ride details and try again.");
  }
  const pickupAt = validatePickupAt(body.pickupAt);
  const passengerCount = Number(body.passengerCount);
  if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 6) {
    fail(400, "invalid_passenger_count", "Choose between one and six passengers.");
  }
  const query = new URLSearchParams({
    select: "id,pickup_label,destination_label,stops,route_geometry",
    id: `eq.${bookingId}`,
    limit: "1",
  });
  const rows = await supabaseRequest(env, `/rest/v1/bookings?${query}`, { accessToken: user.token });
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (!isPlainObject(booking) || booking.id !== bookingId) {
    fail(404, "booking_not_found", "That ride could not be found.");
  }
  const metadata = await supabaseRequest(env, "/rest/v1/rpc/get_booking_dispatch_metadata", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_ids: [bookingId] },
  });
  if (!isPlainObject(metadata) || !Array.isArray(metadata.metadata)) {
    fail(502, "booking_invalid_response", "That ride could not be checked.");
  }
  const ownEntry = metadata.metadata.find((item) => isPlainObject(item) && item.bookingId === bookingId);
  if (ownEntry?.isOwnRequest !== true) {
    fail(404, "booking_not_found", "That ride could not be found.");
  }
  const routePlaces = savedBookingRoutePlaces(booking);
  if (!routePlaces) {
    fail(422, "saved_ride_unavailable", "This ride's saved route is incomplete. Choose the addresses again.");
  }
  const pricingSchedule = await getPricingSchedule(env);
  const routePayload = await drivingRoute(env, routePlaces, pickupAt);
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
  return finalizeRouteQuote(env, {
    user,
    pickup,
    destination,
    stops,
    routePayload,
    pickupAt,
    passengerCount,
    extraTimePolicy: body.extraTimePolicy,
    pricingSchedule,
  });
}

async function searchGooglePlacesAutocomplete(query, apiKey) {
  const response = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
    },
    body: JSON.stringify({
      input: query,
      languageCode: "en",
      includedRegionCodes: ["us"],
      locationRestriction: {
        rectangle: {
          low: {
            latitude: ADDRESS_SEARCH_AREA.southLatitude,
            longitude: ADDRESS_SEARCH_AREA.westLongitude,
          },
          high: {
            latitude: ADDRESS_SEARCH_AREA.northLatitude,
            longitude: ADDRESS_SEARCH_AREA.eastLongitude,
          },
        },
      },
    }),
  });
  if (!response.ok) throw new Error("Places unavailable");
  const data = await response.json();
  const raw = Array.isArray(data?.suggestions) ? data.suggestions : [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const prediction = item?.placePrediction;
    const rawId = prediction?.placeId;
    if (typeof rawId !== "string" || !/^[A-Za-z0-9_-]{8,300}$/.test(rawId)) continue;
    const placeId = `gp_${rawId}`;
    if (seen.has(placeId)) continue;
    const mainText = typeof prediction?.structuredFormat?.mainText?.text === "string"
      ? prediction.structuredFormat.mainText.text.trim()
      : "";
    const secondaryText = typeof prediction?.structuredFormat?.secondaryText?.text === "string"
      ? prediction.structuredFormat.secondaryText.text.trim()
      : "";
    const fullText = typeof prediction?.text?.text === "string" ? prediction.text.text.trim() : "";
    const label = fullText || [mainText, secondaryText].filter(Boolean).join(", ");
    if (!label || label.length > MAX_LABEL_LENGTH) continue;
    const stateCode = detectUsStateInAddressLabel(fullText) ||
      detectUsStateInAddressLabel(secondaryText) ||
      detectUsStateInAddressLabel(mainText);
    if (stateCode && !SERVICE_STATE_CODES.has(stateCode)) continue;
    seen.add(placeId);
    out.push({ placeId, label });
  }
  return out;
}

// Reads the state from the trailing address component only, so street or place
// names such as "Illinois Ave" in Cincinnati do not reject an in-area suggestion.
function detectUsStateInAddressLabel(value) {
  if (typeof value !== "string") return null;
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  while (parts.length) {
    const tail = parts.pop();
    const tokens = tail.split(/\s+/).filter(Boolean);
    while (tokens.length && (/^(?:usa|u\.s\.a\.?|united states(?: of america)?)$/i.test(tokens.at(-1)) || /^\d{5}(?:-\d{4})?$/.test(tokens.at(-1)))) {
      tokens.pop();
    }
    if (!tokens.length) continue;
    const last = tokens.at(-1);
    const lastClean = last.toLowerCase().replace(/\./g, "");
    if (/^[A-Z]{2}$/.test(last) && US_STATE_CODES.has(last)) return last;
    if (US_STATE_CODES_BY_NAME.has(lastClean)) return US_STATE_CODES_BY_NAME.get(lastClean);
    const joined = tokens.join(" ");
    if (/^[A-Z]{2}$/.test(joined)) return US_STATE_CODES.has(joined) ? joined : null;
    return US_STATE_CODES_BY_NAME.get(joined.toLowerCase().replace(/\./g, "")) || null;
  }
  return null;
}

function googlePlaceLabel(place) {
  const displayName = typeof place?.displayName?.text === "string" ? place.displayName.text.trim() : "";
  const formattedAddress = typeof place?.formattedAddress === "string" ? place.formattedAddress.trim() : "";
  return displayName && formattedAddress && !formattedAddress.toLowerCase().startsWith(displayName.toLowerCase())
    ? `${displayName}, ${formattedAddress}`
    : formattedAddress || displayName;
}

async function searchGooglePlacesText(query, apiKey) {
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    signal: AbortSignal.timeout(10000),
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents",
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: "en",
      regionCode: "US",
      locationRestriction: {
        rectangle: {
          low: {
            latitude: ADDRESS_SEARCH_AREA.southLatitude,
            longitude: ADDRESS_SEARCH_AREA.westLongitude,
          },
          high: {
            latitude: ADDRESS_SEARCH_AREA.northLatitude,
            longitude: ADDRESS_SEARCH_AREA.eastLongitude,
          },
        },
      },
      pageSize: 10,
    }),
  });
  if (!response.ok) throw new Error("Places unavailable");
  const data = await response.json().catch(() => null);
  const raw = Array.isArray(data?.places) ? data.places : [];
  const out = [];
  const seen = new Set();
  for (const place of raw) {
    const rawId = place?.id;
    if (typeof rawId !== "string" || !/^[A-Za-z0-9_-]{8,300}$/.test(rawId)) continue;
    const placeId = `gp_${rawId}`;
    if (seen.has(placeId)) continue;
    const latitude = Number(place?.location?.latitude);
    const longitude = Number(place?.location?.longitude);
    const label = googlePlaceLabel(place);
    if (!validCoordinate(latitude, longitude) || !label || label.length > MAX_LABEL_LENGTH) continue;
    const components = Array.isArray(place?.addressComponents) ? place.addressComponents : [];
    const countryComponent = components.find((c) => Array.isArray(c?.types) && c.types.includes("country"));
    const stateComponent = components.find((c) => Array.isArray(c?.types) && c.types.includes("administrative_area_level_1"));
    const countryCode = typeof countryComponent?.shortText === "string" ? countryComponent.shortText.trim().toLowerCase() : "";
    const stateCode = normalizeServiceStateCode({
      country_code: countryCode,
      state_code: typeof stateComponent?.shortText === "string" ? stateComponent.shortText : "",
      state: typeof stateComponent?.longText === "string" ? stateComponent.longText : "",
    });
    if (!isInsideServiceArea({ latitude, longitude, countryCode, stateCode })) continue;
    seen.add(placeId);
    out.push({ placeId, label, lat: latitude, lon: longitude });
  }
  return out.slice(0, 8);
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
  if (!(await consumeAddressBudget(env))) {
    fail(503, "address_search_limit", "Address search is busy right now. Try again later.");
  }
  const gKey = googleMapsApiKey(env);
  if (!gKey) fail(503, "maps_not_configured", "Address and map services are not configured yet.");
  try {
    return {
      suggestions: mode === "full"
        ? await searchGooglePlacesText(query, gKey)
        : await searchGooglePlacesAutocomplete(query, gKey),
    };
  } catch {
    fail(502, "maps_unavailable", "Google address search is unavailable. Please try again.");
  }
}

async function reverseAddressLookup(request, env) {
  const requestUrl = new URL(request.url);
  const latitude = Number(requestUrl.searchParams.get("lat"));
  const longitude = Number(requestUrl.searchParams.get("lon"));
  if (!validCoordinate(latitude, longitude)) {
    fail(400, "invalid_location", "A valid location is required.");
  }
  const gKey = googleMapsApiKey(env);
  if (!gKey) fail(503, "maps_not_configured", "Address and map services are not configured yet.");
  if (!(await consumeAddressBudget(env))) {
    fail(503, "address_search_limit", "Address search is busy right now. Try again later.");
  }
  const reverseUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  reverseUrl.searchParams.set("latlng", `${latitude.toFixed(6)},${longitude.toFixed(6)}`);
  reverseUrl.searchParams.set("language", "en");
  reverseUrl.searchParams.set("region", "us");
  reverseUrl.searchParams.set("key", gKey);
  let response;
  try {
    response = await fetch(reverseUrl, { signal: AbortSignal.timeout(12_000), cache: "no-store" });
  } catch {
    fail(502, "maps_unavailable", "The address or route service could not be reached.");
  }
  if (!response.ok) {
    if (response.status === 429) fail(503, "maps_busy", "The address or route service is busy. Try again shortly.");
    fail(502, "maps_unavailable", "The address or route service could not complete the request.");
  }
  const result = await response.json().catch(() => null);
  if (!result || typeof result !== "object") {
    fail(502, "maps_invalid_response", "The address or route service returned an invalid response.");
  }
  if (result.status === "OVER_QUERY_LIMIT") {
    fail(503, "maps_busy", "The address or route service is busy. Try again shortly.");
  }
  if (result.status !== "OK" && result.status !== "ZERO_RESULTS") {
    fail(502, "maps_unavailable", "The address or route service could not complete the request.");
  }
  const results = Array.isArray(result.results) ? result.results : [];
  for (const item of results) {
    const rawPlaceId = item?.place_id;
    const label = typeof item?.formatted_address === "string" ? item.formatted_address.trim() : "";
    const placeLatitude = Number(item?.geometry?.location?.lat);
    const placeLongitude = Number(item?.geometry?.location?.lng);
    const components = Array.isArray(item?.address_components) ? item.address_components : [];
    const countryComponent = components.find((c) => Array.isArray(c?.types) && c.types.includes("country"));
    const stateComponent = components.find((c) => Array.isArray(c?.types) && c.types.includes("administrative_area_level_1"));
    const countryCode = typeof countryComponent?.short_name === "string" ? countryComponent.short_name.trim().toLowerCase() : "";
    const stateCode = normalizeServiceStateCode({
      country_code: countryCode,
      state_code: typeof stateComponent?.short_name === "string" ? stateComponent.short_name : "",
      state: typeof stateComponent?.long_name === "string" ? stateComponent.long_name : "",
    });
    if (
      typeof rawPlaceId !== "string" || !/^[A-Za-z0-9_-]{8,300}$/.test(rawPlaceId) ||
      !label || label.length > MAX_LABEL_LENGTH ||
      !isInsideServiceArea({ latitude: placeLatitude, longitude: placeLongitude, countryCode, stateCode })
    ) continue;
    return {
      place: {
        placeId: `gp_${rawPlaceId}`,
        label,
        latitude: placeLatitude,
        longitude: placeLongitude,
      },
    };
  }
  fail(422, "outside_service_area", "Your current location is outside the Ohio, Kentucky, or Indiana service area.");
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
      (endTime !== "24:00" && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime)) ||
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
  if (value === "24:00:00" || value === "24:00") return "24:00";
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

async function driverOnline(request, user, env) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  let body = {};
  if (request.method === "PUT") {
    body = await readJson(request);
    if (Object.keys(body).some((key) => key !== "online") || typeof body.online !== "boolean") {
      fail(400, "invalid_driver_online", "Choose whether to go online or offline.");
    }
  }
  const result = await supabaseRequest(env, `/rest/v1/rpc/${request.method === "PUT" ? "set_driver_online" : "get_driver_online"}`, {
    method: "POST", accessToken: user.token, body: request.method === "PUT" ? { p_online: body.online } : {},
  });
  if (!isPlainObject(result) || typeof result.online !== "boolean") {
    fail(502, "driver_online_unavailable", "Driver availability could not be loaded.");
  }
  return { online: result.online };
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
    body.paymentMethod !== "card" ||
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

async function attachRideRatingStatus(env, user, rows) {
  const safeRows = rows.map((row) => ({ ...row, hasRated: false, myRatingStars: null }));
  if (!featureEnabled(env, "DRIVER_FEEDBACK_ENABLED") || rows.length === 0) return safeRows;
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_my_ride_feedback_status", {
    method: "POST", accessToken: user.token,
    body: { p_booking_ids: rows.map((row) => row.id).filter(validUuid) },
  });
  if (!isPlainObject(result) || !Array.isArray(result.ratings) || result.ratings.length > rows.length) {
    fail(502, "rating_status_invalid_response", "Ride rating status could not be loaded.");
  }
  const byId = new Map();
  for (const rating of result.ratings) {
    if (!isPlainObject(rating) || !validUuid(rating.bookingId) || typeof rating.hasRated !== "boolean" ||
      !(rating.myRatingStars === null || (Number.isInteger(rating.myRatingStars) && rating.myRatingStars >= 1 && rating.myRatingStars <= 5))) {
      fail(502, "rating_status_invalid_response", "Ride rating status could not be loaded.");
    }
    byId.set(rating.bookingId, { hasRated: rating.hasRated, myRatingStars: rating.myRatingStars });
  }
  return safeRows.map((row) => ({ ...row, ...(byId.get(row.id) || {}) }));
}

async function createBooking(request, env, user) {
  await requireCustomer(user, env);
  const body = await readJson(request);
  const hasRequestedDriver = Object.hasOwn(body, "requestedDriverId");
  if (
    Object.keys(body).some((key) => !["quoteId", "idempotencyKey", "paymentMethod", "requestedDriverId", "loyaltyBucksCents", "couponCode", "termsAccepted", "termsVersion", "boardingPinRequired", "boardingPin"].includes(key)) ||
    (Object.hasOwn(body, "boardingPinRequired") && typeof body.boardingPinRequired !== "boolean") ||
    (body.boardingPinRequired === true
      ? typeof body.boardingPin !== "string" || !/^\d{6}$/.test(body.boardingPin)
      : Object.hasOwn(body, "boardingPin")) ||
    !validUuid(body.quoteId) || !validUuid(body.idempotencyKey) ||
    (hasRequestedDriver && body.requestedDriverId !== null && !validUuid(body.requestedDriverId)) ||
    (validUuid(body.requestedDriverId) && body.requestedDriverId === user.id)
  ) {
    fail(400, "invalid_booking", "Check the ride request details and try again.");
  }
  if (body.termsAccepted !== true || body.termsVersion !== TERMS_VERSION) {
    fail(400, "terms_not_accepted", "Agree to the Service terms before requesting this ride.");
  }
  requirePaymentMethodEnabled(env, body.paymentMethod);
  if (body.paymentMethod === "card") requireStripeKey(env);
  const hasLoyaltyBucks = Object.hasOwn(body, "loyaltyBucksCents") && body.loyaltyBucksCents !== null;
  const hasCouponCode = Object.hasOwn(body, "couponCode") && body.couponCode !== null && body.couponCode !== "";
  if ((hasLoyaltyBucks && body.loyaltyBucksCents !== 0) || hasCouponCode) {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
  }
  let loyaltyBucksCents = 0;
  if (hasLoyaltyBucks) {
    if (!Number.isSafeInteger(body.loyaltyBucksCents) || body.loyaltyBucksCents < 0 || body.loyaltyBucksCents > 500000) {
      fail(400, "invalid_loyalty", "Check the Steadlane Bucks amount and try again.");
    }
    loyaltyBucksCents = body.loyaltyBucksCents;
  }
  let couponCode = null;
  if (hasCouponCode) {
    if (typeof body.couponCode !== "string") fail(400, "invalid_coupon_code", "Enter a valid coupon code.");
    couponCode = body.couponCode.trim().toUpperCase();
    if (!LOYALTY_COUPON_CODE_PATTERN.test(couponCode)) fail(400, "invalid_coupon_code", "Enter a valid coupon code.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/create_booking_with_dispatch", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_quote_id: body.quoteId,
      p_idempotency_key: body.idempotencyKey,
      p_payment_method: body.paymentMethod,
      p_requested_driver_id: body.requestedDriverId ?? null,
      p_loyalty_bucks_cents: loyaltyBucksCents,
      p_coupon_code: couponCode,
      ...(body.boardingPinRequired === true ? {
        p_boarding_pin_required: true,
        p_boarding_pin_token: await boardingPinToken(tripSafetySecret(env), body.boardingPin),
        p_boarding_pin_sealed: await sealBoardingPin(tripSafetySecret(env), user.id, body.boardingPin),
      } : {}),
    },
  });
  if (!isPlainObject(result?.booking) || !validUuid(result.booking.id)) {
    fail(502, "booking_invalid_response", "The booking service returned an invalid response.");
  }
  if (result.booking.status === "pending") {
    let recorded;
    try {
      recorded = await supabaseRequest(env, "/rest/v1/rpc/record_booking_terms_consent", {
        method: "POST",
        accessToken: user.token,
        body: {
          p_booking_id: result.booking.id,
          p_terms_version: body.termsVersion,
          p_ip: request.headers.get("cf-connecting-ip")?.trim().slice(0, 64) || null,
          p_email: typeof user.email === "string" ? user.email.trim().slice(0, 254) || null : null,
        },
      });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      fail(502, "terms_storage_unavailable", "The ride request details could not be saved. Try again.");
    }
    if (!isPlainObject(recorded) || recorded.recorded !== true) {
      fail(502, "terms_storage_unavailable", "The ride request details could not be saved. Try again.");
    }
  }
  if (result.booking.status === "cancelled" && result.booking.payment_method === "card") {
    await processPendingCardReleases(env, [result.booking.id]);
  } else if (result.booking.status === "pending" && ["cash", "wallet"].includes(result.booking.payment_method)) {
    // Card and direct-account rides become ready for drivers only after payment is authorized.
    // Cash rides need a verified backup card (checked in the database) and wallet funds are held now.
    await sendBookingPush(env, result.booking.id, "ride_requested", {
      fareCents: Number.isSafeInteger(result.booking.amount_due_cents) ? result.booking.amount_due_cents : result.booking.fare_total_cents,
      amountDueCents: result.booking.amount_due_cents,
      paymentMethod: result.booking.payment_method,
      bookingFeeCents: result.booking.fare_booking_fee_cents,
      currency: result.booking.currency,
      distanceMiles: result.booking.distance_miles,
      durationMinutes: result.booking.duration_minutes,
    });
  }
  let [booking] = await attachContacts(env, user, [result.booking]);
  [booking] = await attachDispatchMetadata(env, user, [booking]);
  return { booking };
}

function driverOfferBaseForBooking(row, bookingFeeCents) {
  const fareCents = Number(row?.fare_total_cents);
  const hasAmountDueCents = row?.amount_due_cents !== undefined && row?.amount_due_cents !== null;
  const payFareCents = hasAmountDueCents ? row.amount_due_cents : fareCents;
  const tripDistanceMiles = Number(row?.distance_miles);
  const tripDurationMinutes = Number(row?.duration_minutes);
  const currency = typeof row?.currency === "string" && /^[A-Za-z]{3}$/.test(row.currency)
    ? row.currency.toUpperCase()
    : null;
  if (
    !currency || !Number.isSafeInteger(fareCents) || fareCents < 0 || fareCents > 100_000_000 ||
    !Number.isSafeInteger(payFareCents) || payFareCents < 0 || payFareCents > 100_000_000 ||
    !Number.isSafeInteger(bookingFeeCents) || bookingFeeCents < 0 ||
    !Number.isFinite(tripDistanceMiles) || tripDistanceMiles < 0 || tripDistanceMiles > 5_000 ||
    !Number.isFinite(tripDurationMinutes) || tripDurationMinutes < 0 || tripDurationMinutes > 100_000
  ) return null;
  try {
    return {
      currency,
      ...calculateDriverOfferPay({
        fareTotalCents: payFareCents,
        bookingFeeCents,
        pickupFeeCents: 0,
        pickupFeeApproved: false,
        pickupDistanceMiles: 0,
        pickupDurationMinutes: 0,
        tripDistanceMiles,
        tripDurationMinutes,
      }),
    };
  } catch {
    return null;
  }
}

async function listBookings(request, env, user) {
  const profile = await getProfile(user, env);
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
  const bookings = await attachDirectPaymentStatus(env, user, await attachDispatchMetadata(env, user, await attachContacts(env, user, await attachRideRatingStatus(env, user, rows))));
  const bookingFeeCents = profile.role === "driver" ? await currentBookingFeeCents(env) : 0;
  const withOfferBase = profile.role === "driver"
    ? bookings.map((row) => ({ ...row, offerBase: driverOfferBaseForBooking(row, bookingFeeCents) }))
    : bookings;
  const serverTimeMs = Date.now();
  return { bookings: withOfferBase.map(row => row.extra_time_v1 ? { ...row, serverTimeMs } : row) };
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
    if (result.payment_method === "card") await processPendingCardReleases(env, [result.id]);
    else await releaseNonCardPayment(env, result.id, result.payment_method);
  }
  if (body.decision === "accept") {
    await sendBookingPush(env, result.id, "accepted");
  }
  const [bookingWithContact] = await attachContacts(env, user, [bookingResult]);
  const [bookingWithMetadata] = await attachDispatchMetadata(env, user, [bookingWithContact]);
  return { booking: bookingWithMetadata };
}

async function drainRideRefunds(env) {
  if (env.STRIPE_REFUNDS_ENABLED !== "true" || !stripePaymentsAreEnabled({ ...env, STRIPE_PAYMENTS_ENABLED: "true" })) return;
  const invoke = (name, body) => supabaseRequest(env, "/rest/v1/rpc/" + name, {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body,
  });
  for (let i = 0; i < 5; i++) {
    const claim = await invoke("claim_ride_refund", {});
    if (!claim?.bookingId) return;
    const refundId = await refundCancelledRide(env, claim);
    if (await invoke("note_ride_refund", { p_booking_id: claim.bookingId, p_refund_id: refundId }) !== true) {
      throw new Error("Ride refund receipt could not be saved.");
    }
  }
}

async function cancelBooking(request, env, user, bookingId) {
  await requireCustomer(user, env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (body?.expectedStatus !== undefined) {
    if (!["assigned", "driver_en_route", "arrived", "in_progress"].includes(body.expectedStatus) ||
        !Number.isSafeInteger(body.feeCents) || body.feeCents < 0) fail(400, "invalid_cancellation", "Review the cancellation fee.");
    const booking = await supabaseRequest(env, "/rest/v1/rpc/cancel_accepted_ride", {
      method: "POST", accessToken: user.token,
      body: { p_booking_id: bookingId, p_expected_status: body.expectedStatus, p_fee_cents: body.feeCents },
    });
    if (booking?.id !== bookingId || booking.status !== "cancelled") fail(502, "booking_invalid_response", "Refresh your rides to verify the cancellation.");
    if (booking.payment_method === "card") {
      try { await drainRideRefunds(env); } catch { /* The durable refund queue retries on schedule. */ }
    } else if (booking.payment_method === "cash" || ["paypal", "venmo"].includes(booking.payment_method)) {
      if (booking.payment_method !== "cash" || booking.cancellationChargeQueued === true) {
        try { await drainCancellationCharges(env); } catch { /* The durable charge queue retries on schedule. */ }
      }
      try { await drainDirectSettlements(env); } catch { /* The durable settlement queue retries on schedule. */ }
    }
    await sendBookingPush(env, bookingId, "cancelled", { byDriver: false });
    return { booking };
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/cancel_booking", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || !validUuid(result.id)) fail(502, "booking_invalid_response", "The booking service returned an invalid response.");
  if (result.payment_method === "card") await releaseCancelledBookingPayment(env, bookingId);
  else await releaseNonCardPayment(env, bookingId, result.payment_method);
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
    Object.keys(body).some((key) => !["status", "pin"].includes(key)) ||
    (Object.hasOwn(body, "pin") && (body.status !== "in_progress" || typeof body.pin !== "string" || !/^\d{6}$/.test(body.pin))) ||
    typeof body.status !== "string" ||
    !RIDE_LIFECYCLE_STATUSES.has(body.status)
  ) {
    fail(400, "invalid_lifecycle_status", "Choose the next valid ride status.");
  }
  if (body.status === "completed") {
    const rateBps = cashCommissionRateBps(env);
    if (rateBps !== null) {
      const saved = await supabaseRequest(env, "/rest/v1/rpc/set_cash_commission_rate", {
        method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_bps: rateBps },
      });
      if (!isPlainObject(saved) || saved.recorded !== true) {
        fail(502, "cash_commission_unavailable", "The cash commission rate could not be saved.");
      }
    }
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/update_booking_lifecycle", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId, p_status: body.status,
      ...(body.pin ? { p_pin_token: await boardingPinToken(tripSafetySecret(env), body.pin) } : {}) },
  });
  if (isPlainObject(result) && result.pinVerified === false) {
    fail(409, "boarding_pin_invalid", result.retryAfterSeconds > 0
      ? "Too many incorrect boarding codes. Wait 15 minutes before trying again."
      : "The boarding code did not match. Ask the rider for their code and try again.");
  }
  if (!isPlainObject(result) || result.id !== bookingId || !BOOKING_STATUSES.has(result.status)) {
    fail(502, "booking_invalid_response", "The lifecycle service returned an invalid ride status.");
  }
  if (body.status === "completed" && ["paypal", "venmo"].includes(result.payment_method)) {
    try { await drainDirectSettlements(env); } catch { /* The durable capture queue retries on schedule. */ }
  }
  await sendBookingPush(env, bookingId, result.status);
  return { booking: result };
}

async function setDriverOnOtherRide(request, env, user, bookingId) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (
    Object.keys(body).some((key) => key !== "onOtherRide") ||
    typeof body.onOtherRide !== "boolean"
  ) {
    fail(400, "invalid_lifecycle_status", "Choose whether you are currently on another ride.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/set_driver_on_other_ride", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId, p_on_other_ride: body.onOtherRide },
  });
  if (!isPlainObject(result) || result.id !== bookingId || !BOOKING_STATUSES.has(result.status)) {
    fail(502, "booking_invalid_response", "The lifecycle service returned an invalid ride status.");
  }
  if (body.onOtherRide) await sendBookingPush(env, bookingId, "on_other_ride");
  return { booking: result };
}

async function recordPickupDistance(request, env, user, bookingId) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  if (
    Object.keys(body).some((key) => key !== "distanceMiles") ||
    typeof body.distanceMiles !== "number" ||
    !Number.isFinite(body.distanceMiles) ||
    body.distanceMiles < 0 ||
    body.distanceMiles > 500
  ) {
    fail(400, "invalid_pickup_distance", "Provide a pickup distance between 0 and 500 miles.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/record_pickup_distance", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId, p_distance_miles: body.distanceMiles },
  });
  if (!isPlainObject(result) || result.id !== bookingId || !BOOKING_STATUSES.has(result.status)) {
    fail(502, "booking_invalid_response", "The lifecycle service returned an invalid ride status.");
  }
  if (body.distanceMiles > 0) await sendBookingPush(env, bookingId, "pickup_fee_needed");
  return { booking: result };
}

async function approvePickupFee(request, env, user, bookingId) {
  await requireCustomer(user, env);
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  await readJson(request);
  const result = await supabaseRequest(env, "/rest/v1/rpc/approve_pickup_fee", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(result) || result.id !== bookingId || !BOOKING_STATUSES.has(result.status)) {
    fail(502, "booking_invalid_response", "The lifecycle service returned an invalid ride status.");
  }
  await sendBookingPush(env, bookingId, "pickup_fee_approved");
  return { booking: result };
}

async function sendWebPushToUser(env, userId, payload) {
  if (!userId || (!webPushConfigured(env) && !fcmConfigured(env))) return;
  try {
    const secretKey = requireSupabaseSecretKey(env);
    const subs = await supabaseRequest(env, "/rest/v1/rpc/list_push_subscriptions_for_user", {
      method: "POST",
      secretKey,
      body: { p_user_id: userId },
    });
    if (!Array.isArray(subs) || subs.length === 0) return;
    await Promise.allSettled(
      subs.map(async (sub) => {
        const result = sub.platform === "android_fcm"
          ? await sendFcmMessage(env, sub.endpoint, payload)
          : sub.platform === "web_push"
            ? await sendWebPushMessage(env, sub, payload)
            : { ok: false, stale: false };
        if (result.stale) {
          await supabaseRequest(env, "/rest/v1/rpc/delete_stale_push_subscription", {
            method: "POST",
            secretKey,
            body: { p_endpoint: sub.endpoint },
          }).catch(() => {});
        }
      }),
    );
  } catch {
    // Push delivery is best-effort and must never fail booking operations.
  }
}

async function currentBookingFeeCents(env) {
  try {
    const schedule = await getPricingSchedule(env);
    const fee = Number(schedule?.rates?.bookingFee);
    if (Number.isFinite(fee) && fee >= 0) return Math.round(fee * 100);
  } catch {
    // Use the documented sample fee if the live schedule is unavailable.
  }
  return Math.round(DEFAULT_RATES.bookingFee * 100);
}

async function sendBookingPush(env, bookingId, kind, extra = {}) {
  if (!bookingId || (!webPushConfigured(env) && !fcmConfigured(env))) return;
  try {
    const secretKey = requireSupabaseSecretKey(env);
    const info = await supabaseRequest(env, "/rest/v1/rpc/get_booking_push_recipients", {
      method: "POST",
      secretKey,
      body: { p_booking_id: bookingId },
    });
    if (!isPlainObject(info)) return;
    const pickup = typeof info.pickupLabel === "string" && info.pickupLabel.trim()
      ? info.pickupLabel.trim()
      : "your pickup";
    let recipientId = info.passengerId;
    let payload = null;
    if (kind === "ride_requested") {
      recipientId = info.driverId;
      const fareCents = Number(extra.fareCents);
      const currency = typeof extra.currency === "string" && /^[A-Za-z]{3}$/.test(extra.currency)
        ? extra.currency.toUpperCase()
        : "USD";
      const bookingFeeCents = Number.isSafeInteger(extra.bookingFeeCents) && extra.bookingFeeCents >= 0
        ? extra.bookingFeeCents
        : await currentBookingFeeCents(env);
      let pay = null;
      if (Number.isSafeInteger(fareCents) && fareCents >= 0 && fareCents <= 100_000_000) {
        try {
          pay = calculateDriverOfferPay({
            fareTotalCents: fareCents,
            bookingFeeCents,
            pickupFeeCents: 0,
            pickupFeeApproved: false,
            pickupDistanceMiles: 0,
            pickupDurationMinutes: 0,
            tripDistanceMiles: 0,
            tripDurationMinutes: 0,
          });
        } catch {
          pay = null;
        }
      }
      const takeHomeLabel = pay ? formatReceiptMoney(pay.total.payCents, currency) : "";
      const feeLabel = pay ? formatReceiptMoney(pay.feesCents, currency) : "";
      const amountDueCents = Number(extra.amountDueCents);
      const collectLabel = extra.paymentMethod === "cash" && Number.isSafeInteger(amountDueCents) && amountDueCents >= 0
        ? formatReceiptMoney(amountDueCents, currency)
        : "";
      const tripParts = [];
      if (typeof extra.distanceMiles === "number" && Number.isFinite(extra.distanceMiles) && extra.distanceMiles >= 0) {
        tripParts.push(`${extra.distanceMiles.toFixed(1)} mi`);
      }
      if (typeof extra.durationMinutes === "number" && Number.isFinite(extra.durationMinutes) && extra.durationMinutes >= 0) {
        tripParts.push(`${Math.round(extra.durationMinutes)} min`);
      }
      const summary = [
        collectLabel ? `Collect ${collectLabel} in cash on arrival` : "",
        takeHomeLabel ? `Est. take-home ${takeHomeLabel}${feeLabel ? ` after ${feeLabel} fees` : ""}` : "",
        tripParts.length ? `${tripParts.join(" · ")} trip` : "",
      ].filter(Boolean).join(". ");
      payload = {
        title: takeHomeLabel ? `New ride request · ${takeHomeLabel}` : "New ride request",
        body: `${summary ? `${summary}. ` : ""}Pickup at ${pickup}. Open Steadlane to see trip details and respond.`,
        tag: `steadlane-request-${bookingId}`,
        url: "/#driver-panel",
      };
    } else if (kind === "accepted") {
      payload = {
        title: "Your driver accepted your ride",
        body: `Pickup at ${pickup}. Open Steadlane for updates.`,
        tag: `steadlane-ride-${bookingId}`,
        url: "/#ride-tracking-section",
      };
    } else if (kind === "on_other_ride") {
      payload = {
        title: "Driver is finishing another ride",
        body: "They’ll notify you as soon as they’re on the way. You can cancel for free until then.",
        tag: `steadlane-ride-${bookingId}`,
        url: "/#ride-tracking-section",
      };
    } else if (kind === "driver_en_route") {
      payload = {
        title: "Your driver is on the way",
        body: `Heading to ${pickup}. Open Steadlane for live tracking.`,
        tag: `steadlane-ride-${bookingId}`,
        url: "/#ride-tracking-section",
      };
    } else if (kind === "arrived") {
      payload = {
        title: "Your driver has arrived",
        body: `Meet your driver at ${pickup}.`,
        tag: `steadlane-ride-${bookingId}`,
        url: "/#ride-tracking-section",
      };
    } else if (kind === "in_progress") {
      payload = {
        title: "Your ride has started",
        body: "Have a great ride with Steadlane.",
        tag: `steadlane-ride-${bookingId}`,
        url: "/#ride-tracking-section",
      };
    } else if (kind === "completed") {
      payload = {
        title: "Ride completed",
        body: "Thanks for riding with Steadlane.",
        tag: `steadlane-ride-${bookingId}`,
        url: "/#passenger-history-panel",
      };
    } else if (kind === "pickup_fee_needed") {
      const miles = Number(info.pickupDistanceMiles || 0);
      const rate = Number(info.pickupRatePerMile ?? 0.25);
      const fee = `$${((miles * rate)).toFixed(2)}`;
      payload = {
        title: "Pickup distance fee approval needed",
        body: `Approve the ${fee} (${miles.toFixed(2)} mi at $${rate.toFixed(2)}/mi) pickup fee before your ride starts.`,
        tag: `steadlane-pickup-fee-${bookingId}`,
        url: "/#ride-tracking-section",
      };
    } else if (kind === "pickup_fee_approved") {
      recipientId = info.driverId;
      payload = {
        title: "Pickup distance fee approved",
        body: "The passenger approved the pickup fee. You can start the ride.",
        tag: `steadlane-pickup-fee-${bookingId}`,
        url: "/#driver-panel",
      };
    } else if (kind === "cancelled") {
      recipientId = extra.byDriver ? info.passengerId : info.driverId;
      payload = {
        title: "Ride cancelled",
        body: extra.byDriver ? "Your driver cancelled this ride." : "A passenger cancelled their ride.",
        tag: `steadlane-ride-${bookingId}`,
        url: extra.byDriver ? "/#passenger-history-panel" : "/#driver-panel",
      };
    }
    if (recipientId && payload) {
      payload = { ...payload, bookingId };
      await sendWebPushToUser(env, recipientId, payload);
    }
  } catch {
    // Best-effort push delivery.
  }
}

const WEB_PUSH_ENDPOINT_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
];

function validWebPushEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length < 20 || endpoint.length > 2048) return false;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) return false;
  const host = url.hostname.toLowerCase();
  return WEB_PUSH_ENDPOINT_HOSTS.includes(host) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.notify\.windows\.com$/.test(host);
}

function base64UrlByteLength(value) {
  if (typeof value !== "string" || value.length < 16 || value.length > 128) return -1;
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return -1;
  const unpadded = value.replace(/=+$/, "");
  if (unpadded.length % 4 === 1) return -1;
  return Math.floor((unpadded.length * 3) / 4);
}

function validFcmDeviceToken(token) {
  return typeof token === "string" && token.length >= 20 && token.length <= 4096 && /^[A-Za-z0-9_:-]+$/.test(token);
}

async function savePushSubscriptionHandler(request, env, user) {
  const body = await readJson(request);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
  const p256dh = typeof body?.p256dh === "string" ? body.p256dh.trim() : "";
  const auth = typeof body?.auth === "string" ? body.auth.trim() : "";
  const platform = body?.platform === "android_fcm" ? "android_fcm" : "web_push";
  const valid = platform === "android_fcm"
    ? validFcmDeviceToken(endpoint)
    : validWebPushEndpoint(endpoint) && base64UrlByteLength(p256dh) === 65 && base64UrlByteLength(auth) === 16;
  if (!valid) {
    fail(400, "invalid_push_subscription", "Push subscription details are invalid.");
  }
  await supabaseRequest(env, "/rest/v1/rpc/upsert_push_subscription", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_endpoint: endpoint,
      p_p256dh: platform === "android_fcm" ? "" : p256dh,
      p_auth: platform === "android_fcm" ? "" : auth,
      p_platform: platform,
    },
  });
  return { ok: true };
}

async function deletePushSubscriptionHandler(request, env, user) {
  const body = await readJson(request);
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
  if (!endpoint || endpoint.length > 2048 || /[\u0000-\u001f]/.test(endpoint)) {
    fail(400, "invalid_push_subscription", "Push subscription endpoint is required.");
  }
  await supabaseRequest(env, "/rest/v1/rpc/delete_push_subscription", {
    method: "POST",
    accessToken: user.token,
    body: { p_endpoint: endpoint },
  });
  return { ok: true };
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
        const route = await drivingRoute(env, routePoints);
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
    !Number.isSafeInteger(result.summary.takeHomePayCents) || result.summary.takeHomePayCents < 0 ||
    !Number.isSafeInteger(result.summary.estimatedStripeFeeCount) || result.summary.estimatedStripeFeeCount < 0 ||
    result.summary.estimatedStripeFeeCount > result.summary.completedRideCount ||
    typeof result.summary.takeHomeDescription !== "string" ||
    result.summary.takeHomeDescription !== "Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout." ||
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
      !Number.isSafeInteger(entry.bookingFeeCents) || entry.bookingFeeCents < 0 ||
      !Number.isSafeInteger(entry.stripeFeeCents) || entry.stripeFeeCents < 0 ||
      typeof entry.stripeFeeEstimated !== "boolean" ||
      !Number.isSafeInteger(entry.pickupFeeCents) || entry.pickupFeeCents < 0 ||
      !Number.isSafeInteger(entry.takeHomePayCents) || entry.takeHomePayCents < 0 ||
      entry.takeHomePayCents !== Math.max(0, entry.grossFareCents - entry.bookingFeeCents - entry.stripeFeeCents) + entry.pickupFeeCents ||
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
      bookingFeeCents: entry.bookingFeeCents,
      stripeFeeCents: entry.stripeFeeCents,
      stripeFeeEstimated: entry.stripeFeeEstimated,
      pickupFeeCents: entry.pickupFeeCents,
      takeHomePayCents: entry.takeHomePayCents,
      currency: entry.currency,
      paymentStatus: entry.paymentStatus,
      provisional: true,
    };
  });
  let transferredTips = null;
  if (featureEnabled(env, "DRIVER_EARNINGS_ENABLED")) {
    const tipsResult = await supabaseRequest(env, "/rest/v1/rpc/get_driver_tip_earnings", {
      method: "POST",
      accessToken: user.token,
      body: {},
    });
    if (!isPlainObject(tipsResult) || !isPlainObject(tipsResult.summary) ||
      tipsResult.summary.currency !== "USD" || !Number.isSafeInteger(tipsResult.summary.tipCount) ||
      tipsResult.summary.tipCount < 0 || !Number.isSafeInteger(tipsResult.summary.transferredTipCents) ||
      tipsResult.summary.transferredTipCents < 0 || !Array.isArray(tipsResult.activity) ||
      tipsResult.activity.length > 100) {
      fail(502, "earnings_invalid_response", "The transferred tip summary could not be loaded.");
    }
    transferredTips = {
      summary: {
        currency: "USD",
        tipCount: tipsResult.summary.tipCount,
        transferredTipCents: tipsResult.summary.transferredTipCents,
      },
      activity: tipsResult.activity.map((entry) => {
        if (!isPlainObject(entry) || !validUuid(entry.bookingId) ||
          !Number.isSafeInteger(entry.amountCents) || entry.amountCents < 50 || entry.amountCents > 10_000 ||
          typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt)) ||
          entry.currency !== "USD") {
          fail(502, "earnings_invalid_response", "A transferred tip record is invalid.");
        }
        return {
          bookingId: entry.bookingId,
          amountCents: entry.amountCents,
          transferredAt: entry.createdAt,
          currency: "USD",
        };
      }),
    };
  }
  return {
    summary: {
      currency: "USD",
      completedRideCount: result.summary.completedRideCount,
      grossCompletedFareCents: result.summary.grossCompletedFareCents,
      takeHomePayCents: result.summary.takeHomePayCents,
      estimatedStripeFeeCount: result.summary.estimatedStripeFeeCount,
      provisional: true,
      description: result.summary.description,
      takeHomeDescription: result.summary.takeHomeDescription,
    },
    activity,
    transferredTips,
  };
}

async function recordBookingStripeFee(env, bookingId, paymentIntentId, amountCents) {
  const fee = await retrieveStripePaymentIntentFee(env, { paymentIntentId, amountCents });
  const saved = await supabaseRequest(env, "/rest/v1/rpc/record_booking_stripe_fee", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: {
      p_booking_id: bookingId,
      p_payment_intent_id: paymentIntentId,
      p_stripe_fee_cents: fee.stripeFeeCents,
    },
  });
  if (!isPlainObject(saved) || saved.recorded !== true) {
    fail(502, "payment_invalid_response", "The Stripe processing fee could not be saved.");
  }
}

function requireStripeKey(env) {
  if (!stripePaymentsAreEnabled(env)) {
    fail(503, "stripe_not_configured", "Card payments are not configured yet.");
  }
}

function requireSupabaseSecretKey(env) {
  const key = typeof env.SUPABASE_SECRET_KEY === "string" ? env.SUPABASE_SECRET_KEY.trim() : "";
  if (!/^sb_secret_[A-Za-z0-9_-]{12,}$/.test(key)) {
    fail(503, "payment_storage_not_configured", "The payment service is not configured for booking updates yet.");
  }
  return key;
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
  requireStripeKey(env);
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
    !validStripeKey(env, env.STRIPE_SECRET_KEY, "sk")) return;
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

function logProviderFailure(label, cause) {
  const detail = typeof cause?.stripeDetail === "string" ? cause.stripeDetail
    : typeof cause?.paypalDetail === "string" ? cause.paypalDetail : "";
  console.error(label, String(cause?.message || cause).replace(/\s+/g, " ").slice(0, 160), detail.slice(0, 200));
}

function failProvider(label, cause, code, message) {
  if (cause instanceof HttpError) throw cause;
  logProviderFailure(label, cause);
  fail(502, code, message);
}

function paymentFailureReason(error) {
  const detail = [error?.stripeDetail, error?.paypalDetail, error?.message]
    .filter((value) => typeof value === "string").join(" ").toLowerCase();
  if (detail.includes("insufficient_funds") || detail.includes("insufficient funds")) return "insufficient_funds";
  if (detail.includes("expired_card")) return "expired_card";
  if (detail.includes("authentication_required")) return "authentication_required";
  if (detail.includes("card_declined") || detail.includes("do_not_honor") || detail.includes("generic_decline")) return "card_declined";
  if (detail.includes("processing_error")) return "processing_error";
  if (detail.includes("could not be reached")) return "provider_unreachable";
  if (detail.includes("paypal") || detail.includes("stripe")) return "provider_declined";
  return "provider_error";
}

function backupMethodSafe(value) {
  if (
    !isPlainObject(value) || !validUuid(value.id) || value.provider !== "stripe" ||
    typeof value.brand !== "string" || !/^[a-z0-9_]{2,32}$/.test(value.brand) ||
    typeof value.last4 !== "string" || !/^[0-9]{4}$/.test(value.last4) ||
    !Number.isInteger(value.expMonth) || value.expMonth < 1 || value.expMonth > 12 ||
    !Number.isInteger(value.expYear) || value.expYear < 2024 || value.expYear > 2100 ||
    !["credit", "debit", "prepaid", "unknown"].includes(value.funding) ||
    typeof value.isDefault !== "boolean"
  ) fail(502, "payment_method_invalid_response", "The saved backup card details are invalid.");
  return {
    id: value.id, provider: "stripe", brand: value.brand, last4: value.last4,
    expMonth: value.expMonth, expYear: value.expYear, funding: value.funding,
    isDefault: value.isDefault,
    verifiedAt: typeof value.verifiedAt === "string" && Number.isFinite(Date.parse(value.verifiedAt)) ? value.verifiedAt : null,
  };
}

async function getStoredStripeCustomer(env, user) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_rider_stripe_customer", {
    method: "POST", accessToken: user.token, body: {},
  });
  if (!isPlainObject(result) || !(result.customerId === null ||
    (typeof result.customerId === "string" && /^cus_[A-Za-z0-9]+$/.test(result.customerId)))) {
    fail(502, "payment_method_invalid_response", "The saved backup card profile could not be loaded.");
  }
  return result.customerId;
}

async function ensureRiderStripeCustomer(env, user) {
  requireStripeKey(env);
  const existing = await getStoredStripeCustomer(env, user);
  if (existing) return existing;
  let created;
  try {
    created = await createStripeCustomer(env, { userId: user.id, email: user.email });
  } catch (cause) {
    failProvider("create_stripe_customer_failed", cause, "stripe_unavailable", "The backup card profile could not be created. Try again shortly.");
  }
  try {
    const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_rider_stripe_customer", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_user_id: user.id, p_customer_id: created.customerId },
    });
    if (!isPlainObject(recorded) || recorded.recorded !== true) throw new Error("Stripe customer was not recorded.");
  } catch (cause) {
    if (cause instanceof HttpError) {
      const again = await getStoredStripeCustomer(env, user).catch(() => null);
      if (again) return again;
      throw cause;
    }
    failProvider("record_stripe_customer_failed", cause, "payment_storage_unavailable", "The backup card profile could not be saved. Try again shortly.");
  }
  return created.customerId;
}

async function createBackupSetupIntent(env, user) {
  const customerId = await ensureRiderStripeCustomer(env, user);
  let setup;
  try {
    setup = await createStripeBackupSetupIntent(env, { customerId, userId: user.id });
  } catch (cause) {
    failProvider("create_backup_setup_failed", cause, "stripe_unavailable", "The backup card setup could not start. Try again shortly.");
  }
  return { setup: {
    setupIntentId: setup.setupIntentId, clientSecret: setup.clientSecret,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY.trim(), testMode: !liveRides(env),
  } };
}

async function saveBackupPaymentMethod(request, env, user) {
  const body = await readJson(request);
  if (Object.keys(body).some((key) => key !== "setupIntentId") ||
    typeof body.setupIntentId !== "string" || !/^seti_[A-Za-z0-9]+$/.test(body.setupIntentId)) {
    fail(400, "invalid_setup_intent", "Check the backup card setup and try again.");
  }
  const customerId = await getStoredStripeCustomer(env, user);
  if (!customerId) fail(409, "backup_customer_missing", "Start the backup card setup again.");
  let setup;
  try {
    setup = await retrieveStripeSetupIntent(env, body.setupIntentId);
  } catch (cause) {
    failProvider("retrieve_backup_setup_failed", cause, "stripe_unavailable", "The backup card setup could not be verified.");
  }
  if (setup.customerId !== customerId) fail(409, "backup_setup_mismatch", "This backup card setup does not match your account.");
  if (setup.status !== "succeeded" || !setup.paymentMethodId) {
    fail(409, "backup_setup_incomplete", "Finish adding the backup card before saving it.");
  }
  let card;
  try {
    card = await retrieveStripePaymentMethod(env, setup.paymentMethodId);
  } catch (cause) {
    failProvider("retrieve_backup_card_failed", cause, "stripe_unavailable", "The backup card details could not be verified.");
  }
  const saved = await supabaseRequest(env, "/rest/v1/rpc/save_rider_payment_method", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: {
      p_user_id: user.id, p_customer_id: customerId, p_payment_method_id: card.paymentMethodId,
      p_brand: card.brand, p_last4: card.last4, p_exp_month: card.expMonth,
      p_exp_year: card.expYear, p_funding: card.funding, p_make_default: true,
    },
  });
  return { method: backupMethodSafe(saved) };
}

async function listBackupPaymentMethods(env, user) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/list_rider_payment_methods", {
    method: "POST", accessToken: user.token, body: {},
  });
  if (!Array.isArray(result) || result.length > 20) {
    fail(502, "payment_method_invalid_response", "The saved backup cards could not be loaded.");
  }
  return result.map(backupMethodSafe);
}

async function removeBackupPaymentMethod(env, user, methodId) {
  if (!validUuid(methodId)) fail(400, "invalid_payment_method_id", "The backup card ID is invalid.");
  const removed = await supabaseRequest(env, "/rest/v1/rpc/remove_rider_payment_method", {
    method: "POST", accessToken: user.token, body: { p_method_id: methodId },
  });
  if (!isPlainObject(removed) || removed.removed !== true) {
    fail(502, "payment_method_invalid_response", "The backup card could not be removed.");
  }
  return { removed: true, id: methodId };
}


const LOYALTY_COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{3,23}$/;
const LOYALTY_LEDGER_KINDS = new Set(["owner_grant", "owner_adjustment", "ride_reward", "ride_redemption", "redemption_refund"]);

function loyaltyTimestamp(value) {
  return typeof value === "string" && value.length <= 64 && Number.isFinite(Date.parse(value));
}

function loyaltyLedgerEntry(raw) {
  if (!isPlainObject(raw)) return null;
  const note = raw.note === null || raw.note === undefined ? null : raw.note;
  const bookingId = raw.bookingId === null || raw.bookingId === undefined ? null : raw.bookingId;
  if (!validUuid(raw.id) || !LOYALTY_LEDGER_KINDS.has(raw.kind) ||
    !Number.isSafeInteger(raw.amountCents) || raw.amountCents === 0 || Math.abs(raw.amountCents) > 500000 ||
    !Number.isSafeInteger(raw.balanceAfterCents) || raw.balanceAfterCents < 0 ||
    !(bookingId === null || validUuid(bookingId)) ||
    !(note === null || (typeof note === "string" && note.length <= 200)) ||
    !loyaltyTimestamp(raw.createdAt)) return null;
  return {
    id: raw.id, kind: raw.kind, amountCents: raw.amountCents, balanceAfterCents: raw.balanceAfterCents,
    note, bookingId, createdAt: raw.createdAt,
  };
}

function loyaltyCouponFields(raw) {
  if (!isPlainObject(raw)) return null;
  const maxDiscountCents = raw.maxDiscountCents === null || raw.maxDiscountCents === undefined ? null : raw.maxDiscountCents;
  const expiresAt = raw.expiresAt === null || raw.expiresAt === undefined ? null : raw.expiresAt;
  if (!validUuid(raw.id) || typeof raw.code !== "string" || !LOYALTY_COUPON_CODE_PATTERN.test(raw.code) ||
    typeof raw.title !== "string" || raw.title.length < 2 || raw.title.length > 80 ||
    !Number.isInteger(raw.percentOff) || raw.percentOff < 1 || raw.percentOff > 100 ||
    !(maxDiscountCents === null || (Number.isSafeInteger(maxDiscountCents) && maxDiscountCents >= 50 && maxDiscountCents <= 500000)) ||
    !Number.isSafeInteger(raw.minFareCents) || raw.minFareCents < 0 || raw.minFareCents > 500000 ||
    !(expiresAt === null || loyaltyTimestamp(expiresAt)) ||
    !["active", "revoked"].includes(raw.status)) return null;
  return {
    id: raw.id, code: raw.code, title: raw.title, percentOff: raw.percentOff,
    maxDiscountCents, minFareCents: raw.minFareCents, expiresAt, status: raw.status,
  };
}

function loyaltyAdminCoupon(raw) {
  const base = loyaltyCouponFields(raw);
  if (!base) return null;
  const riderId = raw.riderId === null || raw.riderId === undefined ? null : raw.riderId;
  const riderName = raw.riderName === null || raw.riderName === undefined ? null : raw.riderName;
  if (!(riderId === null || validUuid(riderId)) ||
    !(riderName === null || (typeof riderName === "string" && riderName.length >= 1 && riderName.length <= 120)) ||
    !Number.isSafeInteger(raw.redemptionCount) || raw.redemptionCount < 0 ||
    !loyaltyTimestamp(raw.createdAt)) return null;
  return { ...base, riderId, riderName, redemptionCount: raw.redemptionCount, createdAt: raw.createdAt };
}

function loyaltyAccountSummary(raw) {
  if (!isPlainObject(raw)) return null;
  const email = raw.email === null || raw.email === undefined ? null : raw.email;
  if (!validUuid(raw.userId) ||
    typeof raw.displayName !== "string" || raw.displayName.length < 1 || raw.displayName.length > 120 ||
    !(email === null || (typeof email === "string" && email.length <= 320)) ||
    !Number.isSafeInteger(raw.bucksBalanceCents) || raw.bucksBalanceCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeEarnedCents) || raw.lifetimeEarnedCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeRedeemedCents) || raw.lifetimeRedeemedCents < 0 ||
    !loyaltyTimestamp(raw.updatedAt)) return null;
  return {
    userId: raw.userId, displayName: raw.displayName, email,
    bucksBalanceCents: raw.bucksBalanceCents, lifetimeEarnedCents: raw.lifetimeEarnedCents,
    lifetimeRedeemedCents: raw.lifetimeRedeemedCents, updatedAt: raw.updatedAt,
  };
}

function loyaltyRiderContext(raw) {
  if (!isPlainObject(raw)) return null;
  const email = raw.email === null || raw.email === undefined ? null : raw.email;
  if (!validUuid(raw.userId) ||
    typeof raw.displayName !== "string" || raw.displayName.length < 1 || raw.displayName.length > 120 ||
    !(email === null || (typeof email === "string" && email.length <= 320)) ||
    !Number.isSafeInteger(raw.bucksBalanceCents) || raw.bucksBalanceCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeEarnedCents) || raw.lifetimeEarnedCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeRedeemedCents) || raw.lifetimeRedeemedCents < 0 ||
    !Array.isArray(raw.ledger) || raw.ledger.length > 50) return null;
  const ledger = raw.ledger.map(loyaltyLedgerEntry);
  if (ledger.some((entry) => !entry)) return null;
  return {
    userId: raw.userId, displayName: raw.displayName, email,
    bucksBalanceCents: raw.bucksBalanceCents, lifetimeEarnedCents: raw.lifetimeEarnedCents,
    lifetimeRedeemedCents: raw.lifetimeRedeemedCents, ledger,
  };
}

async function getMyLoyalty(env, user) {
  const raw = await supabaseRequest(env, "/rest/v1/rpc/get_my_loyalty", {
    method: "POST", accessToken: user.token, body: {},
  });
  const invalid = () => fail(502, "loyalty_invalid_response", "Your Steadlane Rewards details could not be loaded.");
  if (!isPlainObject(raw) || !Number.isSafeInteger(raw.bucksBalanceCents) || raw.bucksBalanceCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeEarnedCents) || raw.lifetimeEarnedCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeRedeemedCents) || raw.lifetimeRedeemedCents < 0 ||
    !Number.isInteger(raw.earnRateBps) || raw.earnRateBps < 0 || raw.earnRateBps > 2500 ||
    !Array.isArray(raw.ledger) || raw.ledger.length > 50 ||
    !Array.isArray(raw.coupons) || raw.coupons.length > 20) invalid();
  const ledger = raw.ledger.map(loyaltyLedgerEntry);
  const coupons = raw.coupons.map(loyaltyCouponFields);
  if (ledger.some((entry) => !entry) || coupons.some((coupon) => !coupon)) invalid();
  return {
    loyalty: {
      bucksBalanceCents: raw.bucksBalanceCents,
      lifetimeEarnedCents: raw.lifetimeEarnedCents,
      lifetimeRedeemedCents: raw.lifetimeRedeemedCents,
      earnRateBps: raw.earnRateBps,
      ledger,
      coupons,
    },
  };
}

function normalizeLoyaltyPreview(raw, fareCents) {
  if (!isPlainObject(raw) || raw.fareCents !== fareCents ||
    !Number.isSafeInteger(raw.couponDiscountCents) || raw.couponDiscountCents < 0 ||
    !Number.isInteger(raw.couponPercent) || raw.couponPercent < 0 || raw.couponPercent > 100 ||
    !(raw.coupon === null || (isPlainObject(raw.coupon) && validUuid(raw.coupon.id) &&
      typeof raw.coupon.code === "string" && LOYALTY_COUPON_CODE_PATTERN.test(raw.coupon.code) &&
      typeof raw.coupon.title === "string" && raw.coupon.title.length >= 2 && raw.coupon.title.length <= 80)) ||
    !Number.isSafeInteger(raw.bucksAppliedCents) || raw.bucksAppliedCents < 0 ||
    !Number.isSafeInteger(raw.discountCents) || raw.discountCents < 0 ||
    !Number.isSafeInteger(raw.amountDueCents) || raw.amountDueCents < 100 || raw.amountDueCents > 500000 ||
    !Number.isSafeInteger(raw.bucksBalanceCents) || raw.bucksBalanceCents < 0 ||
    raw.minimumDueCents !== 100 ||
    raw.discountCents !== raw.couponDiscountCents + raw.bucksAppliedCents ||
    raw.amountDueCents !== fareCents - raw.discountCents) return null;
  return {
    fareCents: raw.fareCents,
    couponDiscountCents: raw.couponDiscountCents,
    couponPercent: raw.couponPercent,
    coupon: raw.coupon === null ? null : { id: raw.coupon.id, code: raw.coupon.code, title: raw.coupon.title },
    bucksAppliedCents: raw.bucksAppliedCents,
    discountCents: raw.discountCents,
    amountDueCents: raw.amountDueCents,
    bucksBalanceCents: raw.bucksBalanceCents,
    minimumDueCents: 100,
  };
}

async function previewBookingLoyalty(request, env, user) {
  const body = await readJson(request);
  if (!isPlainObject(body) ||
    Object.keys(body).some((key) => !["fareCents", "bucksCents", "couponCode"].includes(key)) ||
    !Number.isSafeInteger(body.fareCents) || body.fareCents < 100 || body.fareCents > 500000) {
    fail(400, "invalid_loyalty_preview", "Check the fare and reward details and try again.");
  }
  let bucksCents = 0;
  if (body.bucksCents !== undefined && body.bucksCents !== null) {
    if (!Number.isSafeInteger(body.bucksCents) || body.bucksCents < 0 || body.bucksCents > 500000) {
      fail(400, "invalid_loyalty_preview", "Check the Steadlane Bucks amount and try again.");
    }
    bucksCents = body.bucksCents;
  }
  let couponCode = null;
  if (body.couponCode !== undefined && body.couponCode !== null && body.couponCode !== "") {
    if (typeof body.couponCode !== "string") fail(400, "invalid_coupon_code", "Enter a valid coupon code.");
    couponCode = body.couponCode.trim().toUpperCase();
    if (!LOYALTY_COUPON_CODE_PATTERN.test(couponCode)) fail(400, "invalid_coupon_code", "Enter a valid coupon code.");
  }
  const raw = await supabaseRequest(env, "/rest/v1/rpc/preview_booking_loyalty", {
    method: "POST", accessToken: user.token,
    body: { p_fare_cents: body.fareCents, p_bucks_cents: bucksCents, p_coupon_code: couponCode },
  });
  const preview = normalizeLoyaltyPreview(raw, body.fareCents);
  if (!preview) fail(502, "loyalty_invalid_response", "The reward preview could not be loaded.");
  return { preview };
}

async function adminGetLoyalty(request, env) {
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => key !== "userId") || params.getAll("userId").length > 1) {
    fail(400, "invalid_loyalty_query", "Check the loyalty request and try again.");
  }
  const userId = params.get("userId");
  if (userId !== null && !validUuid(userId)) fail(400, "invalid_account_id", "The account ID is invalid.");
  const raw = await supabaseRequest(env, "/rest/v1/rpc/admin_get_loyalty", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_user_id: userId },
  });
  const invalid = () => fail(502, "loyalty_invalid_response", "The Steadlane Rewards details could not be loaded.");
  if (!isPlainObject(raw) || !Number.isInteger(raw.earnRateBps) || raw.earnRateBps < 0 || raw.earnRateBps > 2500 ||
    !Array.isArray(raw.accounts) || raw.accounts.length > 25 ||
    !Array.isArray(raw.coupons) || raw.coupons.length > 50) invalid();
  const accounts = raw.accounts.map(loyaltyAccountSummary);
  const coupons = raw.coupons.map(loyaltyAdminCoupon);
  const rider = raw.rider === null || raw.rider === undefined ? null : loyaltyRiderContext(raw.rider);
  if (accounts.some((account) => !account) || coupons.some((coupon) => !coupon) ||
    (raw.rider !== null && raw.rider !== undefined && !rider)) invalid();
  return { earnRateBps: raw.earnRateBps, accounts, coupons, rider };
}

async function adminGrantLoyaltyBucks(request, env, user) {
  const body = await readJson(request);
  if (!isPlainObject(body) || Object.keys(body).some((key) => !["userId", "amountCents", "note"].includes(key)) ||
    !validUuid(body.userId) || !Number.isSafeInteger(body.amountCents) || body.amountCents === 0 ||
    body.amountCents < -100000 || body.amountCents > 100000 ||
    typeof body.note !== "string" || body.note.trim().length < 2 || body.note.trim().length > 140) {
    fail(400, "invalid_loyalty_grant", "Choose an account, an amount from -$1,000 to $1,000, and a note of 2 to 140 characters.");
  }
  const note = body.note.trim();
  const raw = await supabaseRequest(env, "/rest/v1/rpc/admin_grant_loyalty_bucks", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_user_id: body.userId, p_amount_cents: body.amountCents, p_note: note, p_created_by: user.id },
  });
  const entry = isPlainObject(raw) ? loyaltyLedgerEntry(raw.ledgerEntry) : null;
  if (!isPlainObject(raw) || raw.userId !== body.userId || !Number.isSafeInteger(raw.bucksBalanceCents) ||
    raw.bucksBalanceCents < 0 || !Number.isSafeInteger(raw.lifetimeEarnedCents) || raw.lifetimeEarnedCents < 0 ||
    !Number.isSafeInteger(raw.lifetimeRedeemedCents) || raw.lifetimeRedeemedCents < 0 || !entry ||
    entry.amountCents !== body.amountCents) {
    fail(502, "loyalty_invalid_response", "The Steadlane Bucks change could not be confirmed.");
  }
  return {
    account: {
      userId: raw.userId, bucksBalanceCents: raw.bucksBalanceCents,
      lifetimeEarnedCents: raw.lifetimeEarnedCents, lifetimeRedeemedCents: raw.lifetimeRedeemedCents,
      ledgerEntry: entry,
    },
  };
}

async function adminSetLoyaltyEarnRate(request, env, user) {
  const body = await readJson(request);
  if (!isPlainObject(body) || Object.keys(body).length !== 1 || !Number.isInteger(body.earnRateBps) ||
    body.earnRateBps < 0 || body.earnRateBps > 2500) {
    fail(400, "invalid_loyalty_settings", "Choose an earn rate from 0% to 25%.");
  }
  const raw = await supabaseRequest(env, "/rest/v1/rpc/admin_set_loyalty_earn_rate", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_earn_rate_bps: body.earnRateBps, p_updated_by: user.id },
  });
  if (!isPlainObject(raw) || raw.earnRateBps !== body.earnRateBps) {
    fail(502, "loyalty_invalid_response", "The earn rate could not be saved.");
  }
  return { earnRateBps: raw.earnRateBps };
}

async function adminCreateLoyaltyCoupon(request, env, user) {
  const body = await readJson(request);
  if (!isPlainObject(body) ||
    Object.keys(body).some((key) => !["riderId", "title", "percentOff", "maxDiscountCents", "minFareCents", "expiresAt", "code"].includes(key))) {
    fail(400, "invalid_coupon", "Check the coupon details and try again.");
  }
  const riderId = body.riderId === undefined ? null : body.riderId;
  const maxDiscountCents = body.maxDiscountCents === undefined || body.maxDiscountCents === null ? null : body.maxDiscountCents;
  const minFareCents = body.minFareCents === undefined || body.minFareCents === null ? 0 : body.minFareCents;
  const expiresInput = body.expiresAt === undefined || body.expiresAt === null || body.expiresAt === "" ? null : body.expiresAt;
  if (!(riderId === null || validUuid(riderId)) ||
    typeof body.title !== "string" || body.title.trim().length < 2 || body.title.trim().length > 80 ||
    !Number.isInteger(body.percentOff) || body.percentOff < 1 || body.percentOff > 100 ||
    !(maxDiscountCents === null || (Number.isSafeInteger(maxDiscountCents) && maxDiscountCents >= 50 && maxDiscountCents <= 500000)) ||
    !Number.isSafeInteger(minFareCents) || minFareCents < 0 || minFareCents > 500000) {
    fail(400, "invalid_coupon", "Check the coupon details and try again.");
  }
  let expiresAt = null;
  if (expiresInput !== null) {
    if (typeof expiresInput !== "string" || expiresInput.length > 64 || !Number.isFinite(Date.parse(expiresInput)) ||
      Date.parse(expiresInput) <= Date.now()) {
      fail(400, "invalid_coupon_expiry", "Choose a future expiry date for this coupon.");
    }
    expiresAt = new Date(expiresInput).toISOString();
  }
  let code = body.code === undefined || body.code === null || body.code === "" ? null : body.code;
  if (code !== null) {
    if (typeof code !== "string") fail(400, "invalid_coupon_code", "Enter a valid coupon code.");
    code = code.trim().toUpperCase();
    if (!LOYALTY_COUPON_CODE_PATTERN.test(code)) {
      fail(400, "invalid_coupon_code", "Use 4 to 24 letters, numbers, dashes, or underscores for the coupon code.");
    }
  }
  const raw = await supabaseRequest(env, "/rest/v1/rpc/admin_create_loyalty_coupon", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: {
      p_rider_id: riderId, p_title: body.title.trim(), p_percent_off: body.percentOff,
      p_max_discount_cents: maxDiscountCents, p_min_fare_cents: minFareCents,
      p_expires_at: expiresAt, p_code: code, p_created_by: user.id,
    },
  });
  const coupon = loyaltyAdminCoupon(raw);
  if (!coupon || coupon.percentOff !== body.percentOff || coupon.riderId !== riderId) {
    fail(502, "loyalty_invalid_response", "The coupon could not be saved.");
  }
  return { coupon };
}

async function adminRevokeLoyaltyCoupon(env, user, couponId) {
  const raw = await supabaseRequest(env, "/rest/v1/rpc/admin_revoke_loyalty_coupon", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_coupon_id: couponId, p_revoked_by: user.id },
  });
  if (!isPlainObject(raw) || raw.couponId !== couponId || typeof raw.revoked !== "boolean") {
    fail(502, "loyalty_invalid_response", "The coupon could not be revoked.");
  }
  if (!raw.revoked) fail(409, "coupon_not_active", "This coupon is no longer active.");
  return { coupon: { id: couponId, status: "revoked" } };
}

function walletPayload(raw) {
  if (
    !isPlainObject(raw) || !isPlainObject(raw.wallet) ||
    !Number.isSafeInteger(raw.wallet.balanceCents) || raw.wallet.balanceCents < 0 ||
    !Number.isSafeInteger(raw.wallet.heldCents) || raw.wallet.heldCents < 0 ||
    !Number.isSafeInteger(raw.wallet.availableCents) || raw.wallet.availableCents < 0 ||
    raw.wallet.availableCents !== raw.wallet.balanceCents - raw.wallet.heldCents ||
    raw.wallet.currency !== "USD" || !Array.isArray(raw.transactions) || raw.transactions.length > 50 ||
    !Array.isArray(raw.topups) || raw.topups.length > 20
  ) fail(502, "wallet_invalid_response", "The Steadlane Wallet details could not be loaded.");
  return {
    wallet: {
      balanceCents: raw.wallet.balanceCents, heldCents: raw.wallet.heldCents,
      availableCents: raw.wallet.availableCents, currency: "USD",
    },
    transactions: raw.transactions,
    topups: raw.topups,
  };
}

async function getWallet(env, user) {
  if (!walletIsEnabled(env)) fail(503, "wallet_not_enabled", "Steadlane Wallet is not available yet.");
  const raw = await supabaseRequest(env, "/rest/v1/rpc/get_my_wallet", {
    method: "POST", accessToken: user.token, body: {},
  });
  return walletPayload(raw);
}

async function failWalletTopupQuietly(env, topupId, provider) {
  try {
    await supabaseRequest(env, "/rest/v1/rpc/fail_wallet_topup", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_topup_id: topupId, p_provider: provider },
    });
  } catch { /* The top-up stays pending until the provider expires it. */ }
}

async function createWalletTopup(request, env, user) {
  if (!walletIsEnabled(env)) fail(503, "wallet_not_enabled", "Steadlane Wallet is not available yet.");
  const body = await readJson(request);
  if (
    Object.keys(body).some((key) => !["amountCents", "provider"].includes(key)) ||
    !WALLET_TOPUP_AMOUNTS.has(body.amountCents) ||
    !["stripe", "paypal", "venmo", "cash_app"].includes(body.provider)
  ) fail(400, "invalid_wallet_topup", "Choose a $25, $50, or $100 top-up and a payment method.");
  const { amountCents, provider } = body;
  if (!paymentMethodIsEnabled(env, provider)) {
    fail(503, "payment_method_not_enabled", "This top-up method is not available yet.");
  }
  const prepared = await supabaseRequest(env, "/rest/v1/rpc/prepare_wallet_topup", {
    method: "POST", accessToken: user.token,
    body: { p_amount_cents: amountCents, p_provider: provider },
  });
  if (!isPlainObject(prepared) || !validUuid(prepared.topupId) || prepared.amountCents !== amountCents ||
    prepared.provider !== provider || prepared.status !== "pending" || typeof prepared.receiptCode !== "string") {
    fail(502, "wallet_invalid_response", "The wallet top-up could not be prepared.");
  }
  const topup = {
    topupId: prepared.topupId, amountCents, provider, currency: "USD", status: "pending",
    receiptCode: prepared.receiptCode,
  };
  if (provider === "stripe") {
    let payment;
    try {
      payment = await createStripeWalletTopupIntent(env, { topupId: topup.topupId, userId: user.id, amountCents, receiptEmail: user.email });
    } catch (cause) {
      await failWalletTopupQuietly(env, topup.topupId, provider);
      failProvider("create_wallet_topup_intent_failed", cause, "stripe_unavailable", "The card top-up could not be prepared. Try again shortly.");
    }
    let recorded;
    try {
      recorded = await supabaseRequest(env, "/rest/v1/rpc/record_wallet_topup_provider", {
        method: "POST", secretKey: requireSupabaseSecretKey(env),
        body: { p_topup_id: topup.topupId, p_provider: "stripe", p_provider_order_id: payment.paymentIntentId, p_payment_link: null },
      });
    } catch (cause) { failProvider("record_wallet_topup_failed", cause, "payment_storage_unavailable", "The wallet top-up could not be saved. Try again shortly."); }
    if (!isPlainObject(recorded) || recorded.recorded !== true) fail(502, "wallet_invalid_response", "The wallet top-up could not be saved.");
    return { topup, payment: {
      paymentIntentId: payment.paymentIntentId, clientSecret: payment.clientSecret,
      publishableKey: env.STRIPE_PUBLISHABLE_KEY.trim(), amountCents: payment.amountCents,
      currency: "usd", testMode: !liveRides(env),
    } };
  }
  const appOrigin = new URL(request.url).origin;
  if (provider === "cash_app") {
    const details = cashAppDetails(env);
    if (!details) fail(503, "payment_method_not_enabled", "Cash App is not available yet.");
    const paymentLink = details.paymentLink || `https://cash.app/${details.cashtag}`;
    const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_wallet_topup_provider", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_topup_id: topup.topupId, p_provider: "cash_app", p_provider_order_id: null, p_payment_link: paymentLink },
    });
    if (!isPlainObject(recorded) || recorded.recorded !== true) fail(502, "wallet_invalid_response", "The wallet top-up could not be saved.");
    return { topup: { ...topup, paymentLink, cashtag: details.cashtag } };
  }
  let order;
  try {
    order = await createPayPalOrder(env, {
      provider, purpose: "wallet_topup", referenceId: topup.topupId, amountCents,
      returnUrl: `${appOrigin}/?wallet=return&topup=${encodeURIComponent(topup.topupId)}`,
      cancelUrl: `${appOrigin}/?wallet=cancel&topup=${encodeURIComponent(topup.topupId)}`,
      description: "Steadlane Wallet top-up",
    });
  } catch (cause) {
    await failWalletTopupQuietly(env, topup.topupId, provider);
    failProvider("create_wallet_topup_order_failed", cause, "paypal_unavailable", "PayPal or Venmo could not start this top-up. Try again shortly.");
  }
  const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_wallet_topup_provider", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_topup_id: topup.topupId, p_provider: provider, p_provider_order_id: order.orderId, p_payment_link: order.approvalUrl },
  });
  if (!isPlainObject(recorded) || recorded.recorded !== true) fail(502, "wallet_invalid_response", "The wallet top-up could not be saved.");
  return { topup: { ...topup, approvalUrl: order.approvalUrl, providerOrderId: order.orderId } };
}

function paymentNotApprovedError(message) {
  const error = new Error(message);
  error.paymentPending = true;
  return error;
}

async function finalizePayPalTopupOrder(env, orderId) {
  const order = await getPayPalOrder(env, orderId);
  if (order.status === "COMPLETED" && order.captureId) return { captureId: order.captureId };
  if (order.status === "APPROVED") {
    const captured = await capturePayPalOrder(env, orderId);
    return { captureId: captured.captureId };
  }
  throw paymentNotApprovedError("PayPal payment is not approved yet.");
}

async function confirmWalletTopup(request, env, user, topupId) {
  if (!walletIsEnabled(env)) fail(503, "wallet_not_enabled", "Steadlane Wallet is not available yet.");
  if (!validUuid(topupId)) fail(400, "invalid_topup_id", "The wallet top-up ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).length !== 0) fail(400, "invalid_wallet_topup_request", "Confirm the saved wallet top-up without extra details.");
  const context = await supabaseRequest(env, "/rest/v1/rpc/get_wallet_topup_context", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_topup_id: topupId },
  });
  if (!isPlainObject(context) || typeof context.found !== "boolean") {
    fail(502, "wallet_invalid_response", "The wallet top-up status could not be loaded.");
  }
  if (!context.found || context.userId !== user.id) fail(404, "wallet_topup_not_found", "That wallet top-up could not be found.");
  if (!["stripe", "paypal", "venmo"].includes(context.provider) || ![2500, 5000, 10000].includes(context.amountCents)) {
    fail(400, "invalid_topup_provider", "This wallet top-up cannot be confirmed here.");
  }
  const topup = { topupId, provider: context.provider, amountCents: context.amountCents, receiptCode: context.receiptCode };
  if (context.status === "paid") return { topup: { ...topup, status: "paid" }, duplicate: true };
  if (context.status !== "pending" || typeof context.providerOrderId !== "string") {
    fail(409, "wallet_topup_not_payable", "This wallet top-up is no longer waiting for payment.");
  }
  if (!paymentMethodIsEnabled(env, context.provider)) fail(503, "payment_method_not_enabled", "This top-up method is not available yet.");
  if (context.provider === "stripe") {
    if (!/^pi_[A-Za-z0-9]+$/.test(context.providerOrderId)) {
      fail(409, "wallet_topup_not_payable", "This wallet top-up is no longer waiting for payment.");
    }
    let intent;
    try {
      intent = await retrieveStripeWalletTopupIntent(env, context.providerOrderId, context.amountCents);
    } catch (cause) {
      failProvider("confirm_wallet_topup_failed", cause, "stripe_unavailable", "Stripe could not confirm this top-up. Try again shortly.");
    }
    if (intent.status !== "succeeded" || intent.amountReceived !== context.amountCents) {
      fail(409, "payment_not_approved", "The card top-up is not complete yet. Finish the card payment and try again.");
    }
    const completedCard = await supabaseRequest(env, "/rest/v1/rpc/complete_wallet_topup", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_topup_id: topupId, p_provider: "stripe", p_provider_reference: intent.paymentIntentId, p_amount_cents: context.amountCents },
    });
    if (!isPlainObject(completedCard) || completedCard.recorded !== true) {
      fail(502, "wallet_invalid_response", "The wallet top-up receipt could not be saved.");
    }
    return {
      topup: { ...topup, status: "paid" }, balanceCents: completedCard.balanceCents,
      availableCents: completedCard.availableCents, duplicate: completedCard.duplicate === true,
    };
  }
  let capture;
  try {
    capture = await finalizePayPalTopupOrder(env, context.providerOrderId);
  } catch (cause) {
    if (cause?.paymentPending) fail(409, "payment_not_approved", "Approve the payment in PayPal or Venmo first, then confirm it here.");
    failProvider("confirm_wallet_topup_failed", cause, "paypal_unavailable", "PayPal or Venmo could not confirm this top-up. Try again shortly.");
  }
  const completed = await supabaseRequest(env, "/rest/v1/rpc/complete_wallet_topup", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_topup_id: topupId, p_provider: context.provider, p_provider_reference: capture.captureId, p_amount_cents: context.amountCents },
  });
  if (!isPlainObject(completed) || completed.recorded !== true) {
    fail(502, "wallet_invalid_response", "The wallet top-up receipt could not be saved.");
  }
  return {
    topup: { ...topup, status: "paid" }, balanceCents: completed.balanceCents,
    availableCents: completed.availableCents, duplicate: completed.duplicate === true,
  };
}

async function submitWalletTopupReference(request, env, user, topupId) {
  if (!walletIsEnabled(env)) fail(503, "wallet_not_enabled", "Steadlane Wallet is not available yet.");
  if (!validUuid(topupId)) fail(400, "invalid_topup_id", "The wallet top-up ID is invalid.");
  const body = await readJson(request);
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  if (Object.keys(body).some((key) => key !== "reference") || !/^[A-Za-z0-9._-]{4,80}$/.test(reference)) {
    fail(400, "invalid_cash_app_reference", "Enter the payment reference from your receipt.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/submit_wallet_topup_reference", {
    method: "POST", accessToken: user.token, body: { p_topup_id: topupId, p_reference: reference },
  });
  if (!isPlainObject(result) || result.topupId !== topupId || result.status !== "pending_verification") {
    fail(502, "wallet_invalid_response", "The payment reference could not be saved.");
  }
  return { topup: {
    topupId, provider: "cash_app", status: "pending_verification", amountCents: result.amountCents,
    reference, receiptCode: result.receiptCode,
  } };
}

function directPaymentSummary(found, raw) {
  if (!found) return { payment: null };
  if (
    !isPlainObject(raw) || !validUuid(raw.paymentId) ||
    !["paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(raw.provider) ||
    !["pending", "pending_verification", "authorized", "captured", "voided", "failed"].includes(raw.status) ||
    !Number.isSafeInteger(raw.amountCents) || raw.amountCents < 1 ||
    typeof raw.receiptCode !== "string" || !/^SL-[A-Z0-9]{10}$/.test(raw.receiptCode)
  ) fail(502, "direct_payment_invalid_response", "The direct payment details could not be loaded.");
  return { payment: {
    paymentId: raw.paymentId, provider: raw.provider, status: raw.status,
    amountCents: raw.amountCents, receiptCode: raw.receiptCode,
    providerReference: typeof raw.providerReference === "string" ? raw.providerReference : null,
    paymentLink: typeof raw.paymentLink === "string" && raw.paymentLink.startsWith("https://") ? raw.paymentLink : null,
  } };
}

async function getBookingDirectPayment(env, user, bookingId) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const raw = await supabaseRequest(env, "/rest/v1/rpc/get_direct_payment_for_booking", {
    method: "POST", accessToken: user.token, body: { p_booking_id: bookingId },
  });
  if (!isPlainObject(raw) || typeof raw.found !== "boolean") {
    fail(502, "direct_payment_invalid_response", "The direct payment status could not be loaded.");
  }
  const result = directPaymentSummary(raw.found, raw);
  if (result.payment?.provider === "zelle") result.payment.zelleRecipient = zelleRecipient(env);
  if (result.payment?.provider === "venmo_manual") {
    const recipient = venmoRecipient(env);
    if (recipient) Object.assign(result.payment, { venmoRecipient: recipient, paymentLink: `https://venmo.com/u/${recipient}` });
  }
  return result;
}

async function attachDirectPaymentStatus(env, user, rows) {
  const candidates = rows.filter((row) =>
    row?.isOwnRequest === true && ["cash_app", "zelle", "venmo_manual"].includes(row.payment_method) &&
    row.status === "pending" && row.payment_status === "authorization_pending"
  );
  if (candidates.length === 0) return rows;
  const pendingIds = new Set();
  await Promise.all(candidates.map(async (row) => {
    try {
      const raw = await supabaseRequest(env, "/rest/v1/rpc/get_direct_payment_for_booking", {
        method: "POST", accessToken: user.token, body: { p_booking_id: row.id },
      });
      if (isPlainObject(raw) && raw.found === true && raw.status === "pending_verification") pendingIds.add(row.id);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      console.error(JSON.stringify({ event: "booking_direct_payment_status_failed", bookingId: row.id, code: error.code }));
    }
  }));
  if (pendingIds.size === 0) return rows;
  return rows.map((row) => pendingIds.has(row.id) ? { ...row, directPaymentStatus: "pending_verification" } : row);
}

async function startDirectPayment(request, env, user, bookingId) {
  if (!directPaymentsAreEnabled(env)) fail(503, "direct_payments_not_enabled", "Direct account payments are not available yet.");
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  const provider = body.provider;
  if (Object.keys(body).some((key) => key !== "provider") || !["paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(provider)) {
    fail(400, "invalid_direct_payment", "Choose a supported direct payment method for this ride.");
  }
  if (!directProviderIsEnabled(env, provider)) fail(503, "payment_method_not_enabled", "This payment method is not available yet.");
  const raw = await supabaseRequest(env, "/rest/v1/rpc/prepare_direct_payment", {
    method: "POST", accessToken: user.token, body: { p_booking_id: bookingId, p_provider: provider },
  });
  const base = directPaymentSummary(true, raw).payment;
  if (["authorized", "captured", "pending_verification"].includes(base.status)) return { payment: base };
  if (base.status !== "pending") fail(409, "direct_payment_conflict", "Start a new ride request to try this payment method again.");
  if (provider === "venmo_manual") {
    const recipient = venmoRecipient(env);
    if (!recipient) fail(503, "payment_method_not_enabled", "Direct Venmo is not available yet.");
    return { payment: { ...base, venmoRecipient: recipient, paymentLink: `https://venmo.com/u/${recipient}` } };
  }
  if (provider === "zelle") {
    const recipient = zelleRecipient(env);
    if (!recipient) fail(503, "payment_method_not_enabled", "Zelle is not available yet.");
    return { payment: { ...base, zelleRecipient: recipient } };
  }
  if (provider === "cash_app") {
    const details = cashAppDetails(env);
    if (!details) fail(503, "payment_method_not_enabled", "Cash App is not available yet.");
    return { payment: {
      ...base, paymentLink: base.paymentLink || details.paymentLink || `https://cash.app/${details.cashtag}`,
      cashtag: details.cashtag,
    } };
  }
  let orderId = typeof raw.providerOrderId === "string" && /^[A-Za-z0-9_-]{4,80}$/.test(raw.providerOrderId) ? raw.providerOrderId : null;
  let approvalUrl = base.paymentLink;
  if (!orderId || !approvalUrl) {
    const appOrigin = new URL(request.url).origin;
    let order;
    try {
      order = await createPayPalOrder(env, {
        provider, purpose: "ride", referenceId: base.paymentId, amountCents: base.amountCents,
        returnUrl: `${appOrigin}/?ride=${encodeURIComponent(bookingId)}&direct=return`,
        cancelUrl: `${appOrigin}/?ride=${encodeURIComponent(bookingId)}&direct=cancel`,
        description: "Steadlane scheduled ride",
      });
    } catch (cause) {
      failProvider("create_direct_ride_order_failed", cause, "paypal_unavailable", "PayPal or Venmo could not start this payment. Try again shortly.");
    }
    const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_direct_payment_order", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_payment_id: base.paymentId, p_provider_order_id: order.orderId, p_payment_link: order.approvalUrl },
    });
    if (!isPlainObject(recorded) || recorded.recorded !== true) {
      fail(502, "payment_storage_unavailable", "The direct payment order could not be saved. Try again shortly.");
    }
    orderId = order.orderId;
    approvalUrl = order.approvalUrl;
  }
  return { payment: { ...base, providerOrderId: orderId, approvalUrl, paymentLink: approvalUrl } };
}

async function settlePayPalRideFromOrder(env, context) {
  const order = await getPayPalOrder(env, context.providerOrderId);
  let authorizationId = order.authorizationId;
  if (!authorizationId) {
    if (order.status === "APPROVED") {
      const authorized = await authorizePayPalOrder(env, context.providerOrderId);
      authorizationId = authorized.authorizationId;
    } else {
      return { recorded: false, reason: "not_approved" };
    }
  }
  return supabaseRequest(env, "/rest/v1/rpc/confirm_direct_payment", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_payment_id: context.paymentId, p_provider_authorization_id: authorizationId, p_amount_cents: context.amountCents },
  });
}

async function confirmDirectPayment(request, env, user, bookingId) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const body = await readJson(request);
  const { payment } = await getBookingDirectPayment(env, user, bookingId);
  if (!payment) fail(404, "direct_payment_not_found", "Start a direct payment for this ride first.");
  if (payment.status === "authorized" || payment.status === "captured") {
    return { payment, bookingId, duplicate: true };
  }
  if (["cash_app", "zelle", "venmo_manual"].includes(payment.provider)) {
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    if (Object.keys(body).some((key) => key !== "reference") || !/^[A-Za-z0-9._-]{4,80}$/.test(reference)) {
      fail(400, "invalid_payment_reference", "Enter the reference from your payment receipt.");
    }
    if (!directProviderIsEnabled(env, payment.provider)) fail(503, "payment_method_not_enabled", "This payment method is not available yet.");
    if (payment.status !== "pending") fail(409, "direct_payment_conflict", "This payment was already submitted or changed.");
    const submitted = await supabaseRequest(env, "/rest/v1/rpc/submit_direct_payment_reference", {
      method: "POST", accessToken: user.token,
      body: { p_booking_id: bookingId, p_provider: payment.provider, p_reference: reference },
    });
    if (!isPlainObject(submitted) || submitted.status !== "pending_verification") {
      fail(502, "direct_payment_invalid_response", "The payment reference could not be saved.");
    }
    return { payment: { ...payment, status: "pending_verification", providerReference: reference, receiptCode: submitted.receiptCode }, bookingId };
  }
  if (!["paypal", "venmo"].includes(payment.provider) || !directProviderIsEnabled(env, payment.provider)) {
    fail(503, "payment_method_not_enabled", "This payment method is not available yet.");
  }
  if (Object.keys(body).length !== 0) fail(400, "invalid_direct_payment_request", "Confirm the saved PayPal or Venmo payment without extra details.");
  if (payment.status !== "pending") fail(409, "direct_payment_conflict", "This direct payment is no longer waiting for confirmation.");
  const context = await supabaseRequest(env, "/rest/v1/rpc/get_direct_payment_context", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_payment_id: payment.paymentId },
  });
  if (!isPlainObject(context) || typeof context.found !== "boolean") {
    fail(502, "direct_payment_invalid_response", "The direct payment details could not be loaded.");
  }
  if (!context.found) fail(404, "direct_payment_not_found", "Start a direct payment for this ride first.");
  if (context.userId !== user.id || context.purpose !== "ride" || context.provider !== payment.provider ||
    typeof context.providerOrderId !== "string" || !Number.isSafeInteger(context.amountCents)) {
    fail(409, "direct_payment_conflict", "Refresh the ride payment and try again.");
  }
  let order;
  let authorizeError = null;
  try {
    order = await getPayPalOrder(env, context.providerOrderId);
    if (!order.authorizationId && order.status === "APPROVED") {
      order = await authorizePayPalOrder(env, context.providerOrderId);
    }
  } catch (cause) {
    authorizeError = cause;
    try {
      order = await getPayPalOrder(env, context.providerOrderId);
    } catch { /* Keep the original provider failure. */ }
  }
  if (!order?.authorizationId) {
    if (["CREATED", "SAVED", "PAYER_ACTION_REQUIRED"].includes(order?.status)) {
      fail(409, "payment_not_approved", "Approve the payment in PayPal or Venmo first, then confirm it here.");
    }
    if (order?.status === "APPROVED" && authorizeError) {
      fail(409, "payment_not_approved", "PayPal or Venmo could not authorize this payment. Try a different payment method or start a new attempt.");
    }
    if (authorizeError) {
      failProvider("confirm_direct_payment_failed", authorizeError, "paypal_unavailable", "PayPal or Venmo could not confirm this payment. Try again shortly.");
    }
    fail(409, "payment_not_approved", "PayPal did not approve this payment. Start a new payment attempt.");
  }
  const confirmed = await supabaseRequest(env, "/rest/v1/rpc/confirm_direct_payment", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_payment_id: payment.paymentId, p_provider_authorization_id: order.authorizationId, p_amount_cents: context.amountCents },
  });
  if (!isPlainObject(confirmed) || typeof confirmed.recorded !== "boolean") {
    fail(502, "direct_payment_invalid_response", "The direct payment confirmation could not be saved.");
  }
  if (!confirmed.recorded) {
    if (confirmed.reason === "not_payable") fail(409, "direct_payment_conflict", "This ride payment changed. Refresh the ride and try again.");
    fail(409, "direct_payment_conflict", "This ride payment could not be confirmed. Refresh the ride and try again.");
  }
  if (confirmed.userId !== user.id) fail(502, "direct_payment_invalid_response", "The direct payment confirmation is invalid.");
  if (confirmed.duplicate !== true) {
    await sendBookingPush(env, bookingId, "ride_requested", { fareCents: context.amountCents, currency: "USD" });
  }
  return { payment: {
    paymentId: payment.paymentId, provider: payment.provider, status: "authorized",
    amountCents: context.amountCents, receiptCode: confirmed.receiptCode || payment.receiptCode,
    providerReference: order.authorizationId,
  }, bookingId, duplicate: confirmed.duplicate === true };
}

async function drainCancellationCharges(env) {
  const secretKey = typeof env.SUPABASE_SECRET_KEY === "string" ? env.SUPABASE_SECRET_KEY.trim() : "";
  if (!currentConfig(env) || !/^sb_secret_/.test(secretKey)) return;
  if (env.CASH_RIDES_ENABLED !== "true" && env.DIRECT_PAYMENTS_ENABLED !== "true") return;
  const claimed = await supabaseRequest(env, "/rest/v1/rpc/claim_cancellation_charges", {
    method: "POST", secretKey, body: { p_limit: 5 },
  });
  if (!Array.isArray(claimed) || claimed.length > 10) return;
  for (const charge of claimed) {
    if (!isPlainObject(charge) || !validUuid(charge.chargeId) || !validUuid(charge.bookingId) ||
      !Number.isSafeInteger(charge.amountCents) || charge.amountCents < 1) continue;
    try {
      let reference;
      if (charge.paymentMethod === "cash") {
        if (typeof charge.stripeCustomerId !== "string" || typeof charge.stripePaymentMethodId !== "string") {
          const error = new Error("Backup payment method is missing.");
          error.permanent = true;
          throw error;
        }
        const result = await chargeStripeBackupPaymentMethod(env, {
          chargeId: charge.chargeId, customerId: charge.stripeCustomerId,
          paymentMethodId: charge.stripePaymentMethodId, amountCents: charge.amountCents, bookingId: charge.bookingId,
        });
        reference = result.paymentIntentId;
      } else if (["paypal", "venmo"].includes(charge.paymentMethod)) {
        if (typeof charge.providerReference !== "string") {
          const error = new Error("Direct payment authorization is missing.");
          error.permanent = true;
          throw error;
        }
        const result = await capturePayPalAuthorization(env, {
          authorizationId: charge.providerReference, amountCents: charge.amountCents, finalCapture: true,
        });
        reference = result.captureId;
      } else {
        const error = new Error("Unsupported cancellation charge method.");
        error.permanent = true;
        throw error;
      }
      const completed = await supabaseRequest(env, "/rest/v1/rpc/complete_cancellation_charge", {
        method: "POST", secretKey, body: { p_charge_id: charge.chargeId, p_provider_reference: reference },
      });
      if (!isPlainObject(completed) || completed.recorded !== true) throw new Error("Cancellation charge receipt was not recorded.");
    } catch (error) {
      const reason = error?.permanent
        ? (String(error.message).includes("Backup") ? "backup_method_missing" : "authorization_missing")
        : paymentFailureReason(error);
      try {
        const failed = await supabaseRequest(env, "/rest/v1/rpc/fail_cancellation_charge", {
          method: "POST", secretKey,
          body: { p_charge_id: charge.chargeId, p_error: reason, p_final: error?.permanent === true },
        });
        if (!isPlainObject(failed)) throw new Error("Cancellation charge retry state is invalid.");
      } catch { /* The claim lease lets a later scheduled run retry. */ }
    }
  }
}

async function drainDirectSettlements(env) {
  const secretKey = typeof env.SUPABASE_SECRET_KEY === "string" ? env.SUPABASE_SECRET_KEY.trim() : "";
  if (!currentConfig(env) || !/^sb_secret_/.test(secretKey) || env.DIRECT_PAYMENTS_ENABLED !== "true") return;
  const claimed = await supabaseRequest(env, "/rest/v1/rpc/claim_direct_settlements", {
    method: "POST", secretKey, body: { p_limit: 5 },
  });
  if (!Array.isArray(claimed) || claimed.length > 10) return;
  for (const item of claimed) {
    if (!isPlainObject(item) || !validUuid(item.queueId) || !validUuid(item.bookingId) || !["capture", "void"].includes(item.kind)) continue;
    try {
      if (!["paypal", "venmo"].includes(item.provider) || typeof item.providerAuthorizationId !== "string") {
        const error = new Error("Direct settlement context is missing.");
        error.permanent = true;
        throw error;
      }
      let reference = "voided";
      if (item.kind === "capture") {
        if (!Number.isSafeInteger(item.amountCents) || item.amountCents < 1) {
          const error = new Error("Direct settlement amount is missing.");
          error.permanent = true;
          throw error;
        }
        const captured = await capturePayPalAuthorization(env, {
          authorizationId: item.providerAuthorizationId, amountCents: item.amountCents, finalCapture: true,
        });
        reference = captured.captureId;
      } else {
        await voidPayPalAuthorization(env, item.providerAuthorizationId);
      }
      const completed = await supabaseRequest(env, "/rest/v1/rpc/complete_direct_settlement", {
        method: "POST", secretKey, body: { p_queue_id: item.queueId, p_provider_reference: reference },
      });
      if (!isPlainObject(completed) || completed.recorded !== true) throw new Error("Direct settlement receipt was not recorded.");
    } catch (error) {
      const reason = error?.permanent ? "settlement_context_missing" : paymentFailureReason(error);
      try {
        const failed = await supabaseRequest(env, "/rest/v1/rpc/fail_direct_settlement", {
          method: "POST", secretKey, body: { p_queue_id: item.queueId, p_error: reason, p_final: false },
        });
        if (!isPlainObject(failed)) throw new Error("Direct settlement retry state is invalid.");
      } catch { /* The claim lease lets a later scheduled run retry. */ }
    }
  }
}

async function releaseNonCardPayment(env, bookingId, paymentMethod) {
  if (!["wallet", "paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(paymentMethod) || !currentConfig(env)) return;
  let released;
  try {
    released = await supabaseRequest(env, "/rest/v1/rpc/release_cancelled_booking_funds", {
      method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_booking_id: bookingId },
    });
  } catch { return; }
  if (isPlainObject(released) && released.queuedVoid === true) {
    try { await drainDirectSettlements(env); } catch { /* The durable queue retries on schedule. */ }
  }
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
  requireStripeKey(env);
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

async function handleTipStripeEvent(env, event, object, refundContext = null) {
  let tipId = object.metadata?.steadlane_tip_id;
  let attemptId = object.metadata?.steadlane_tip_attempt_id;
  let paymentIntentId = event.type === "charge.refunded" ? stripeEventId(object.payment_intent) : object.id;
  let amountCents = Number.isSafeInteger(object.amount) ? object.amount : null;
  if (event.type === "charge.refunded" && paymentIntentId) {
    const context = refundContext || await supabaseRequest(env, "/rest/v1/rpc/get_ride_tip_event_context", {
      method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_payment_intent_id: paymentIntentId },
    });
    if (!isPlainObject(context) || context.found !== true) return { received: true, ignored: true };
    tipId = context.tipId;
    attemptId = context.attemptId;
    amountCents = context.amountCents;
  }
  if (!validUuid(tipId) || !validUuid(attemptId) || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId || "") || !Number.isSafeInteger(amountCents)) {
    return { received: true, ignored: true };
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/apply_ride_tip_stripe_event", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: {
      p_event_id: event.id,
      p_event_type: event.type,
      p_tip_id: tipId,
      p_attempt_id: attemptId,
      p_payment_intent_id: paymentIntentId,
      p_amount_cents: amountCents,
      p_currency: typeof object.currency === "string" ? object.currency.toLowerCase() : "usd",
      p_capture_method: typeof object.capture_method === "string" ? object.capture_method : null,
      p_intent_status: typeof object.status === "string" ? object.status : null,
      p_amount_received_cents: Number.isSafeInteger(object.amount_received) ? object.amount_received : null,
      p_amount_refunded_cents: Number.isSafeInteger(object.amount_refunded) ? object.amount_refunded : null,
      p_event_created_at: new Date(event.created * 1000).toISOString(),
    },
  });
  if (!isPlainObject(result) || typeof result.duplicate !== "boolean" || typeof result.queuedForSettlement !== "boolean") {
    fail(502, "tip_invalid_response", "The tip payment notification could not be recorded.");
  }
  if (result.queuedForSettlement && tipSettlementProcessorEnabled(env)) {
    // The webhook event is durably recorded before settlement. If this inline
    // attempt fails, the scheduled queue drain will retry without asking Stripe
    // to resend a payment event.
    try { await drainPendingRideTipTransfers(env); } catch { /* The transfer stays queued for the scheduled retry. */ }
  }
  return { received: true, duplicate: result.duplicate, settlementQueued: result.queuedForSettlement };
}

function tipSettlementProcessorEnabled(env) {
  const stripeSecret = typeof env.STRIPE_SECRET_KEY === "string" ? env.STRIPE_SECRET_KEY.trim() : "";
  const supabaseSecret = typeof env.SUPABASE_SECRET_KEY === "string" ? env.SUPABASE_SECRET_KEY.trim() : "";
  return featureEnabled(env, "STRIPE_TIP_SETTLEMENT_ENABLED") &&
    /^sk_test_[A-Za-z0-9_]{20,}$/.test(stripeSecret) &&
    supabaseSecret.startsWith("sb_secret_") &&
    currentConfig(env) !== null;
}

async function recordTipTransferRetry(env, claim, failureCode) {
  try {
    await supabaseRequest(env, "/rest/v1/rpc/retry_ride_tip_transfer", {
      method: "POST",
      secretKey: requireSupabaseSecretKey(env),
      body: {
        p_attempt_id: claim.paymentAttemptId,
        p_claim_token: claim.claimToken,
        p_failure_code: failureCode,
      },
    });
  } catch {
    // An unrecorded retry becomes eligible when its database lease expires.
  }
}

async function drainPendingRideTipTransfers(env) {
  if (!tipSettlementProcessorEnabled(env)) return { skipped: true, processed: 0 };
  const claimsResponse = await supabaseRequest(env, "/rest/v1/rpc/claim_pending_ride_tip_transfers", {
    method: "POST",
    secretKey: requireSupabaseSecretKey(env),
    body: { p_limit: 10 },
  });
  if (!isPlainObject(claimsResponse) || typeof claimsResponse.settlementEnabled !== "boolean" ||
    !Array.isArray(claimsResponse.claims) || claimsResponse.claims.length > 10) {
    throw new Error("The tip settlement queue returned an invalid response.");
  }
  if (!claimsResponse.settlementEnabled) return { skipped: true, processed: 0 };

  let processed = 0;
  for (const claim of claimsResponse.claims) {
    if (!isPlainObject(claim) || !validUuid(claim.paymentAttemptId) || !validUuid(claim.bookingId) ||
      !validUuid(claim.claimToken) || !Number.isSafeInteger(claim.amountCents) ||
      claim.amountCents < 50 || claim.amountCents > 10_000 ||
      typeof claim.connectedAccountId !== "string" || !/^acct_[A-Za-z0-9]+$/.test(claim.connectedAccountId)) {
      throw new Error("The tip settlement queue returned invalid transfer details.");
    }

    let transfer;
    try {
      transfer = await createStripeTipTransfer(env, {
        paymentAttemptId: claim.paymentAttemptId,
        bookingId: claim.bookingId,
        connectedAccountId: claim.connectedAccountId,
        amountCents: claim.amountCents,
      });
    } catch (error) {
      const failureCode = error instanceof Error && error.message.includes("did not confirm")
        ? "transfer_invalid_response"
        : "stripe_unavailable";
      await recordTipTransferRetry(env, claim, failureCode);
      continue;
    }

    try {
      const completed = await supabaseRequest(env, "/rest/v1/rpc/complete_ride_tip_transfer", {
        method: "POST",
        secretKey: requireSupabaseSecretKey(env),
        body: {
          p_attempt_id: claim.paymentAttemptId,
          p_claim_token: claim.claimToken,
          p_transfer_id: transfer.transferId,
        },
      });
      if (isPlainObject(completed) && completed.recorded === true && completed.status === "transferred") {
        processed += 1;
      } else if (!isPlainObject(completed) || completed.recorded !== false || completed.status !== "stale_claim") {
        await recordTipTransferRetry(env, claim, "storage_unavailable");
      }
    } catch {
      await recordTipTransferRetry(env, claim, "storage_unavailable");
    }
  }
  return { skipped: false, processed };
}

async function handlePayPalWebhook(request, env) {
  if (!paypalConfigured(env)) {
    fail(503, "paypal_webhook_not_configured", "The payment notification endpoint is not configured yet.");
  }
  const rawBody = await readStripeWebhookBody(request);
  let event;
  try {
    event = await verifyPayPalWebhook(env, request.headers, rawBody);
  } catch (cause) {
    logProviderFailure("paypal_webhook_verify_failed", cause);
    fail(400, "invalid_paypal_webhook", "The PayPal notification could not be verified.");
  }
  const resource = event.resource;
  const providerHint = isPlainObject(resource.payment_source) && Object.hasOwn(resource.payment_source, "venmo") ? "venmo" : "paypal";
  const recorded = await supabaseRequest(env, "/rest/v1/rpc/record_direct_payment_event", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: {
      p_event_id: event.id.slice(0, 160), p_provider: providerHint,
      p_event_type: event.event_type.slice(0, 80),
      p_provider_reference: typeof resource.id === "string" ? resource.id.slice(0, 160) : null,
      p_payload: { id: event.id, event_type: event.event_type },
    },
  });
  if (!isPlainObject(recorded) || typeof recorded.recorded !== "boolean") {
    fail(502, "direct_payment_invalid_response", "The PayPal notification could not be recorded.");
  }
  if (recorded.duplicate === true) return { received: true, duplicate: true, ignored: true };
  if (!["CHECKOUT.ORDER.APPROVED", "PAYMENT.CAPTURE.COMPLETED"].includes(event.event_type)) {
    return { received: true, ignored: true };
  }
  const orderId = event.event_type === "CHECKOUT.ORDER.APPROVED"
    ? resource.id
    : resource.supplementary_data?.related_ids?.order_id;
  if (typeof orderId !== "string" || !/^[A-Za-z0-9-]{6,40}$/.test(orderId)) return { received: true, ignored: true };
  let context = null;
  for (const provider of ["paypal", "venmo"]) {
    const found = await supabaseRequest(env, "/rest/v1/rpc/get_direct_payment_context_by_order", {
      method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_provider: provider, p_order_id: orderId },
    });
    if (!isPlainObject(found) || typeof found.found !== "boolean") {
      fail(502, "direct_payment_invalid_response", "The PayPal order status could not be loaded.");
    }
    if (found.found) { context = found; break; }
  }
  if (!context) return { received: true, ignored: true };
  if (context.purpose === "wallet_topup") {
    if (context.status !== "pending") return { received: true, ignored: true };
    let capture;
    try {
      capture = await finalizePayPalTopupOrder(env, orderId);
    } catch (cause) {
      if (cause?.paymentPending) return { received: true, ignored: true };
      logProviderFailure("paypal_webhook_topup_failed", cause);
      fail(502, "paypal_unavailable", "The wallet top-up could not be completed yet.");
    }
    const saved = await supabaseRequest(env, "/rest/v1/rpc/complete_wallet_topup", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_topup_id: context.topupId, p_provider: context.provider, p_provider_reference: capture.captureId, p_amount_cents: context.amountCents },
    });
    if (!isPlainObject(saved) || saved.recorded !== true) fail(502, "wallet_invalid_response", "The wallet top-up receipt could not be saved.");
    return { received: true };
  }
  if (context.purpose === "ride") {
    if (context.status !== "pending") return { received: true, ignored: true };
    let confirmed;
    try {
      confirmed = await settlePayPalRideFromOrder(env, context);
    } catch (cause) {
      logProviderFailure("paypal_webhook_ride_failed", cause);
      fail(502, "paypal_unavailable", "The ride payment could not be confirmed yet.");
    }
    if (!isPlainObject(confirmed) || typeof confirmed.recorded !== "boolean") {
      fail(502, "direct_payment_invalid_response", "The ride payment could not be confirmed yet.");
    }
    if (confirmed.recorded && confirmed.duplicate !== true) {
      await sendBookingPush(env, context.bookingId, "ride_requested", { fareCents: context.amountCents, currency: "USD" });
    }
    return { received: true };
  }
  return { received: true, ignored: true };
}

async function listPendingDirectVerifications(env, user) {
  await requireOwnerAccess(env, user);
  const result = await supabaseRequest(env, "/rest/v1/rpc/list_pending_direct_verifications", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: {},
  });
  if (!Array.isArray(result) || result.length > 100) {
    fail(502, "direct_payment_invalid_response", "Pending manual payments could not be loaded.");
  }
  return { verifications: result };
}

async function verifyCashAppPayment(request, env, user, verificationId) {
  await requireOwnerAccess(env, user);
  if (!validUuid(verificationId)) fail(400, "invalid_verification_id", "The payment verification ID is invalid.");
  const body = await readJson(request);
  if (Object.keys(body).some((key) => !["kind", "approve"].includes(key)) ||
    !["ride", "wallet_topup"].includes(body.kind) || typeof body.approve !== "boolean") {
    fail(400, "invalid_verification", "Choose the payment type and approve or reject it.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/resolve_cash_app_verification", {
    method: "POST", secretKey: requireSupabaseSecretKey(env),
    body: { p_kind: body.kind, p_id: verificationId, p_approve: body.approve, p_verified_by: user.id },
  });
  if (!isPlainObject(result) || typeof result.resolved !== "boolean") {
    fail(502, "direct_payment_invalid_response", "The payment could not be verified.");
  }
  if (!result.resolved) fail(409, "verification_not_pending", "This payment is no longer waiting for review.");
  if (result.kind === "ride" && result.approved === true) {
    await sendBookingPush(env, result.bookingId, "ride_requested", { fareCents: result.amountCents, currency: "USD" });
  }
  return { verification: result };
}

async function getDriverLedger(env, user) {
  const profile = await getProfile(user, env);
  if (profile.role !== "driver") fail(403, "driver_required", "Invited driver access is required for this action.");
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_driver_ledger", {
    method: "POST", accessToken: user.token, body: {},
  });
  if (!isPlainObject(result) || !Number.isSafeInteger(result.balanceOwedCents) || !Array.isArray(result.entries) || result.entries.length > 100) {
    fail(502, "ledger_invalid_response", "The driver ledger could not be loaded.");
  }
  return { ledger: { balanceOwedCents: result.balanceOwedCents, entries: result.entries } };
}

const STRIPE_DISPUTE_STATUSES = new Set([
  "warning_needs_response", "warning_under_review", "warning_closed",
  "needs_response", "under_review", "won", "lost", "charge_refunded",
]);

function stripeUnixSeconds(value) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 8_640_000_000) return null;
  const date = new Date(value * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function stripeChargeId(object) {
  if (typeof object?.charge === "string" && /^(ch|py)_[A-Za-z0-9]+$/.test(object.charge)) return object.charge;
  if (isPlainObject(object?.charge) && typeof object.charge.id === "string" && /^(ch|py)_[A-Za-z0-9]+$/.test(object.charge.id)) {
    return object.charge.id;
  }
  return null;
}

async function recordPaymentRiskEvent(env, payload) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/record_stripe_payment_risk_event", {
    method: "POST", secretKey: requireSupabaseSecretKey(env), body: payload,
  });
  if (!isPlainObject(result) || result.recorded !== true ||
    typeof result.duplicate !== "boolean" || typeof result.applied !== "boolean") {
    fail(502, "payment_risk_invalid_response", "The payment alert could not be recorded.");
  }
  return result;
}

async function notifyOwnerPaymentRisk(env, kind, subject, details, instruction) {
  const safeDetails = String(details).replace(/\s+/g, " ").trim().slice(0, 600);
  await logOperationalAlert(env, "payment_risk", `${kind}: ${safeDetails}`);
  const settings = supportAlertSettings(env);
  if (!settings) return;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: SUPPORT_ALERT_FROM,
        to: [settings.recipient],
        subject,
        text: ["Steadlane payment alert", "", safeDetails, "", String(instruction).slice(0, 300)].join("\n"),
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) console.error(JSON.stringify({ event: "steadlane_payment_risk_alert_failed", kind }));
  } catch {
    console.error(JSON.stringify({ event: "steadlane_payment_risk_alert_failed", kind }));
  }
}

async function handleDisputeStripeEvent(env, event, object) {
  const disputeId = typeof object.id === "string" && /^dp_[A-Za-z0-9]+$/.test(object.id) ? object.id : null;
  const status = typeof object.status === "string" && STRIPE_DISPUTE_STATUSES.has(object.status) ? object.status : null;
  const paymentIntentId = stripeEventId(object.payment_intent);
  const amountCents = Number.isSafeInteger(object.amount) && object.amount >= 0 && object.amount <= 100_000_000 ? object.amount : null;
  const currency = typeof object.currency === "string" && /^[a-z]{3}$/.test(object.currency) ? object.currency : null;
  const reason = typeof object.reason === "string" && object.reason.length <= 100 ? object.reason : null;
  const evidenceDueBy = stripeUnixSeconds(object.evidence_details?.due_by);
  const openedAt = stripeUnixSeconds(object.created);
  const eventStage = event.type.slice("charge.dispute.".length);
  if (!disputeId || !status || amountCents === null || !currency || !["created", "updated", "closed"].includes(eventStage)) {
    return { received: true, ignored: true };
  }
  const result = await recordPaymentRiskEvent(env, {
    p_event_id: event.id,
    p_event_type: event.type,
    p_kind: "dispute",
    p_source_id: disputeId,
    p_payment_intent_id: paymentIntentId,
    p_charge_id: stripeChargeId(object),
    p_amount_cents: amountCents,
    p_currency: currency,
    p_reason: reason,
    p_status: status,
    p_evidence_due_by: evidenceDueBy,
    p_opened_at: openedAt,
    p_livemode: event.livemode,
    p_event_created_at: new Date(event.created * 1000).toISOString(),
  });
  const closed = ["won", "lost", "warning_closed", "charge_refunded"].includes(status);
  const shouldAlert = result.applied === true && (
    eventStage !== "updated" ||
    (status === "needs_response" && typeof result.previousStatus === "string" && result.previousStatus !== status)
  );
  if (shouldAlert) {
    const due = evidenceDueBy && !closed ? ` Evidence is due ${evidenceDueBy.slice(0, 10)}.` : "";
    const booking = validUuid(result.bookingId) ? ` Booking ${result.bookingId}.` : " No booking matched this payment.";
    await notifyOwnerPaymentRisk(
      env,
      "dispute",
      closed ? `Steadlane Stripe dispute closed: ${status}` : "Steadlane Stripe dispute needs a response",
      `${disputeId} is ${status} for ${(amountCents / 100).toFixed(2)} ${currency.toUpperCase()} (${reason || "unknown reason"}).${due}${booking}`,
      closed ? "Review the outcome and fees in the Stripe Dashboard under Disputes." : "Respond in the Stripe Dashboard under Disputes.",
    );
  }
  return { received: true, duplicate: result.duplicate, applied: result.applied };
}

async function handleEarlyFraudWarningStripeEvent(env, event, object) {
  const sourceId = typeof object.id === "string" && /^issfr_[A-Za-z0-9]+$/.test(object.id) ? object.id : null;
  const fraudType = typeof object.fraud_type === "string" && object.fraud_type.length <= 80 ? object.fraud_type : null;
  const openedAt = stripeUnixSeconds(object.created);
  if (!sourceId || !fraudType || !openedAt) return { received: true, ignored: true };
  const chargeId = stripeChargeId(object);
  const result = await recordPaymentRiskEvent(env, {
    p_event_id: event.id,
    p_event_type: event.type,
    p_kind: "early_fraud_warning",
    p_source_id: sourceId,
    p_payment_intent_id: null,
    p_charge_id: chargeId,
    p_amount_cents: null,
    p_currency: null,
    p_reason: fraudType,
    p_status: "open",
    p_evidence_due_by: null,
    p_opened_at: openedAt,
    p_livemode: event.livemode,
    p_event_created_at: new Date(event.created * 1000).toISOString(),
  });
  if (result.applied === true) {
    await notifyOwnerPaymentRisk(
      env,
      "early_fraud_warning",
      "Steadlane Stripe early fraud warning",
      `${sourceId} reports ${fraudType} on charge ${chargeId || "unknown"}.`,
      "Refund the charge if it is still open to prevent a dispute. Review it in the Stripe Dashboard under Radar.",
    );
  }
  return { received: true, duplicate: result.duplicate, applied: result.applied };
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
      env.STRIPE_WEBHOOK_SECRET.trim(), Date.now(), liveRides(env),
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
    "charge.dispute.created",
    "charge.dispute.updated",
    "charge.dispute.closed",
    "radar.early_fraud_warning.created",
    "account.updated",
  ]);
  if (!supportedEvents.has(event.type)) return { received: true, ignored: true };

  const object = event.data.object;
  if (
    typeof event.id !== "string" || !/^evt_[A-Za-z0-9]+$/.test(event.id) ||
    event.livemode !== liveRides(env) ||
    !Number.isSafeInteger(event.created) || event.created < 0 || event.created > Math.floor(Date.now() / 1000) + 300 ||
    !isPlainObject(object)
  ) {
    fail(400, "invalid_stripe_event", "The payment notification is invalid.");
  }
  if (liveRides(env) && (event.type === "account.updated" || event.type.startsWith("checkout.") ||
      object.livemode !== true)) return { received: true, ignored: true };
  if (event.type === "account.updated") {
    if (typeof object.id !== "string" || !/^acct_[A-Za-z0-9]+$/.test(object.id)) return { received: true, ignored: true };
    const synced = await supabaseRequest(env, "/rest/v1/rpc/sync_driver_stripe_connect_account", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: {
        p_account_id: object.id,
        p_details_submitted: object.details_submitted === true,
        p_payouts_enabled: object.payouts_enabled === true,
        p_transfers_active: object.capabilities?.transfers === "active",
      },
    });
    if (!isPlainObject(synced) || typeof synced.recorded !== "boolean") {
      fail(502, "connect_invalid_response", "The payout account update could not be recorded.");
    }
    if (synced.recorded && tipSettlementProcessorEnabled(env)) {
      try { await drainPendingRideTipTransfers(env); } catch { /* The scheduled queue drain retries any pending settlement. */ }
    }
    return { received: true, ignored: !synced.recorded };
  }
  if (typeof object.metadata?.steadlane_wallet_topup_id === "string" &&
    ["payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.canceled"].includes(event.type)) {
    const topupId = object.metadata.steadlane_wallet_topup_id;
    if (!validUuid(topupId) || object.livemode !== liveRides(env) || object.currency !== "usd" ||
      !/^pi_[A-Za-z0-9]+$/.test(object.id) || object.capture_method !== "automatic" ||
      ![2500, 5000, 10000].includes(object.amount)) {
      return { received: true, ignored: true };
    }
    if (event.type === "payment_intent.succeeded") {
      if (object.status !== "succeeded" || object.amount_received !== object.amount) {
        fail(400, "invalid_wallet_topup", "Invalid wallet top-up payment.");
      }
      const saved = await supabaseRequest(env, "/rest/v1/rpc/complete_wallet_topup", {
        method: "POST", secretKey: requireSupabaseSecretKey(env),
        body: { p_topup_id: topupId, p_provider: "stripe", p_provider_reference: object.id, p_amount_cents: object.amount },
      });
      if (!isPlainObject(saved) || saved.recorded !== true) {
        fail(502, "wallet_invalid_response", "The wallet top-up receipt could not be saved.");
      }
      return { received: true };
    }
    const saved = await supabaseRequest(env, "/rest/v1/rpc/fail_wallet_topup", {
      method: "POST", secretKey: requireSupabaseSecretKey(env),
      body: { p_topup_id: topupId, p_provider: "stripe" },
    });
    if (!isPlainObject(saved) || typeof saved.recorded !== "boolean") {
      fail(502, "wallet_invalid_response", "The wallet top-up status could not be saved.");
    }
    return { received: true };
  }
  if (validUuid(object.metadata?.steadlane_extra_time)) {
    const refund = event.type === "charge.refunded";
    if (event.type === "payment_intent.payment_failed") {
      if (object.livemode !== liveRides(env) || object.currency !== "usd" || object.capture_method !== "automatic" ||
          !/^pi_[A-Za-z0-9]+$/.test(object.id) || !Number.isSafeInteger(object.amount) || object.amount < 50 ||
          object.status !== "requires_payment_method" || !object.last_payment_error) {
        return { received: true, ignored: true };
      }
      const saved = await extraTimeRecord(env, "failed", object.metadata.steadlane_extra_time, null, object.id, object.amount);
      if (!saved?.recorded) fail(409, "time_payment_mismatch", "Payment does not match the ride.");
      return { received: true };
    }
    if (!refund && event.type !== "payment_intent.succeeded") return { received: true, ignored: true };
    const id = refund ? stripeEventId(object.payment_intent) : object.id;
    const amount = refund ? object.amount_refunded : object.amount_received;
    if (object.livemode !== liveRides(env) || object.currency !== "usd" || !/^pi_[A-Za-z0-9]+$/.test(id) ||
        !Number.isSafeInteger(amount) || amount < 1 || (!refund && (object.status !== "succeeded" ||
        object.capture_method !== "automatic" || amount !== object.amount))) {
      fail(400, "invalid_time_payment", "Invalid extra time payment.");
    }
    const saved = await extraTimeRecord(env, refund ? "refund" : "paid", object.metadata.steadlane_extra_time, null, id, amount);
    if (!saved?.recorded) fail(409, "time_payment_mismatch", "Payment does not match the ride.");
    return { received: true };
  }
  if (event.type.startsWith("payment_intent.") && validUuid(object.metadata?.steadlane_tip_id)) {
    if (!new Set([
      "payment_intent.succeeded",
      "payment_intent.payment_failed",
      "payment_intent.canceled",
    ]).has(event.type)) return { received: true, ignored: true };
    return handleTipStripeEvent(env, event, object);
  }
  if (event.type === "charge.refunded") {
    const paymentIntentId = stripeEventId(object.payment_intent);
    if (paymentIntentId) {
      const context = await supabaseRequest(env, "/rest/v1/rpc/get_ride_tip_event_context", {
        method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_payment_intent_id: paymentIntentId },
      });
      if (!isPlainObject(context) || typeof context.found !== "boolean") {
        fail(502, "tip_invalid_response", "The refund notification could not be checked.");
      }
      if (context.found) return handleTipStripeEvent(env, event, object, context);
    }
  }
  if (event.type.startsWith("charge.dispute.")) return handleDisputeStripeEvent(env, event, object);
  if (event.type === "radar.early_fraud_warning.created") return handleEarlyFraudWarningStripeEvent(env, event, object);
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
  if (
    event.type === "payment_intent.succeeded" &&
    validUuid(result.booking_id) &&
    typeof fields.p_payment_intent_id === "string" &&
    Number.isSafeInteger(fields.p_amount_received_cents) && fields.p_amount_received_cents > 0
  ) {
    try {
      await recordBookingStripeFee(env, result.booking_id, fields.p_payment_intent_id, fields.p_amount_received_cents);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      fail(502, "stripe_fee_unavailable", "The Stripe processing fee could not be saved. Stripe will retry.");
    }
  }
  if (
    result.duplicate === false && result.applied === true && result.cancel_payment_intent !== true &&
    event.type === "payment_intent.amount_capturable_updated" &&
    validUuid(result.booking_id) &&
    Number.isSafeInteger(fields.p_amount_cents) && fields.p_amount_cents > 0
  ) {
    await sendBookingPush(env, result.booking_id, "ride_requested", {
      fareCents: fields.p_amount_cents,
      currency: typeof fields.p_currency === "string" && /^[a-z]{3}$/i.test(fields.p_currency)
        ? fields.p_currency.toUpperCase()
        : undefined,
    });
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

const TRIP_SHARE_CSS = [
  ":root { color-scheme: light; }",
  "* { box-sizing: border-box; }",
  "body { margin: 0; background: #f4f6f4; color: #17201c; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; line-height: 1.5; }",
  ".trip-share { width: min(100% - 2rem, 34rem); margin: 2rem auto; padding-bottom: 2rem; }",
  ".trip-share__brand { margin: 0 0 1.5rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #1e4a3a; }",
  ".trip-share__eyebrow { margin: 0; font-size: .875rem; color: #4a5c52; }",
  ".trip-share__status { margin: .25rem 0 .5rem; font-size: 2rem; line-height: 1.15; }",
  ".trip-share__updated { margin: 0 0 1.5rem; font-size: .875rem; color: #4a5c52; }",
  ".trip-share__card { background: #fff; border: 1px solid #d8e2db; border-radius: 12px; padding: 1rem 1.25rem; margin-bottom: 1rem; }",
  ".trip-share__card h2 { margin: 0 0 .5rem; font-size: 1rem; }",
  ".trip-share__card dl, .trip-share__card p { margin: 0; }",
  ".trip-share__card dl div + div { margin-top: .75rem; }",
  ".trip-share__card dt { font-size: .8125rem; color: #4a5c52; }",
  ".trip-share__card dd { margin: .125rem 0 0; overflow-wrap: anywhere; }",
  ".trip-share__notice { font-size: .875rem; color: #4a5c52; }",
  ".trip-share__call { display: inline-block; margin-top: .5rem; padding: .75rem 1.25rem; border-radius: 999px; background: #a61b1b; color: #fff; font-weight: 700; text-decoration: none; }",
].join("\n");

const TRIP_SHARE_STATUS_LABELS = new Map([
  ["pending", "Waiting for a driver"],
  ["assigned", "Driver assigned"],
  ["driver_en_route", "Driver on the way"],
  ["arrived", "Driver has arrived"],
  ["in_progress", "Ride in progress"],
  ["completed", "Ride completed"],
  ["cancelled", "Ride cancelled"],
]);

function alertWebhookUrl(env) {
  const raw = typeof env?.ALERT_WEBHOOK_URL === "string" ? env.ALERT_WEBHOOK_URL.trim() : "";
  if (raw.length < 8 || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

let lastClientErrorAlertAt = 0;

async function allowClientErrorAlert(env) {
  const now = Date.now();
  if (now - lastClientErrorAlertAt < 60_000) return false;
  const cache = edgeCache();
  if (cache) {
    try {
      const key = new Request("https://steadlane.internal/alert/client-error", { method: "GET" });
      if (await cache.match(key)) return false;
      await cache.put(key, new Response("1", {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=60" },
      }));
    } catch {
      // Fall back to the in-isolate cooldown below.
    }
  }
  lastClientErrorAlertAt = now;
  return true;
}

async function logOperationalAlert(env, kind, message) {
  const safeKind = String(kind).slice(0, 60);
  const safeMessage = String(message).replace(/\s+/g, " ").trim().slice(0, 300);
  console.error(JSON.stringify({ event: "steadlane_alert", kind: safeKind, message: safeMessage }));
  const webhook = alertWebhookUrl(env);
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `Steadlane alert [${safeKind}]: ${safeMessage}` }),
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
  } catch {
    // Alert delivery is best-effort. The structured log is always written first.
  }
}

function edgeCache() {
  try {
    return typeof caches !== "undefined" && caches && typeof caches.default === "object" && caches.default !== null
      ? caches.default
      : null;
  } catch {
    return null;
  }
}

function addressBudgetLimit(env) {
  if (String(env?.ADDRESS_DAILY_LIMIT ?? "") === "0") return 0;
  const parsed = Number(env?.ADDRESS_DAILY_LIMIT);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_ADDRESS_DAILY_LIMIT;
}

async function consumeAddressBudget(env) {
  const limit = addressBudgetLimit(env);
  const cache = edgeCache();
  if (limit === 0 || !cache) return true;
  try {
    const now = Date.now();
    const date = new Date(now);
    const day = date.toISOString().slice(0, 10);
    const nextMidnightUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
    const ttl = Math.max(60, Math.ceil((nextMidnightUtc - now) / 1000) + 3600);
    const key = new Request(`https://steadlane.internal/address-budget/${day}`, { method: "GET" });
    const cached = await cache.match(key);
    let used = 0;
    if (cached) {
      const text = (await cached.text()).trim();
      const parsed = text.length <= MAX_ADDRESS_BUDGET_TEXT_BYTES ? Number(text) : Number.NaN;
      if (Number.isInteger(parsed) && parsed >= 0) used = parsed;
    }
    if (used >= limit) return false;
    await cache.put(key, new Response(String(used + 1), {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": `public, max-age=${ttl}` },
    }));
    return true;
  } catch {
    // Budget tracking is best-effort and must never break address search.
    return true;
  }
}

async function cachedAddressSearch(request, env) {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") || "").trim();
  const mode = url.searchParams.get("mode") || "autocomplete";
  if (query.length < 2 || query.length > 160 || /[\u0000-\u001f]/.test(query) || (mode !== "autocomplete" && mode !== "full")) {
    return searchAddresses(request, env);
  }
  const cache = edgeCache();
  if (!cache) return searchAddresses(request, env);
  const key = new Request(`https://steadlane.internal/api/address-cache?q=${encodeURIComponent(query.toLowerCase())}&mode=${mode}`, { method: "GET" });
  try {
    const hit = await cache.match(key);
    if (hit) {
      const payload = await hit.json().catch(() => null);
      if (isPlainObject(payload) && Array.isArray(payload.suggestions)) return payload;
    }
  } catch {
    // Fall through to a fresh lookup.
  }
  const result = await searchAddresses(request, env);
  try {
    await cache.put(key, new Response(JSON.stringify(result), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${ADDRESS_CACHE_TTL_SECONDS}` },
    }));
  } catch {
    // Caching is best-effort.
  }
  return result;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value) {
  if (typeof value !== "string" || !value.length || value.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

async function hmacSha256(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

async function boardingPinToken(secret, pin) {
  return bytesToBase64Url(await hmacSha256(secret, `steadlane-boarding-token-v1:${pin}`));
}

async function boardingPinKey(secret) {
  return crypto.subtle.importKey("raw", await hmacSha256(secret, "steadlane-boarding-encryption-v1"),
    { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealBoardingPin(secret, riderId, pin) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv,
    additionalData: new TextEncoder().encode(`steadlane-boarding-v1:${riderId}`) },
  await boardingPinKey(secret), new TextEncoder().encode(pin)));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv);
  combined.set(cipher, iv.length);
  return bytesToBase64Url(combined);
}

async function openBoardingPin(secret, riderId, sealed) {
  const bytes = base64UrlToBytes(sealed);
  if (!bytes || bytes.length !== 34) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12),
      additionalData: new TextEncoder().encode(`steadlane-boarding-v1:${riderId}`) },
    await boardingPinKey(secret), bytes.slice(12));
    const pin = new TextDecoder("utf-8", { fatal: true }).decode(plain);
    return /^\d{6}$/.test(pin) ? pin : null;
  } catch {
    return null;
  }
}

function constantTimeBytesEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

function tripSafetySecret(env) {
  const dedicated = typeof env?.TRIP_SHARE_SECRET === "string" ? env.TRIP_SHARE_SECRET.trim() : "";
  if (dedicated.length >= 32) return dedicated;
  const fallback = typeof env?.SUPABASE_SECRET_KEY === "string" ? env.SUPABASE_SECRET_KEY.trim() : "";
  if (/^sb_secret_[A-Za-z0-9_-]{12,}$/.test(fallback)) return fallback;
  fail(503, "trip_safety_unavailable", "Trip sharing is not configured yet.");
}

async function tripShareSigningKey(secret) {
  return bytesToBase64Url(await hmacSha256(secret, "steadlane-trip-share-v1"));
}

async function tripShareEncryptionKey(secret) {
  const keyBytes = await hmacSha256(secret, "steadlane-trip-share-enc-v1");
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function sealTripShareRoute(secret, bookingId, exp, route) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const addedData = new TextEncoder().encode(`${bookingId}.${exp}`);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: addedData },
    await tripShareEncryptionKey(secret),
    new TextEncoder().encode(JSON.stringify(route)),
  ));
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv);
  combined.set(cipher, iv.length);
  return bytesToBase64Url(combined);
}

async function openTripShareRoute(secret, bookingId, exp, sealed) {
  const bytes = base64UrlToBytes(sealed);
  if (!bytes || bytes.length < 28 || bytes.length > 4096) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(`${bookingId}.${exp}`) },
      await tripShareEncryptionKey(secret),
      bytes.slice(12),
    );
    const route = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain));
    if (!isPlainObject(route) || Object.keys(route).some((key) => !["p", "d", "t"].includes(key)) ||
        (route.p !== undefined && (typeof route.p !== "string" || route.p.length > MAX_LABEL_LENGTH)) ||
        (route.d !== undefined && (typeof route.d !== "string" || route.d.length > MAX_LABEL_LENGTH)) ||
        (route.t !== undefined && route.t !== null && (typeof route.t !== "string" || !Number.isFinite(Date.parse(route.t))))) {
      return null;
    }
    return route;
  } catch {
    return null;
  }
}

async function signTripSharePayload(secret, payload) {
  const payloadPart = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256(await tripShareSigningKey(secret), payloadPart);
  return `${payloadPart}.${bytesToBase64Url(signature)}`;
}

async function verifyTripShareToken(secret, token) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 2) return { error: "invalid" };
  const [payloadPart, signaturePart] = parts;
  const payloadBytes = base64UrlToBytes(payloadPart);
  const signatureBytes = base64UrlToBytes(signaturePart);
  if (!payloadBytes || !signatureBytes || signatureBytes.length !== 32) return { error: "invalid" };
  const expected = await hmacSha256(await tripShareSigningKey(secret), payloadPart);
  if (!constantTimeBytesEqual(signatureBytes, expected)) return { error: "invalid" };
  let payload;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes));
  } catch {
    return { error: "invalid" };
  }
  if (!isPlainObject(payload) || Object.keys(payload).some((key) => !["v", "b", "exp", "c"].includes(key)) ||
      payload.v !== 1 || !validUuid(payload.b) || !Number.isSafeInteger(payload.exp) || payload.exp < 1 ||
      typeof payload.c !== "string" || payload.c.length < 1 || payload.c.length > 4096) {
    return { error: "invalid" };
  }
  if (payload.exp <= Math.floor(Date.now() / 1000)) return { error: "expired" };
  const route = await openTripShareRoute(secret, payload.b, payload.exp, payload.c);
  if (!route) return { error: "invalid" };
  return { payload: { v: 1, b: payload.b, exp: payload.exp, ...route } };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[character]));
}

function formatEasternDateTime(value) {
  if (typeof value !== "string" || !value) return "Not available";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not available";
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function tripShareHtmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

function buildTripShareHtml({ status, pickupLabel, destinationLabel, pickupAt, driverName, vehicle, expiresAt }) {
  const statusLabel = TRIP_SHARE_STATUS_LABELS.get(status) || "Trip status unavailable";
  const driverSection = driverName || vehicle
    ? `\n    <section class="trip-share__card" aria-labelledby="driver-heading">\n      <h2 id="driver-heading">Driver</h2>\n      ${driverName ? `<p>${escapeHtml(driverName)}</p>` : ""}\n      ${vehicle ? `<p>${escapeHtml(vehicle)}</p>` : ""}\n    </section>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="refresh" content="20">
  <title>Steadlane trip status</title>
  <link rel="stylesheet" href="/trip-share.css">
</head>
<body>
  <main class="trip-share">
    <p class="trip-share__brand">Steadlane</p>
    <p class="trip-share__eyebrow">Shared trip status</p>
    <h1 class="trip-share__status">${escapeHtml(statusLabel)}</h1>
    <p class="trip-share__updated">This page refreshes every 20 seconds. Last checked ${escapeHtml(formatEasternDateTime(new Date().toISOString()))}.</p>
    <section class="trip-share__card" aria-labelledby="route-heading">
      <h2 id="route-heading">Route</h2>
      <dl>
        <div><dt>Pickup</dt><dd>${escapeHtml(pickupLabel)}</dd></div>
        <div><dt>Pickup time</dt><dd>${escapeHtml(formatEasternDateTime(pickupAt))}</dd></div>
        <div><dt>Destination</dt><dd>${escapeHtml(destinationLabel)}</dd></div>
      </dl>
    </section>${driverSection}
    <p class="trip-share__notice">This link is for a trusted contact. It expires ${escapeHtml(formatEasternDateTime(expiresAt))} and does not show the rider's name, email, or phone number.</p>
    <a class="trip-share__call" href="tel:911">Call 911 for an emergency</a>
  </main>
</body>
</html>`;
}

function tripShareUnavailableHtml(message) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>Steadlane trip link</title>
  <link rel="stylesheet" href="/trip-share.css">
</head>
<body>
  <main class="trip-share">
    <p class="trip-share__brand">Steadlane</p>
    <h1 class="trip-share__status">Trip link unavailable</h1>
    <p>${escapeHtml(message)}</p>
  </main>
</body>
</html>`;
}

async function loadAccessibleBooking(env, user, bookingId, { ownerOnly = false } = {}) {
  if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
  const query = new URLSearchParams({
    select: "id,assigned_driver_id,boarding_pin_required,pickup_label,destination_label,pickup_at,status,payment_status,payment_method,fare_total_cents,amount_due_cents,loyalty_discount_cents,loyalty_coupon_discount_cents,loyalty_bucks_applied_cents,currency,created_at,completed_at,extra_time_cents,extra_time_paid_at,extra_time_failed,wait_fee_cents,pickup_fee_cents,duration_minutes,distance_miles,stop_count,dispatch_status",
    id: `eq.${bookingId}`,
    limit: "1",
  });
  const rows = await supabaseRequest(env, `/rest/v1/bookings?${query}`, { accessToken: user.token });
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (!isPlainObject(booking) || booking.id !== bookingId) {
    fail(404, "booking_not_found", "That ride could not be found.");
  }
  const metadata = await supabaseRequest(env, "/rest/v1/rpc/get_booking_dispatch_metadata", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_ids: [bookingId] },
  });
  const entries = isPlainObject(metadata) && Array.isArray(metadata.metadata) ? metadata.metadata : null;
  if (!entries) fail(502, "booking_invalid_response", "The ride details could not be loaded.");
  const entry = entries.find((item) => isPlainObject(item) && item.bookingId === bookingId);
  const isOwner = entry?.isOwnRequest === true;
  const isAssignedDriver = booking.assigned_driver_id === user.id;
  if (ownerOnly ? !isOwner : !(isOwner || isAssignedDriver)) {
    fail(403, "booking_access_denied", "You do not have access to this ride.");
  }
  return { booking, isOwner, isAssignedDriver };
}

async function getUserBookingSafety(env, user, bookingId, origin) {
  const secret = tripSafetySecret(env);
  const { booking, isOwner } = await loadAccessibleBooking(env, user, bookingId);
  if (!BOOKING_STATUSES.has(booking.status)) {
    fail(502, "booking_invalid_response", "The ride status could not be loaded.");
  }
  const exp = Math.floor(Date.now() / 1000) + TRIP_SHARE_TTL_SECONDS;
  const pickupLabel = typeof booking.pickup_label === "string" ? booking.pickup_label.slice(0, MAX_LABEL_LENGTH) : "";
  const destinationLabel = typeof booking.destination_label === "string" ? booking.destination_label.slice(0, MAX_LABEL_LENGTH) : "";
  const sealedRoute = await sealTripShareRoute(secret, bookingId, exp, {
    p: pickupLabel,
    d: destinationLabel,
    t: typeof booking.pickup_at === "string" && Number.isFinite(Date.parse(booking.pickup_at)) ? booking.pickup_at : null,
  });
  const token = await signTripSharePayload(secret, {
    v: 1,
    b: bookingId,
    exp,
    c: sealedRoute,
  });
  let boardingCode = null;
  if (isOwner && booking.boarding_pin_required === true && ["assigned", "driver_en_route", "arrived", "in_progress"].includes(booking.status)) {
    const result = await supabaseRequest(env, "/rest/v1/rpc/get_rider_boarding_pin", {
      method: "POST", accessToken: user.token, body: { p_booking_id: bookingId },
    });
    boardingCode = isPlainObject(result) ? await openBoardingPin(secret, user.id, result.sealedPin) : null;
    if (!boardingCode) {
      fail(502, "boarding_pin_unavailable", "The boarding code could not be loaded.");
    }
  }
  return {
    safety: {
      boardingCode,
      shareUrl: `${origin}/api/trip-share/${token}`,
      shareExpiresAt: new Date(exp * 1000).toISOString(),
    },
  };
}

async function serveTripShare(env, token) {
  let secret;
  try {
    secret = tripSafetySecret(env);
  } catch {
    return tripShareHtmlResponse(tripShareUnavailableHtml("Trip sharing is not available right now."), 503);
  }
  const verified = await verifyTripShareToken(secret, token);
  if (verified.error === "expired") {
    return tripShareHtmlResponse(tripShareUnavailableHtml("This trip link has expired. Ask the rider to share a new link."), 410);
  }
  if (verified.error || !verified.payload) {
    return tripShareHtmlResponse(tripShareUnavailableHtml("This trip link is invalid. Ask the rider to share a new link."), 404);
  }
  const payload = verified.payload;
  let info;
  try {
    info = await supabaseRequest(env, "/rest/v1/rpc/get_booking_push_recipients", {
      method: "POST",
      secretKey: requireSupabaseSecretKey(env),
      body: { p_booking_id: payload.b },
    });
  } catch {
    return tripShareHtmlResponse(tripShareUnavailableHtml("Trip status is temporarily unavailable. Refresh this page in a moment."), 503);
  }
  if (info === null) {
    return tripShareHtmlResponse(tripShareUnavailableHtml("This trip link is no longer available."), 404);
  }
  if (!isPlainObject(info) || info.bookingId !== payload.b || !BOOKING_STATUSES.has(info.status) ||
      typeof info.pickupLabel !== "string" || info.pickupLabel.length > MAX_LABEL_LENGTH) {
    return tripShareHtmlResponse(tripShareUnavailableHtml("Trip status is temporarily unavailable. Refresh this page in a moment."), 503);
  }
  let driverName = null;
  let vehicle = null;
  if (validUuid(info.driverId) && validUuid(info.passengerId) &&
      ["assigned", "driver_en_route", "arrived", "in_progress", "completed"].includes(info.status)) {
    try {
      const driver = await supabaseRequest(env, "/rest/v1/rpc/get_assigned_booking_driver_profile", {
        method: "POST",
        secretKey: requireSupabaseSecretKey(env),
        body: { p_booking_id: payload.b, p_user_id: info.passengerId },
      });
      const profile = driver?.profile;
      if (isPlainObject(profile) && typeof profile.displayName === "string" && profile.displayName.trim()) {
        driverName = profile.displayName.trim().split(/\s+/)[0].slice(0, 60);
      }
      if (isPlainObject(profile?.vehicle)) {
        const parts = [profile.vehicle.color, profile.vehicle.make, profile.vehicle.model]
          .filter((part) => typeof part === "string" && part.trim())
          .map((part) => part.trim());
        if (parts.length) vehicle = parts.join(" ").slice(0, 120);
      }
    } catch {
      // Driver details are optional on the public page.
    }
  }
  const html = buildTripShareHtml({
    status: info.status,
    pickupLabel: info.pickupLabel.trim() || payload.p || "Pickup location",
    destinationLabel: payload.d || "Destination",
    pickupAt: payload.t,
    driverName,
    vehicle,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  });
  return tripShareHtmlResponse(html, 200);
}

function receiptEmailSettings(env) {
  const apiKey = typeof env?.RESEND_API_KEY === "string" ? env.RESEND_API_KEY.trim() : "";
  if (!/^re_[A-Za-z0-9_]{20,}$/.test(apiKey)) return null;
  const configuredFrom = typeof env?.RECEIPT_FROM_EMAIL === "string" ? env.RECEIPT_FROM_EMAIL.trim() : "";
  const from = configuredFrom || "Steadlane <no-reply@steadlane.now>";
  if (from.length > 200 || !RECEIPT_FROM_PATTERN.test(from)) return null;
  return { apiKey, from };
}

function formatReceiptMoney(cents, currency = "USD") {
  const amount = Number.isSafeInteger(cents) && cents >= 0 ? cents : 0;
  const code = typeof currency === "string" && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : "USD";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(amount / 100);
  } catch {
    return `$${(amount / 100).toFixed(2)}`;
  }
}

function receiptPaymentLabel(status) {
  return ({
    paid: "Paid",
    authorized: "Card authorized",
    cancelled: "Card hold released",
    refunded: "Refunded",
    partially_refunded: "Partially refunded",
    reconciliation_required: "Payment under review",
  }[status] || "Payment recorded");
}

function receiptMoneyField(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function buildReceiptEmail(booking) {
  const currency = booking.currency;
  const grossFareCents = receiptMoneyField(booking.fare_total_cents);
  const fareCents = Number.isSafeInteger(booking.amount_due_cents) && booking.amount_due_cents >= 0
    ? booking.amount_due_cents
    : grossFareCents;
  const discountCents = receiptMoneyField(booking.loyalty_discount_cents);
  const couponDiscountCents = receiptMoneyField(booking.loyalty_coupon_discount_cents);
  const bucksAppliedCents = receiptMoneyField(booking.loyalty_bucks_applied_cents);
  const extraCents = receiptMoneyField(booking.extra_time_cents);
  const waitCents = receiptMoneyField(booking.wait_fee_cents);
  const pickupCents = receiptMoneyField(booking.pickup_fee_cents);
  const extraPaid = extraCents > 0 && typeof booking.extra_time_paid_at === "string" &&
    Number.isFinite(Date.parse(booking.extra_time_paid_at));
  const payment = receiptPaymentLabel(booking.payment_status);
  const rows = [
    ["Booking ID", String(booking.id)],
    ["Ride status", "Completed"],
    ["Pickup", String(booking.pickup_label || "")],
    ["Pickup time", formatEasternDateTime(booking.pickup_at)],
    ["Destination", String(booking.destination_label || "")],
    ["Fare", formatReceiptMoney(discountCents > 0 ? grossFareCents : fareCents, currency)],
  ];
  if (discountCents > 0) {
    const parts = [];
    if (couponDiscountCents > 0) parts.push(`coupon ${formatReceiptMoney(couponDiscountCents, currency)}`);
    if (bucksAppliedCents > 0) parts.push(`Steadlane Bucks ${formatReceiptMoney(bucksAppliedCents, currency)}`);
    const breakdown = parts.length ? ` (${parts.join("; ")})` : "";
    rows.push(["Steadlane Rewards discount", `-${formatReceiptMoney(discountCents, currency)}${breakdown}`]);
  }
  if (extraCents > 0) {
    const status = extraPaid ? "paid" : booking.extra_time_failed === true ? "payment failed; not paid" : "not paid";
    rows.push(["Extra time charge", `${formatReceiptMoney(extraCents, currency)} (${status})`]);
  }
  if (waitCents > 0) rows.push(["Wait fee recorded", formatReceiptMoney(waitCents, currency)]);
  if (pickupCents > 0) rows.push(["Pickup distance fee recorded", formatReceiptMoney(pickupCents, currency)]);
  rows.push(["Total charged", formatReceiptMoney(fareCents + (extraPaid ? extraCents : 0), currency)]);
  rows.push(["Payment", payment]);
  const note = "Fare is the fare before Steadlane Rewards. Total charged is the amount due after rewards plus any paid extra-time charge. Tips are handled separately. Recorded wait or pickup distance fees are shown for reference and are not added here.";
  const text = [
    "Steadlane ride receipt",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    note,
    "This receipt is for your records. Questions? Email support@steadlane.now.",
  ].join("\n");
  const htmlRows = rows.map(([label, value]) => `<tr><th align="left" style="padding:6px 12px 6px 0;color:#4a5c52;font-weight:600;">${escapeHtml(label)}</th><td style="padding:6px 0;overflow-wrap:anywhere;">${escapeHtml(value)}</td></tr>`).join("");
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4f6f4;color:#17201c;font-family:Arial,sans-serif;line-height:1.5;"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #d8e2db;border-radius:12px;padding:24px;"><p style="margin:0 0 4px;color:#1e4a3a;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">Steadlane</p><h1 style="margin:0 0 16px;font-size:22px;">Ride receipt</h1><table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">${htmlRows}</table><p style="margin:16px 0 0;font-size:13px;color:#4a5c52;">${escapeHtml(note)}</p><p style="margin:8px 0 0;font-size:13px;color:#4a5c52;">This receipt is for your records. Questions? Email <a href="mailto:support@steadlane.now">support@steadlane.now</a>.</p></div></body></html>`;
  return { subject: "Your Steadlane ride receipt", text, html };
}

async function sendBookingReceipt(env, user, bookingId) {
  const { booking } = await loadAccessibleBooking(env, user, bookingId, { ownerOnly: true });
  if (booking.status !== "completed") {
    fail(409, "receipt_not_ready", "A receipt is available after the ride is completed.");
  }
  const settings = receiptEmailSettings(env);
  const recipient = typeof user.email === "string" ? user.email.trim() : "";
  if (!settings || recipient.length > 320 || !SUPPORT_ALERT_RECIPIENT_PATTERN.test(recipient)) {
    fail(503, "email_not_configured", "Email receipts are not set up yet. Use Print or save receipt instead.");
  }
  const message = buildReceiptEmail(booking);
  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: settings.from, to: [recipient], subject: message.subject, text: message.text, html: message.html }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    fail(502, "receipt_delivery_failed", "The receipt email could not be sent. Use Print or save receipt instead.");
  }
  if (!response.ok) {
    fail(502, "receipt_delivery_failed", "The receipt email could not be sent. Use Print or save receipt instead.");
  }
  return { receipt: { sent: true } };
}

async function exportAccountData(env, user) {
  let profile = null;
  try {
    const query = new URLSearchParams({ select: "id,role,full_name,phone,created_at", id: `eq.${user.id}`, limit: "1" });
    const rows = await supabaseRequest(env, `/rest/v1/profiles?${query}`, { accessToken: user.token });
    if (Array.isArray(rows) && isPlainObject(rows[0])) profile = rows[0];
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  let bookings = [];
  try {
    const query = new URLSearchParams({ select: BOOKING_COLUMNS, order: "created_at.desc", limit: "1000" });
    const rows = await supabaseRequest(env, `/rest/v1/bookings?${query}`, { accessToken: user.token });
    if (Array.isArray(rows)) {
      bookings = rows.filter(isPlainObject).map((row) => {
        const { passenger_id: _passengerId, ...safeRow } = row;
        return safeRow;
      });
    }
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  return {
    exportedAt: new Date().toISOString(),
    account: { profile, email: typeof user.email === "string" ? user.email : null },
    bookings,
  };
}

async function requireOwnerAccess(env, user) {
  await getProfile(user, env);
  if (!(await getPricingAdmin(user, env))) {
    fail(403, "pricing_admin_required", "Owner access is required for this action.");
  }
}

function operationText(value, fallback = "") {
  return typeof value === "string" ? value.slice(0, 240) : fallback;
}

function operationTimestamp(value, fallback = null) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return fallback;
  return new Date(value).toISOString();
}

function operationCents(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

async function ownerBookingsQuery(env, params, source) {
  try {
    const query = new URLSearchParams({
      select: "id,status,pickup_label,destination_label,pickup_at,payment_status,payment_method,dispatch_status,fare_total_cents,amount_due_cents,currency,extra_time_cents,extra_time_failed,created_at",
      limit: "50",
      ...params,
    });
    const rows = await supabaseRequest(env, `/rest/v1/bookings?${query}`, { secretKey: requireSupabaseSecretKey(env) });
    return Array.isArray(rows) ? rows.filter(isPlainObject) : [];
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    console.error(JSON.stringify({ event: "steadlane_operations_source_failed", source }));
    return null;
  }
}

async function getOwnerOperations(env, user) {
  await requireOwnerAccess(env, user);
  const [activeRows, pendingRows, reviewRows, failedRows, cashAppReviewRows] = await Promise.all([
    ownerBookingsQuery(env, { status: "in.(assigned,driver_en_route,arrived,in_progress)", order: "pickup_at.asc" }, "active_rides"),
    ownerBookingsQuery(env, { status: "eq.pending", order: "pickup_at.asc" }, "pending_requests"),
    ownerBookingsQuery(env, { payment_status: "eq.reconciliation_required", order: "created_at.desc" }, "payment_review"),
    ownerBookingsQuery(env, { extra_time_failed: "eq.true", order: "created_at.desc" }, "failed_extra_time"),
    // Both Cash App manual-review reasons stored by cancel_accepted_ride include "refund":
    // "No fee. Cash App refund review required." and "Cancellation fee retained from Cash App payment. Review any remaining balance for refund."
    ownerBookingsQuery(env, { status: "eq.cancelled", payment_method: "in.(cash_app,zelle,venmo_manual)", cancellation_reason: "ilike.*refund*", order: "created_at.desc" }, "cash_app_refund_review"),
  ]);
  let riskItems = null;
  try {
    const risk = await supabaseRequest(env, "/rest/v1/rpc/list_payment_risk_events", {
      method: "POST", secretKey: requireSupabaseSecretKey(env), body: { p_limit: 20 },
    });
    if (Array.isArray(risk)) riskItems = risk.filter(isPlainObject);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  if (riskItems === null) {
    console.error(JSON.stringify({ event: "steadlane_operations_source_failed", source: "payment_risk" }));
  }
  let tipItems = null;
  try {
    const result = await listAdminRideTipReconciliations(env, user);
    tipItems = result.items;
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    console.error(JSON.stringify({ event: "steadlane_operations_source_failed", source: "tip_reconciliations" }));
    tipItems = null;
  }
  if (activeRows === null && pendingRows === null && reviewRows === null && failedRows === null && cashAppReviewRows === null && riskItems === null && tipItems === null) {
    fail(502, "operations_unavailable", "Ride operations data is unavailable right now.");
  }
  const activeRides = (activeRows || []).filter((row) => validUuid(row.id)).map((row) => ({
    id: row.id,
    status: BOOKING_STATUSES.has(row.status) ? row.status : "pending",
    pickupLabel: operationText(row.pickup_label),
    destinationLabel: operationText(row.destination_label),
    pickupAt: operationTimestamp(row.pickup_at),
    paymentStatus: operationText(row.payment_status),
    paymentMethod: operationText(row.payment_method),
  }));
  const pendingRequests = (pendingRows || []).filter((row) => validUuid(row.id)).map((row) => ({
    id: row.id,
    pickupLabel: operationText(row.pickup_label),
    destinationLabel: operationText(row.destination_label),
    pickupAt: operationTimestamp(row.pickup_at),
    paymentStatus: operationText(row.payment_status),
    dispatchStatus: operationText(row.dispatch_status),
  }));
  const paymentReviewRow = (kind) => (row) => ({
    id: row.id,
    bookingId: row.id,
    kind,
    label: `${operationText(row.pickup_label)} to ${operationText(row.destination_label)}`.slice(0, 240),
    amountCents: operationCents(row.amount_due_cents ?? row.fare_total_cents),
    currency: operationText(row.currency, "USD").toUpperCase().slice(0, 3),
    createdAt: operationTimestamp(row.created_at),
  });
  const paymentReview = [
    ...(reviewRows || []).filter((row) => validUuid(row.id)).map(paymentReviewRow("card_payment")),
    ...(cashAppReviewRows || []).filter((row) => validUuid(row.id)).map(paymentReviewRow("cash_app_refund_review")),
  ];
  const failedExtraTime = (failedRows || []).filter((row) => validUuid(row.id)).map((row) => ({
    id: row.id,
    bookingId: row.id,
    label: `${operationText(row.pickup_label)} to ${operationText(row.destination_label)}`.slice(0, 240),
    amountCents: operationCents(row.extra_time_cents),
    currency: operationText(row.currency, "USD").toUpperCase().slice(0, 3),
    createdAt: operationTimestamp(row.created_at),
  }));
  const tipReconciliations = (tipItems || []).map((item) => ({
    id: item.paymentAttemptId,
    bookingId: item.bookingId,
    amountCents: item.amountCents,
    currency: "USD",
    status: item.status,
    createdAt: item.updatedAt,
  }));
  const paymentRiskEvents = (riskItems || []).filter((item) => typeof item.sourceId === "string").map((item) => ({
    id: item.sourceId,
    kind: item.kind === "early_fraud_warning" ? "early_fraud_warning" : "dispute",
    bookingId: validUuid(item.bookingId) ? item.bookingId : null,
    status: operationText(item.status),
    reason: operationText(item.reason),
    amountCents: operationCents(item.amountCents),
    currency: operationText(item.currency, "USD").toUpperCase().slice(0, 3),
    evidenceDueBy: operationTimestamp(item.evidenceDueBy),
    updatedAt: operationTimestamp(item.updatedAt),
  }));
  return {
    operations: {
      generatedAt: new Date().toISOString(),
      counts: {
        activeRides: activeRides.length,
        pendingRequests: pendingRequests.length,
        paymentReview: paymentReview.length,
        failedExtraTime: failedExtraTime.length,
        tipReconciliations: tipReconciliations.length,
        paymentRiskEvents: paymentRiskEvents.length,
      },
      activeRides,
      pendingRequests,
      paymentReview,
      failedExtraTime,
      tipReconciliations,
      paymentRiskEvents,
    },
  };
}

async function retryOwnerOperation(request, env, user) {
  await requireOwnerAccess(env, user);
  const body = await readJson(request);
  if (!isPlainObject(body) || Object.keys(body).length !== 1 || !["card_releases", "tip_transfers", "refunds"].includes(body.job)) {
    fail(400, "invalid_operation_job", "Choose card_releases, tip_transfers, or refunds.");
  }
  const job = body.job;
  try {
    if (job === "card_releases") {
      const skipped = !liveRides(env) || !stripePaymentsAreEnabled({ ...env, STRIPE_PAYMENTS_ENABLED: "true" });
      if (!skipped) await processPendingCardReleases(env);
      return { result: { job, skipped, processed: null } };
    }
    if (job === "tip_transfers") {
      const summary = await drainPendingRideTipTransfers(env);
      return {
        result: {
          job,
          skipped: summary?.skipped === true,
          processed: Number.isSafeInteger(summary?.processed) && summary.processed >= 0 ? summary.processed : 0,
        },
      };
    }
    const skipped = env.STRIPE_REFUNDS_ENABLED !== "true" || !stripePaymentsAreEnabled({ ...env, STRIPE_PAYMENTS_ENABLED: "true" });
    if (!skipped) await drainRideRefunds(env);
    return { result: { job, skipped, processed: null } };
  } catch {
    await logOperationalAlert(env, "operations_retry_failed", `The ${job} job did not finish.`);
    fail(502, "operations_retry_failed", "The job could not run. Try again later.");
  }
}

function normalizeClientEvent(raw) {
  if (!isPlainObject(raw) || Object.keys(raw).some((key) => !CLIENT_EVENT_FIELDS.has(key))) {
    fail(400, "invalid_client_event", "Send a client event with allowed fields only.");
  }
  if (!CLIENT_EVENT_TYPES.has(raw.type)) {
    fail(400, "invalid_client_event", "Client event type must be error or funnel.");
  }
  if (typeof raw.name !== "string" || !raw.name.trim()) {
    fail(400, "invalid_client_event", "Client event name is required.");
  }
  const event = { type: raw.type, name: raw.name.trim().slice(0, MAX_CLIENT_EVENT_FIELD_LENGTH) };
  for (const field of ["message", "source", "path", "at"]) {
    if (raw[field] === undefined) continue;
    if (typeof raw[field] !== "string") {
      fail(400, "invalid_client_event", "Client event fields must be strings.");
    }
    event[field] = raw[field].slice(0, MAX_CLIENT_EVENT_FIELD_LENGTH);
  }
  return event;
}

async function handleClientEvents(request, env) {
  const limiter = env?.EVENT_RATE_LIMITER;
  if (limiter && typeof limiter.limit === "function") {
    const ipAddress = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
    try {
      const result = await limiter.limit({ key: `ip:${ipAddress}` });
      if (result && result.success === false) {
        fail(429, "rate_limit_exceeded", "Too many requests. Wait a minute and try again.");
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      // Telemetry must not fail closed when the limiter is unavailable.
    }
  }
  const body = await readJson(request);
  let rawEvents;
  if (Array.isArray(body.events)) {
    if (Object.keys(body).some((key) => key !== "events") || body.events.length < 1 || body.events.length > MAX_CLIENT_EVENTS) {
      fail(400, "invalid_client_event", "Send between 1 and 10 client events.");
    }
    rawEvents = body.events;
  } else {
    rawEvents = [body];
  }
  const events = rawEvents.map(normalizeClientEvent);
  console.log(JSON.stringify({ event: "steadlane_client_event", events }));
  const errorEvent = events.find((event) => event.type === "error");
  if (errorEvent && await allowClientErrorAlert(env)) {
    const where = [errorEvent.source, errorEvent.path].filter(Boolean).join(" ").slice(0, 120);
    await logOperationalAlert(env, "client_error", `${where ? `${where}: ` : ""}${errorEvent.name}`);
  }
  return { accepted: events.length };
}

function normalizeQuickMessage(value, { expectedBookingId = null } = {}) {
  if (!isPlainObject(value) || Object.keys(value).some((key) => !["id", "bookingId", "templateKey", "senderRole", "createdAt"].includes(key))) {
    return null;
  }
  if (!validUuid(value.id) || !QUICK_MESSAGE_TEMPLATE_KEYS.has(value.templateKey) ||
      !QUICK_MESSAGE_SENDER_ROLES.has(value.senderRole) ||
      typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))) {
    return null;
  }
  if (value.bookingId !== undefined && !validUuid(value.bookingId)) return null;
  if (expectedBookingId !== null && value.bookingId !== expectedBookingId) return null;
  return {
    id: value.id,
    templateKey: value.templateKey,
    senderRole: value.senderRole,
    createdAt: new Date(value.createdAt).toISOString(),
  };
}

async function listBookingQuickMessages(env, user, bookingId) {
  const result = await supabaseRequest(env, "/rest/v1/rpc/get_booking_quick_messages", {
    method: "POST",
    accessToken: user.token,
    body: { p_booking_id: bookingId },
  });
  if (!Array.isArray(result) || result.length > QUICK_MESSAGE_MAX) {
    fail(502, "quick_messages_invalid_response", "The ride messages could not be loaded.");
  }
  const messages = result.map((item) => normalizeQuickMessage(item));
  if (messages.some((message) => message === null)) {
    fail(502, "quick_messages_invalid_response", "The ride messages could not be loaded.");
  }
  messages.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id));
  return { messages };
}

async function sendBookingQuickMessage(request, env, user, bookingId) {
  const body = await readJson(request);
  if (!isPlainObject(body) || Object.keys(body).length !== 2 ||
      typeof body.templateKey !== "string" || !QUICK_MESSAGE_TEMPLATE_KEYS.has(body.templateKey) ||
      !validUuid(body.clientMessageId)) {
    fail(400, "invalid_quick_message", "Choose a quick message and try again.");
  }
  const result = await supabaseRequest(env, "/rest/v1/rpc/send_booking_quick_message", {
    method: "POST",
    accessToken: user.token,
    body: {
      p_booking_id: bookingId,
      p_template_key: body.templateKey,
      p_client_message_id: body.clientMessageId,
    },
  });
  const message = normalizeQuickMessage(result, { expectedBookingId: bookingId });
  if (!message) {
    fail(502, "quick_messages_invalid_response", "The quick message could not be confirmed.");
  }
  return { message };
}

const ANDROID_RELEASE_TAG_PATTERN = /^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/;
const ANDROID_RELEASE_ASSET = "steadlane-android-release.apk";
const ANDROID_RELEASES_URL = "https://github.com/saappleg/steadlane/releases";

function androidReleaseInfo(tagName) {
  return {
    tagName,
    versionName: tagName.replace(/^v/, ""),
    downloadUrl: `https://github.com/saappleg/steadlane/releases/download/${tagName}/${ANDROID_RELEASE_ASSET}`,
    releaseUrl: `https://github.com/saappleg/steadlane/releases/tag/${tagName}`,
  };
}

async function androidReleaseAssetExists(downloadUrl) {
  try {
    const response = await fetch(downloadUrl, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "steadlane-worker" },
    });
    // Only an explicit missing-asset answer skips a release. Rate limits and
    // server errors must not hide the newest release from the update check.
    return response.status !== 404 && response.status !== 410;
  } catch {
    return true;
  }
}

async function latestAndroidReleaseFromFeed() {
  const response = await fetch("https://github.com/saappleg/steadlane/releases.atom", {
    headers: { Accept: "application/atom+xml", "User-Agent": "steadlane-worker" },
  });
  if (!response.ok) return null;
  const feed = await response.text();
  const entries = [...feed.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 8);
  for (const [, entry] of entries) {
    const link = entry.match(/<link[^>]+href="([^"]+)"/);
    const tagName = link ? link[1].split("/releases/tag/")[1] : "";
    if (!tagName || !ANDROID_RELEASE_TAG_PATTERN.test(tagName)) continue;
    const info = androidReleaseInfo(tagName);
    if (await androidReleaseAssetExists(info.downloadUrl)) return info;
  }
  return null;
}

function fallbackAndroidRelease(env) {
  const tagName = typeof env?.ANDROID_LATEST_TAG === "string" ? env.ANDROID_LATEST_TAG.trim() : "";
  return ANDROID_RELEASE_TAG_PATTERN.test(tagName) ? androidReleaseInfo(tagName) : null;
}

async function latestAndroidReleaseFromApi() {
  const response = await fetch("https://api.github.com/repos/saappleg/steadlane/releases?per_page=15", {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "steadlane-worker",
    },
  });
  if (!response.ok) return null;
  const releases = await response.json();
  if (!Array.isArray(releases)) return null;
  const match = releases
    .filter((release) => release && !release.draft && Array.isArray(release.assets))
    .map((release) => {
      const asset = release.assets.find((item) => item.name === ANDROID_RELEASE_ASSET)
        || release.assets.find((item) => typeof item.name === "string" && item.name.endsWith(".apk") && !item.name.includes("debug"));
      return asset ? { release, asset } : null;
    })
    .filter(Boolean)[0];
  if (!match) return null;
  const tagName = String(match.release.tag_name || "");
  if (!tagName) return null;
  return {
    tagName,
    versionName: tagName.replace(/^v/, ""),
    downloadUrl: String(match.asset.browser_download_url || ANDROID_RELEASES_URL),
    releaseUrl: String(match.release.html_url || ANDROID_RELEASES_URL),
  };
}

async function latestAndroidRelease(env) {
  try {
    const fromFeed = await latestAndroidReleaseFromFeed();
    if (fromFeed) return fromFeed;
  } catch (error) {
    console.warn(JSON.stringify({
      event: "steadlane_android_release_lookup_failed",
      source: "feed",
      message: String(error?.message || error).slice(0, 160),
    }));
  }
  try {
    const fromApi = await latestAndroidReleaseFromApi();
    if (fromApi) return fromApi;
  } catch (error) {
    console.warn(JSON.stringify({
      event: "steadlane_android_release_lookup_failed",
      source: "api",
      message: String(error?.message || error).slice(0, 160),
    }));
  }
  return fallbackAndroidRelease(env);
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

  if (path === "/api/paypal/webhook") {
    if (request.method !== "POST") {
      return jsonResponse({ error: { code: "method_not_allowed", message: "Method not allowed." } }, 405, { allow: "POST" });
    }
    return jsonResponse(await handlePayPalWebhook(request, env));
  }

  if (path === "/api/config" && request.method === "GET") {
    ensureSameOrigin(request);
    const config = currentConfig(env);
    if (!config) return jsonResponse({ error: { code: "configuration_incomplete", message: "Steadlane sign-in is not configured yet." } }, 503);
    let open = bookingRequestsEnabled(env);
    if (open && liveRides(env)) {
      try { await requireSoloReadiness(env); } catch { open = false; }
    }
    return jsonResponse({
      supabaseUrl: config.supabaseUrl,
      supabasePublishableKey: config.supabasePublishableKey,
      bookingRequestsEnabled: open,
      stripePaymentsEnabled: stripePaymentsAreEnabled(env),
      stripeTestMode: stripePaymentsAreEnabled(env) && !liveRides(env),
      stripePublishableKey: stripePaymentsAreEnabled(env) ? env.STRIPE_PUBLISHABLE_KEY.trim() : null,
      rideLifecycleEnabled: featureEnabled(env, "RIDE_LIFECYCLE_ENABLED"),
      rideMessagesEnabled: featureEnabled(env, "RIDE_MESSAGES_ENABLED"),
      driverTrackingEnabled: featureEnabled(env, "DRIVER_TRACKING_ENABLED"),
      driverEarningsEnabled: featureEnabled(env, "DRIVER_EARNINGS_ENABLED"),
      supportTicketsEnabled: supportTicketsAreEnabled(env),
      driverProfilesEnabled: featureEnabled(env, "DRIVER_PROFILES_ENABLED"),
      driverRouteEstimatesEnabled: featureEnabled(env, "DRIVER_ROUTE_ESTIMATES_ENABLED"),
      driverFeedbackEnabled: featureEnabled(env, "DRIVER_FEEDBACK_ENABLED"),
      driverTipsEnabled: tipCheckoutIsEnabled(env),
      weeklyBookingsEnabled: weeklyRequestsEnabled(env),
      walletEnabled: walletIsEnabled(env),
      loyaltyEnabled: loyaltyIsEnabled(env),
      cashRidesEnabled: cashRidesAreEnabled(env),
      directPaymentsEnabled: directPaymentsAreEnabled(env),
      paypalEnabled: directProviderIsEnabled(env, "paypal"),
      venmoEnabled: directProviderIsEnabled(env, "venmo"),
      venmoManualEnabled: directProviderIsEnabled(env, "venmo_manual"),
      venmoRecipient: directProviderIsEnabled(env, "venmo_manual") ? venmoRecipient(env) : null,
      cashAppEnabled: directProviderIsEnabled(env, "cash_app"),
      zelleEnabled: directProviderIsEnabled(env, "zelle"),
      cashAppCashtag: cashAppDetails(env)?.cashtag || null,
      cashAppPaymentLink: cashAppDetails(env)?.paymentLink || null,
      supportAssistantEnabled: supportTicketsAreEnabled(env),
      webPushPublicKey: webPushConfigured(env) ? env.VAPID_PUBLIC_KEY.trim() : null,
    });
  }

  const tripShareMatch = /^\/api\/trip-share\/([^/]+)$/.exec(path);
  if (tripShareMatch) {
    if (request.method !== "GET") {
      return jsonResponse({ error: { code: "method_not_allowed", message: "Method not allowed." } }, 405, { allow: "GET" });
    }
    return serveTripShare(env, tripShareMatch[1]);
  }

  if (path === "/api/push/subscribe" && request.method === "POST") {
    ensureSameOrigin(request);
    const user = await requireUser(request, env);
    return jsonResponse(await savePushSubscriptionHandler(request, env, user));
  }

  if (path === "/api/push/subscribe" && request.method === "DELETE") {
    ensureSameOrigin(request);
    const user = await requireUser(request, env);
    return jsonResponse(await deletePushSubscriptionHandler(request, env, user));
  }

  if ((path === "/api/app/android/latest" || path === "/download/android") && request.method === "GET") {
    const release = await latestAndroidRelease(env);
    if (!release) {
      if (path === "/download/android") return Response.redirect(ANDROID_RELEASES_URL, 302);
      return jsonResponse({ error: { code: "release_unavailable", message: "Could not check latest Android release." } }, 502);
    }
    if (path === "/download/android") {
      return new Response(null, {
        status: 302,
        headers: {
          Location: release.downloadUrl,
          "Cache-Control": "public, max-age=60",
        },
      });
    }
    return new Response(JSON.stringify(release), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=60",
      },
    });
  }

  if (path === "/api/rates" && request.method === "GET") {
    ensureSameOrigin(request);
    return jsonResponse(ratePayload(await getPricingSchedule(env)));
  }

  if (path === "/api/map/static" && request.method === "GET") {
    ensureSameOrigin(request);
    const key = googleMapsApiKey(env);
    if (!key) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    await enforceRateLimit(request, env, "MAP_TILE_RATE_LIMITER");
    const [lat, lng, zoom, width, height] = ["lat", "lng", "zoom", "width", "height"].map(k => Number(url.searchParams.get(k)));
    if (!(lat >= 35 && lat <= 43 && lng >= -90 && lng <= -79 && Number.isInteger(zoom) && zoom >= 2 && zoom <= 20 &&
      [width, height].every(v => Number.isInteger(v) && v >= 1 && v <= 640))) {
      fail(400, "invalid_map", "Invalid map viewport.");
    }
    const upstream = new URL("https://maps.googleapis.com/maps/api/staticmap");
    upstream.search = new URLSearchParams({ center: lat + "," + lng, zoom, size: width + "x" + height, scale: 2, format: "png", key });
    const image = await fetch(upstream, { signal: AbortSignal.timeout(12000), cache: "no-store" });
    if (!image.ok || !image.headers.get("content-type")?.startsWith("image/png")) {
      fail(502, "map_unavailable", "Google Maps is unavailable.");
    }
    return new Response(image.body, { headers: { "content-type": "image/png", "cache-control": "private, no-store" } });
  }

  if (!path.startsWith("/api/")) return jsonResponse({ error: { code: "not_found", message: "Not found." } }, 404);
  ensureSameOrigin(request);

  if (path === "/api/me" && request.method === "GET") {
    const user = await requireUser(request, env);
    const profile = await getProfile(user, env);
    return jsonResponse({ profile: formatProfile(user, profile, await getPricingAdmin(user, env)) });
  }


  if (path === "/api/loyalty" && request.method === "GET") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    return jsonResponse(await getMyLoyalty(env, user));
  }

  if (path === "/api/loyalty/preview" && request.method === "POST") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    return jsonResponse(await previewBookingLoyalty(request, env, user));
  }

  if (path === "/api/admin/loyalty" && request.method === "GET") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireOwnerAccess(env, user);
    return jsonResponse(await adminGetLoyalty(request, env));
  }

  if (path === "/api/admin/loyalty/bucks" && request.method === "POST") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireOwnerAccess(env, user);
    return jsonResponse(await adminGrantLoyaltyBucks(request, env, user), 201);
  }

  if (path === "/api/admin/loyalty/settings" && request.method === "PATCH") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireOwnerAccess(env, user);
    return jsonResponse(await adminSetLoyaltyEarnRate(request, env, user));
  }

  if (path === "/api/admin/loyalty/coupons" && request.method === "POST") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireOwnerAccess(env, user);
    return jsonResponse(await adminCreateLoyaltyCoupon(request, env, user), 201);
  }

  const revokeLoyaltyCouponMatch = /^\/api\/admin\/loyalty\/coupons\/([^/]+)\/revoke$/.exec(path);
  if (revokeLoyaltyCouponMatch && request.method === "POST") {
    requireFeatureEnabled(env, "LOYALTY_ENABLED", "loyalty_not_enabled", "Steadlane Rewards is not available yet.");
    const user = await requireUser(request, env);
    await requireOwnerAccess(env, user);
    let couponId;
    try {
      couponId = decodeURIComponent(revokeLoyaltyCouponMatch[1]);
    } catch {
      fail(400, "invalid_coupon_id", "The coupon ID is invalid.");
    }
    if (!validUuid(couponId)) fail(400, "invalid_coupon_id", "The coupon ID is invalid.");
    return jsonResponse(await adminRevokeLoyaltyCoupon(env, user, couponId));
  }

  if (path === "/api/wallet" && request.method === "GET") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    return jsonResponse(await getWallet(env, user));
  }

  if (path === "/api/wallet/topups" && request.method === "POST") {
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Wallet top-ups are temporarily limited. Try again shortly.");
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    return jsonResponse(await createWalletTopup(request, env, user), 201);
  }

  const walletTopupConfirmMatch = /^\/api\/wallet\/topups\/([^/]+)\/confirm$/.exec(path);
  if (walletTopupConfirmMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    let topupId;
    try { topupId = decodeURIComponent(walletTopupConfirmMatch[1]); } catch { fail(400, "invalid_topup_id", "The wallet top-up ID is invalid."); }
    return jsonResponse(await confirmWalletTopup(request, env, user, topupId));
  }

  const walletTopupReferenceMatch = /^\/api\/wallet\/topups\/([^/]+)\/reference$/.exec(path);
  if (walletTopupReferenceMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    let topupId;
    try { topupId = decodeURIComponent(walletTopupReferenceMatch[1]); } catch { fail(400, "invalid_topup_id", "The wallet top-up ID is invalid."); }
    return jsonResponse(await submitWalletTopupReference(request, env, user, topupId));
  }

  if (path === "/api/payment-methods" && request.method === "GET") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    return jsonResponse({ methods: await listBackupPaymentMethods(env, user) });
  }

  if (path === "/api/payment-methods/setup-intent" && request.method === "POST") {
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Card setup requests are temporarily limited. Try again shortly.");
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    const body = await readJson(request);
    if (Object.keys(body).length !== 0) fail(400, "invalid_setup_intent_request", "The backup card setup accepts no card details here.");
    return jsonResponse(await createBackupSetupIntent(env, user), 201);
  }

  if (path === "/api/payment-methods" && request.method === "POST") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    return jsonResponse(await saveBackupPaymentMethod(request, env, user), 201);
  }

  const paymentMethodMatch = /^\/api\/payment-methods\/([^/]+)$/.exec(path);
  if (paymentMethodMatch && request.method === "DELETE") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    let methodId;
    try { methodId = decodeURIComponent(paymentMethodMatch[1]); } catch { fail(400, "invalid_payment_method_id", "The backup card ID is invalid."); }
    return jsonResponse(await removeBackupPaymentMethod(env, user, methodId));
  }

  const directPaymentMatch = /^\/api\/bookings\/([^/]+)\/direct-payment$/.exec(path);
  if (directPaymentMatch && ["GET", "POST"].includes(request.method)) {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    let bookingId;
    try { bookingId = decodeURIComponent(directPaymentMatch[1]); } catch { fail(400, "invalid_booking_id", "The ride request ID is invalid."); }
    if (request.method === "GET") return jsonResponse(await getBookingDirectPayment(env, user, bookingId));
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Direct payment requests are temporarily limited. Try again shortly.");
    return jsonResponse(await startDirectPayment(request, env, user, bookingId), 201);
  }

  const directConfirmMatch = /^\/api\/bookings\/([^/]+)\/direct-payment\/confirm$/.exec(path);
  if (directConfirmMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    let bookingId;
    try { bookingId = decodeURIComponent(directConfirmMatch[1]); } catch { fail(400, "invalid_booking_id", "The ride request ID is invalid."); }
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Direct payment requests are temporarily limited. Try again shortly.");
    return jsonResponse(await confirmDirectPayment(request, env, user, bookingId));
  }

  if (path === "/api/driver/ledger" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getDriverLedger(env, user));
  }

  if (path === "/api/admin/direct-payments" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listPendingDirectVerifications(env, user));
  }

  const verifyCashAppMatch = /^\/api\/admin\/direct-payments\/([^/]+)\/verify$/.exec(path);
  if (verifyCashAppMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let verificationId;
    try { verificationId = decodeURIComponent(verifyCashAppMatch[1]); } catch { fail(400, "invalid_verification_id", "The payment verification ID is invalid."); }
    return jsonResponse(await verifyCashAppPayment(request, env, user, verificationId));
  }

  if (path === "/api/account/export" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await exportAccountData(env, user), 200, {
      "content-disposition": 'attachment; filename="steadlane-data-export.json"',
    });
  }

  if (path === "/api/client-events" && request.method === "POST") {
    return jsonResponse(await handleClientEvents(request, env), 202);
  }

  if (path === "/api/me" && request.method === "PATCH") {
    const user = await requireUser(request, env);
    return jsonResponse({ profile: await patchProfile(request, env, user) });
  }

  if (path === "/api/driver-access-application" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getMyDriverAccessApplication(env, user));
  }

  if (path === "/api/driver-access-application" && request.method === "POST") {
    const user = await requireUser(request, env);
    return jsonResponse(await submitDriverAccessApplication(request, env, user), 201);
  }

  if (path === "/api/admin/driver-access-applications" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listAdminDriverAccessApplications(request, env, user));
  }

  const driverAccessApplicationMatch = /^\/api\/admin\/driver-access-applications\/([^/]+)$/.exec(path);
  if (driverAccessApplicationMatch && request.method === "PATCH") {
    const user = await requireUser(request, env);
    let applicationId;
    try {
      applicationId = decodeURIComponent(driverAccessApplicationMatch[1]);
    } catch {
      fail(400, "invalid_driver_access_application_id", "The driver access request ID is invalid.");
    }
    return jsonResponse(await reviewAdminDriverAccessApplication(request, env, user, applicationId));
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
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "The driver directory is not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await listCustomerDrivers(request, env, user));
  }

  if (path === "/api/customer/favorites" && request.method === "GET") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver preferences are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await getCustomerFavorites(env, user));
  }

  if (path === "/api/customer/favorites" && request.method === "PUT") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver preferences are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await setCustomerFavorites(request, env, user));
  }

  if (path === "/api/driver/directory-profile" && request.method === "GET") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver profiles are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await getDirectoryProfile(env, user));
  }

  if (path === "/api/driver/directory-profile" && request.method === "PATCH") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver profiles are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await updateDirectoryProfile(request, env, user));
  }

  if (path === "/api/driver/directory-profile/photo-upload-url" && request.method === "POST") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver profiles are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await createDriverPhotoUploadUrl(request, env, user), 201);
  }

  if (path === "/api/driver/directory-profile/photo" && request.method === "POST") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver profiles are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await finalizeDriverPhoto(request, env, user));
  }

  if (path === "/api/driver/directory-profile/photo" && request.method === "DELETE") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver profiles are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await clearDriverPhoto(env, user));
  }

  if (path === "/api/driver/online" && ["GET", "PUT"].includes(request.method)) {
    const user = await requireUser(request, env);
    return jsonResponse(await driverOnline(request, user, env));
  }

  if (path === "/api/driver/route-estimate" && request.method === "POST") {
    requireFeatureEnabled(env, "DRIVER_ROUTE_ESTIMATES_ENABLED", "driver_route_estimates_not_enabled", "Pickup route estimates are not available yet.");
    await enforceRateLimit(request, env, "ROUTE_RATE_LIMITER", "Pickup route estimates are not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await createDriverRouteEstimate(request, env, user));
  }

  if (path === "/api/driver/feedback" && request.method === "GET") {
    requireFeatureEnabled(env, "DRIVER_FEEDBACK_ENABLED", "driver_feedback_not_enabled", "Driver feedback is not available yet.");
    const user = await requireUser(request, env);
    return jsonResponse(await getDriverFeedback(request, env, user));
  }

  if (path === "/api/driver/connect-account" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getDriverConnectAccount(env, user));
  }

  if (path === "/api/driver/connect-onboarding" && request.method === "POST") {
    const user = await requireUser(request, env);
    return jsonResponse(await createDriverConnectOnboarding(request, env, user));
  }

  if (path === "/api/admin/rates" && request.method === "PATCH") {
    const user = await requireUser(request, env);
    return jsonResponse(await updatePricingRates(request, env, user));
  }

  if (path === "/api/admin/operations" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await getOwnerOperations(env, user));
  }

  if (path === "/api/admin/operations/retry" && request.method === "POST") {
    const user = await requireUser(request, env);
    return jsonResponse(await retryOwnerOperation(request, env, user));
  }

  if (path === "/api/address/reverse" && request.method === "GET") {
    ensureSameOrigin(request);
    await enforceRateLimit(request, env, "ADDRESS_RATE_LIMITER");
    return jsonResponse(await reverseAddressLookup(request, env));
  }

  if (path === "/api/address/details" && request.method === "GET") {
    ensureSameOrigin(request);
    await enforceRateLimit(request, env, "ADDRESS_RATE_LIMITER");
    const id = validatePlaceId(url.searchParams.get("id"), "address");
    if (!id.startsWith("gp_")) fail(400, "invalid_place", "Choose a Google Maps suggestion.");
    if (!(await consumeAddressBudget(env))) {
      fail(503, "address_search_limit", "Address search is busy right now. Try again later.");
    }
    const place = await getPlaceDetails(id, env);
    if (!isInsideServiceArea(place)) fail(422, "outside_service_area", "Choose a location in Ohio, Kentucky or Indiana.");
    return jsonResponse({ latitude: place.latitude, longitude: place.longitude, label: place.label });
  }

  if (path === "/api/address" && request.method === "GET") {
    await enforceRateLimit(request, env, "ADDRESS_RATE_LIMITER");
    return jsonResponse(await cachedAddressSearch(request, env));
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
    if (!weeklyRequestsEnabled(env)) fail(503, "weekly_bookings_not_enabled", "Weekly ride requests are closed.");
    const user = await requireUser(request, env);
    return jsonResponse(await createRecurringBooking(request, user, env), 201);
  }

  if (path === "/api/bookings" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listBookings(request, env, user));
  }

  const rebookQuoteMatch = /^\/api\/bookings\/([^/]+)\/rebook-quote$/.exec(path);
  if (rebookQuoteMatch && request.method === "POST") {
    await enforceRateLimit(request, env, "ROUTE_RATE_LIMITER");
    requireBookingRequestsEnabled(env);
    const user = await requireUser(request, env);
    await requireCustomer(user, env);
    let bookingId;
    try { bookingId = decodeURIComponent(rebookQuoteMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    const result = await createRebookQuote(request, env, user, bookingId);
    return jsonResponse(result, result.quote.id ? 201 : 200);
  }

  const bookingSafetyMatch = /^\/api\/bookings\/([^/]+)\/safety$/.exec(path);
  if (bookingSafetyMatch && request.method === "GET") {
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingSafetyMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await getUserBookingSafety(env, user, bookingId, url.origin));
  }

  const bookingReceiptMatch = /^\/api\/bookings\/([^/]+)\/receipt$/.exec(path);
  if (bookingReceiptMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingReceiptMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await sendBookingReceipt(env, user, bookingId));
  }

  const bookingMessagesMatch = /^\/api\/bookings\/([^/]+)\/messages$/.exec(path);
  if (bookingMessagesMatch && ["GET", "POST"].includes(request.method)) {
    if (!rideMessagesEnabled(env)) {
      fail(503, "ride_messages_not_enabled", "Ride messages are not available yet.");
    }
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingMessagesMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    if (request.method === "GET") {
      return jsonResponse(await listBookingQuickMessages(env, user, bookingId));
    }
    return jsonResponse(await sendBookingQuickMessage(request, env, user, bookingId), 201);
  }

  if (path === "/api/bookings" && request.method === "POST") {
    requireBookingRequestsEnabled(env);
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Ride requests are temporarily limited. Try again shortly.");
    const user = await requireUser(request, env);
    await requireSoloReadiness(env);
    return jsonResponse(await createBooking(request, env, user), 201);
  }

  if (path === "/api/support/assistant" && request.method === "POST") {
    requireSupportEnabled(env);
    const user = await requireUser(request, env);
    return jsonResponse(await sendSupportAssistantMessage(request, env, user), 201);
  }

  const supportConversationMatch = /^\/api\/support\/conversations\/([^/]+)$/.exec(path);
  if (supportConversationMatch && request.method === "GET") {
    const user = await requireUser(request, env);
    let conversationId;
    try { conversationId = decodeURIComponent(supportConversationMatch[1]); } catch {
      fail(400, "invalid_conversation_id", "The support conversation ID is invalid.");
    }
    return jsonResponse(await getSupportConversation(env, user, conversationId));
  }

  if (path === "/api/admin/support/conversations" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listAdminSupportConversations(request, env, user));
  }

  if (path === "/api/admin/tip-reconciliations" && request.method === "GET") {
    const user = await requireUser(request, env);
    return jsonResponse(await listAdminRideTipReconciliations(env, user));
  }

  const adminSupportMatch = /^\/api\/admin\/support\/conversations\/([^/]+)(?:\/(reply))?$/.exec(path);
  if (adminSupportMatch && ["GET", "POST", "PATCH"].includes(request.method)) {
    const user = await requireUser(request, env);
    let conversationId;
    try { conversationId = decodeURIComponent(adminSupportMatch[1]); } catch {
      fail(400, "invalid_conversation_id", "The support conversation ID is invalid.");
    }
    if (adminSupportMatch[2] === "reply" && request.method === "POST") {
      return jsonResponse(await replyAdminSupportConversation(request, env, user, conversationId), 201);
    }
    if (!adminSupportMatch[2] && request.method === "GET") {
      return jsonResponse(await getAdminSupportConversation(env, user, conversationId));
    }
    if (!adminSupportMatch[2] && request.method === "PATCH") {
      return jsonResponse(await setAdminSupportConversationStatus(request, env, user, conversationId));
    }
  }

  const bookingDriverProfileMatch = /^\/api\/bookings\/([^/]+)\/driver-profile$/.exec(path);
  if (bookingDriverProfileMatch && request.method === "GET") {
    requireFeatureEnabled(env, "DRIVER_PROFILES_ENABLED", "driver_profiles_not_enabled", "Driver profiles are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingDriverProfileMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await assignedDriverProfile(env, user, bookingId));
  }

  const riderRatingMatch = /^\/api\/bookings\/([^/]+)\/rider-rating$/.exec(path);
  if (riderRatingMatch && ["GET", "POST"].includes(request.method)) {
    requireFeatureEnabled(env, "DRIVER_FEEDBACK_ENABLED", "driver_feedback_not_enabled", "Ride ratings are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(riderRatingMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await driverRiderRating(request, env, user, bookingId), request.method === "POST" ? 201 : 200);
  }

  const blockMatch = /^\/api\/bookings\/([^/]+)\/block$/.exec(path);
  if (blockMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(blockMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await blockRideParticipant(request, env, user, bookingId));
  }

  const bookingRatingMatch = /^\/api\/bookings\/([^/]+)\/rating$/.exec(path);
  if (bookingRatingMatch && request.method === "POST") {
    requireFeatureEnabled(env, "DRIVER_FEEDBACK_ENABLED", "driver_feedback_not_enabled", "Ride ratings are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingRatingMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await submitRideRating(request, env, user, bookingId), 201);
  }

  const timePayment = /^\/api\/bookings\/([^/]+)\/extra-time-payment$/.exec(path);
  if (timePayment && request.method === "POST") {
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Extra-time payment requests are temporarily limited. Try again shortly.");
    return jsonResponse(await openExtraTimePayment(request, env, timePayment[1]), 201);
  }

  const bookingTipPaymentMatch = /^\/api\/bookings\/([^/]+)\/tip-payment-intent$/.exec(path);
  if (bookingTipPaymentMatch && request.method === "POST") {
    requireTipCheckoutEnabled(env);
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Tip payments are temporarily limited. Try again shortly.");
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingTipPaymentMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await createTipPaymentIntent(env, user, bookingId, request), 201);
  }

  const bookingTipMatch = /^\/api\/bookings\/([^/]+)\/tip$/.exec(path);
  if (bookingTipMatch && request.method === "GET") {
    requireFeatureEnabled(env, "STRIPE_TIPS_ENABLED", "tips_not_enabled", "Driver tips are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingTipMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await getBookingTip(env, user, bookingId));
  }

  const bookingPaymentIntentMatch = /^\/api\/bookings\/([^/]+)\/payment-intent$/.exec(path);
  if (bookingPaymentIntentMatch && request.method === "POST") {
    await enforceRateLimit(request, env, "BOOKING_RATE_LIMITER", "Card authorization requests are temporarily limited. Try again shortly.");
    const user = await requireUser(request, env);
    let bookingId;
    try { bookingId = decodeURIComponent(bookingPaymentIntentMatch[1]); } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    const body = await readJson(request);
    if (Object.keys(body).some(key => key !== "savedPaymentMethodId") ||
      (Object.hasOwn(body, "savedPaymentMethodId") && !validUuid(body.savedPaymentMethodId))) {
      fail(400, "invalid_payment_intent_request", "Select a saved card or use secure card entry.");
    }
    return jsonResponse(await createBookingPaymentIntent(env, user, bookingId, request, body.savedPaymentMethodId ?? null), 201);
  }

  if (path === "/api/support" && request.method === "GET") {
    requireSupportEnabled(env);
    const user = await requireUser(request, env);
    return jsonResponse(await listSupportTickets(env, user));
  }

  if (path === "/api/support" && request.method === "POST") {
    requireSupportEnabled(env);
    await enforceRateLimit(request, env, "SUPPORT_RATE_LIMITER", "Support requests are not available yet.");
    await requireUser(request, env);
    fail(410, "support_conversation_required", "Send new support messages through the private support conversation.");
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

  const driverBusyMatch = /^\/api\/bookings\/([^/]+)\/driver-busy$/.exec(path);
  if (driverBusyMatch && request.method === "POST") {
    requireFeatureEnabled(env, "RIDE_LIFECYCLE_ENABLED", "ride_lifecycle_not_enabled", "Ride status updates are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(driverBusyMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await setDriverOnOtherRide(request, env, user, bookingId));
  }

  const pickupDistanceMatch = /^\/api\/bookings\/([^/]+)\/pickup-distance$/.exec(path);
  if (pickupDistanceMatch && request.method === "POST") {
    requireFeatureEnabled(env, "RIDE_LIFECYCLE_ENABLED", "ride_lifecycle_not_enabled", "Ride status updates are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(pickupDistanceMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await recordPickupDistance(request, env, user, bookingId));
  }

  const approvePickupFeeMatch = /^\/api\/bookings\/([^/]+)\/approve-pickup-fee$/.exec(path);
  if (approvePickupFeeMatch && request.method === "POST") {
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(approvePickupFeeMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    return jsonResponse(await approvePickupFee(request, env, user, bookingId));
  }

  const waitTimerMatch = /^\/api\/bookings\/([^/]+)\/wait-timer$/.exec(path);
  if (waitTimerMatch && request.method === "POST") {
    requireFeatureEnabled(env, "RIDE_LIFECYCLE_ENABLED", "ride_lifecycle_not_enabled", "Ride status updates are not available yet.");
    const user = await requireUser(request, env);
    let bookingId;
    try {
      bookingId = decodeURIComponent(waitTimerMatch[1]);
    } catch {
      fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    }
    if (!validUuid(bookingId)) fail(400, "invalid_booking_id", "The ride request ID is invalid.");
    const body = await readJson(request);
    const action = body?.action;
    if (!["start", "stop", "adjust"].includes(action)) {
      fail(400, "invalid_wait_timer_action", "Choose start, stop, or adjust for the wait timer.");
    }
    let seconds = null;
    if (action === "adjust") {
      if (!Number.isInteger(body.seconds) || body.seconds < 0 || body.seconds > 86_400) {
        fail(400, "invalid_wait_seconds", "Wait time must be a whole number of seconds between 0 and 86,400.");
      }
      seconds = body.seconds;
    }
    const result = await supabaseRequest(env, "/rest/v1/rpc/update_booking_wait_timer", {
      method: "POST",
      accessToken: user.token,
      body: { p_booking_id: bookingId, p_action: action, p_seconds: seconds },
    });
    if (!isPlainObject(result) || !validUuid(result.bookingId)) {
      fail(502, "wait_timer_invalid_response", "The wait timer service returned an invalid response.");
    }
    return jsonResponse({ waitTimer: result });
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
    requireSupportEnabled(env);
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
    if (request.method === "GET") return jsonResponse(await listSupportTickets(env, user, bookingId));
    fail(410, "support_conversation_required", "Send new ride support messages through the private support conversation.");
  }

  const checkoutMatch = /^\/api\/bookings\/([^/]+)\/checkout-session$/.exec(path);
  if (checkoutMatch && request.method === "POST") {
    fail(410, "native_checkout_required", "Ride payments use the in-app payment form.");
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
    fail(410, "card_payment_only", "Manual and cash payment marking is unavailable. Ride payments use in-app checkout.");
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

async function runScheduledJobs(env) {
  const jobs = [
    ["tip_transfers", () => drainPendingRideTipTransfers(env)],
    ["refunds", () => drainRideRefunds(env)],
    ...(liveRides(env) ? [["card_releases", () => processPendingCardReleases(env)]] : []),
    ...(env.CASH_RIDES_ENABLED === "true" || env.DIRECT_PAYMENTS_ENABLED === "true"
      ? [["cancellation_charges", () => drainCancellationCharges(env)]] : []),
    ...(env.DIRECT_PAYMENTS_ENABLED === "true"
      ? [["direct_settlements", () => drainDirectSettlements(env)]] : []),
  ];
  const failures = [];
  for (const [name, run] of jobs) {
    try {
      await run();
      console.log(JSON.stringify({ event: "steadlane_scheduled_job", job: name, ok: true }));
    } catch (error) {
      failures.push(name);
      console.log(JSON.stringify({
        event: "steadlane_scheduled_job",
        job: name,
        ok: false,
        error: String(error?.message || error).replace(/\s+/g, " ").slice(0, 200),
      }));
    }
  }
  if (failures.length) {
    await logOperationalAlert(env, "scheduled_jobs_failed", `Scheduled jobs failed: ${failures.join(", ")}`);
  }
}

export default {
  async scheduled(_event, env, ctx) {
    const job = runScheduledJobs(env);
    if (ctx?.waitUntil) ctx.waitUntil(job);
    else await job;
  },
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
    if (url.pathname !== "/api" && !url.pathname.startsWith("/api/") && url.pathname !== "/download/android") {
      response = publicStaticResponse(request) || await fetchAssetWithBrandedNotFound(request, env);
    } else {
      try {
        response = await handleApiRequest(request, env);
      } catch (error) {
        if (error instanceof HttpError) {
          response = jsonResponse({ error: { code: error.code, message: error.message } }, error.status);
        } else {
          console.error(JSON.stringify({
            event: "steadlane_request_error",
            method: request.method,
            path: url.pathname,
            name: String(error?.name || "Error").slice(0, 60),
            message: String(error?.message || "").replace(/\s+/g, " ").slice(0, 300),
          }));
          response = jsonResponse({ error: { code: "internal_error", message: "The request could not be completed." } }, 500);
        }
      }
    }
    return addSecurityHeaders(response, env, url.protocol === "https:");
  },
};
