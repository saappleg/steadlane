import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const HOST = "127.0.0.1";
const PORT = Number(process.env.E2E_PORT || 4173);

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ACTIVE_BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const COMPLETED_BOOKING_ID = "33333333-3333-4333-8333-333333333333";
const PENDING_BOOKING_ID = "44444444-4444-4444-8444-444444444444";
const DRIVER_ID = "55555555-5555-4555-8555-555555555555";
const PAYMENT_REVIEW_ID = "66666666-6666-4666-8666-666666666666";
const FAILED_EXTRA_ID = "77777777-7777-4777-8777-777777777777";
const TIP_REVIEW_ID = "88888888-8888-4888-8888-888888888888";
const DRIVER_REQUEST_BOOKING_ID = "99999999-9999-4999-8999-999999999999";
const CASH_APP_RIDE_ID = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const CASH_APP_TOPUP_ID = "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2";
const QUICK_MESSAGE_KEYS = [
  "at_pickup", "coming_out", "two_minutes", "on_my_way", "rideshare_zone", "at_door", "running_late", "waiting",
];
const QUICK_MESSAGE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const quickMessagesByBooking = new Map();
const quickMessageClientResults = new Map();

function initialDirectPaymentVerifications() {
  return [
    {
      kind: "ride", id: CASH_APP_RIDE_ID, userId: OWNER_ID, amountCents: 2000, reference: "CA-REF-1234",
      receiptCode: "SL-ABCDEFGHIJ", bookingId: ACTIVE_BOOKING_ID, topupId: null, createdAt: isoFromNow(-12),
    },
    {
      kind: "wallet_topup", id: CASH_APP_TOPUP_ID, userId: OWNER_ID, amountCents: 2500, reference: "CA-TOPUP-1",
      receiptCode: "SLW-ABCDEFGHIJ", bookingId: null, topupId: CASH_APP_TOPUP_ID, createdAt: isoFromNow(-6),
    },
  ];
}

let directPaymentVerifications = initialDirectPaymentVerifications();
let walletBalanceCents = 0;

const ROUTE_GEOMETRY = {
  type: "LineString",
  coordinates: [
    [-84.5371, 39.1099],
    [-84.6, 39.08],
    [-84.6678, 39.0489],
  ],
};

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".webmanifest", "application/manifest+json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".ico", "image/x-icon"],
  [".txt", "text/plain; charset=utf-8"],
]);

function isoFromNow(minutes) {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function quickMessagesFor(bookingId) {
  if (!quickMessagesByBooking.has(bookingId)) {
    const driverRequest = bookingId === DRIVER_REQUEST_BOOKING_ID;
    quickMessagesByBooking.set(bookingId, [{
      id: driverRequest ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      templateKey: driverRequest ? "coming_out" : "on_my_way",
      senderRole: driverRequest ? "passenger" : "driver",
      createdAt: isoFromNow(driverRequest ? -2 : -3),
    }]);
  }
  return quickMessagesByBooking.get(bookingId);
}

function profilePayload() {
  return {
    profile: {
      id: OWNER_ID,
      email: "owner@example.test",
      role: "passenger",
      full_name: "Owner Example",
      phone: null,
      created_at: "2026-01-02T03:04:05.000Z",
      pricingAdmin: true,
    },
  };
}

function activeBooking() {
  return {
    id: ACTIVE_BOOKING_ID,
    pickup_label: "Cincinnati Union Terminal",
    destination_label: "Cincinnati/Northern Kentucky International Airport (CVG)",
    pickup_at: isoFromNow(30),
    passenger_count: 1,
    distance_miles: 13.9,
    duration_minutes: 20,
    fare_total_cents: 1990,
    stop_count: 0,
    currency: "USD",
    status: "driver_en_route",
    payment_method: "card",
    payment_status: "authorized",
    assigned_driver_id: DRIVER_ID,
    route_geometry: ROUTE_GEOMETRY,
    stops: [],
    created_at: isoFromNow(-20),
    isOwnRequest: true,
  };
}

function completedBooking() {
  return {
    id: COMPLETED_BOOKING_ID,
    pickup_label: "Cincinnati Union Terminal",
    destination_label: "Cincinnati/Northern Kentucky International Airport (CVG)",
    pickup_at: isoFromNow(-60 * 26),
    passenger_count: 1,
    distance_miles: 13.9,
    duration_minutes: 20,
    fare_total_cents: 2590,
    stop_count: 0,
    currency: "USD",
    status: "completed",
    payment_method: "card",
    payment_status: "paid",
    assigned_driver_id: DRIVER_ID,
    completed_at: isoFromNow(-60 * 25),
    route_geometry: ROUTE_GEOMETRY,
    stops: [],
    created_at: isoFromNow(-60 * 27),
    isOwnRequest: true,
  };
}

function addressSuggestions(query) {
  const lower = String(query || "").toLowerCase();
  if (/cvg|airport|terminal dr/.test(lower)) {
    return [{
      placeId: "gp_e2e_airport",
      label: "Cincinnati/Northern Kentucky International Airport (CVG), 2939 Terminal Dr, Hebron, KY 41048, USA",
      latitude: 39.0489,
      longitude: -84.6678,
    }];
  }
  if (/western|union|museum/.test(lower)) {
    return [{
      placeId: "gp_e2e_union",
      label: "Cincinnati Union Terminal, 1301 Western Ave, Cincinnati, OH 45203, USA",
      latitude: 39.1099,
      longitude: -84.5371,
    }];
  }
  return [{
    placeId: "gp_e2e_union",
    label: "Cincinnati Union Terminal, 1301 Western Ave, Cincinnati, OH 45203, USA",
    latitude: 39.1099,
    longitude: -84.5371,
  }];
}

function routeQuotePayload() {
  return {
    quote: {
      id: null,
      expiresAt: null,
      provisional: true,
      currency: "USD",
      bookingAllowed: false,
      stopCount: 0,
      route: {
        distanceMiles: 13.9,
        durationMinutes: 20,
        geometry: ROUTE_GEOMETRY,
        stops: [],
      },
      fare: {
        baseFare: 3,
        distanceCharge: 13.9,
        durationCharge: 2,
        minimumAdjustment: 0,
        bookingFee: 1,
        stopCharge: null,
        knownSubtotal: 19.9,
        total: 19.9,
        stopCount: 0,
        bookable: true,
      },
    },
  };
}

function operationsPayload() {
  return {
    operations: {
      generatedAt: new Date().toISOString(),
      counts: {
        activeRides: 1,
        pendingRequests: 1,
        paymentReview: 1,
        failedExtraTime: 1,
        tipReconciliations: 1,
      },
      activeRides: [{
        id: ACTIVE_BOOKING_ID,
        status: "driver_en_route",
        pickupLabel: "Cincinnati Union Terminal",
        destinationLabel: "Cincinnati/Northern Kentucky International Airport (CVG)",
        pickupAt: isoFromNow(30),
        paymentStatus: "authorized",
        paymentMethod: "card",
      }],
      pendingRequests: [{
        id: PENDING_BOOKING_ID,
        pickupLabel: "Cincinnati Union Terminal",
        destinationLabel: "Cincinnati/Northern Kentucky International Airport (CVG)",
        pickupAt: isoFromNow(75),
        paymentStatus: "authorized",
        dispatchStatus: "waiting",
      }],
      paymentReview: [{
        id: PAYMENT_REVIEW_ID,
        bookingId: COMPLETED_BOOKING_ID,
        kind: "card_capture",
        label: "Card charge needs review",
        amountCents: 2590,
        currency: "USD",
        createdAt: isoFromNow(-70),
      }],
      failedExtraTime: [{
        id: FAILED_EXTRA_ID,
        bookingId: COMPLETED_BOOKING_ID,
        label: "Extra-time charge failed",
        amountCents: 120,
        currency: "USD",
        createdAt: isoFromNow(-65),
      }],
      tipReconciliations: [{
        id: TIP_REVIEW_ID,
        bookingId: COMPLETED_BOOKING_ID,
        amountCents: 500,
        currency: "USD",
        status: "reconciliation_required",
        createdAt: isoFromNow(-60),
      }],
    },
  };
}

function configPayload() {
  return {
    supabaseUrl: "https://test.supabase.co",
    supabasePublishableKey: "sb_publishable_steadlane_e2e",
    bookingRequestsEnabled: true,
    stripePaymentsEnabled: false,
    stripeTestMode: true,
    stripePublishableKey: "",
    rideLifecycleEnabled: true,
    driverTrackingEnabled: true,
    driverEarningsEnabled: true,
    supportTicketsEnabled: false,
    driverProfilesEnabled: true,
    driverRouteEstimatesEnabled: true,
    driverFeedbackEnabled: true,
    driverTipsEnabled: true,
    rideMessagesEnabled: true,
    weeklyBookingsEnabled: false,
    walletEnabled: true,
    cashRidesEnabled: false,
    directPaymentsEnabled: true,
    paypalEnabled: false,
    venmoEnabled: false,
    cashAppEnabled: true,
    cashAppCashtag: "$steadlane",
    cashAppPaymentLink: null,
    supportAssistantEnabled: false,
    webPushPublicKey: null,
  };
}

function json(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function html(res, status, title, message) {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><h1>${title}</h1><p>${message}</p></body></html>`;
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100_000) return null;
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || "GET";

  if (pathname === "/api/e2e/reset" && method === "POST") {
    directPaymentVerifications = initialDirectPaymentVerifications();
    walletBalanceCents = 0;
    return json(res, 200, { reset: true });
  }
  if (pathname === "/api/config" && method === "GET") {
    return json(res, 200, configPayload());
  }
  if (pathname === "/api/rates" && method === "GET") {
    return json(res, 200, {
      currency: "USD",
      provisional: true,
      pricingVersion: "sample-v2",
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
  }
  if (pathname === "/api/address" && method === "GET") {
    return json(res, 200, { suggestions: addressSuggestions(url.searchParams.get("q")) });
  }
  if (pathname === "/api/address/reverse" && method === "GET") {
    const latitude = Number(url.searchParams.get("lat"));
    const longitude = Number(url.searchParams.get("lon"));
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return json(res, 400, { error: { code: "invalid_location", message: "A valid location is required." } });
    }
    const nearAirport = Math.abs(latitude - 39.0489) < 0.03;
    return json(res, 200, {
      place: {
        placeId: nearAirport ? "gp_e2e_cvg" : "gp_e2e_union",
        label: nearAirport
          ? "Cincinnati/Northern Kentucky International Airport (CVG), 2939 Terminal Dr, Hebron, KY 41048, USA"
          : "Cincinnati Union Terminal, 1301 Western Ave, Cincinnati, OH 45203, USA",
        latitude,
        longitude,
      },
    });
  }
  if (pathname === "/api/route-quote" && method === "POST") {
    if (!(await readJsonBody(req))) return json(res, 400, { error: { code: "invalid_json", message: "Invalid request." } });
    return json(res, 200, routeQuotePayload());
  }
  if (pathname === "/api/map/static" && method === "GET") {
    res.writeHead(200, {
      "content-type": "image/png",
      "cache-control": "no-store",
      "content-length": TINY_PNG.length,
    });
    return res.end(TINY_PNG);
  }
  if (pathname === "/api/me" && method === "GET") {
    return json(res, 200, profilePayload());
  }
  if (pathname === "/api/bookings" && method === "GET") {
    return json(res, 200, { bookings: [activeBooking(), completedBooking()] });
  }
  if (pathname === `/api/bookings/${ACTIVE_BOOKING_ID}/tracking` && method === "GET") {
    return json(res, 200, {
      tracking: {
        bookingId: ACTIVE_BOOKING_ID,
        status: "driver_en_route",
        pickupAt: activeBooking().pickup_at,
        driverName: "Sam Driver",
        location: { latitude: 39.06, longitude: -84.6, recordedAt: isoFromNow(-0.2) },
        distanceMeters: 2400,
        etaSeconds: 420,
        etaUpdatedAt: isoFromNow(-0.2),
        activity: [],
      },
    });
  }
  if (pathname === `/api/bookings/${ACTIVE_BOOKING_ID}/safety` && method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    return json(res, 200, {
      safety: {
        boardingCode: "4821",
        shareUrl: `http://${HOST}:${PORT}/api/trip-share/mock-share-token`,
        shareExpiresAt: isoFromNow(12 * 60),
      },
    });
  }
  const messagesMatch = pathname.match(/^\/api\/bookings\/([^/]+)\/messages$/);
  if (messagesMatch && (method === "GET" || method === "POST")) {
    const bookingId = messagesMatch[1];
    if (![ACTIVE_BOOKING_ID, DRIVER_REQUEST_BOOKING_ID].includes(bookingId)) {
      return json(res, 404, { error: { code: "booking_not_found", message: "That ride could not be found." } });
    }
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    if (method === "GET") {
      return json(res, 200, { messages: quickMessagesFor(bookingId) });
    }
    const body = await readJsonBody(req);
    if (
      !body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["templateKey", "clientMessageId"].includes(key)) ||
      !QUICK_MESSAGE_KEYS.includes(body.templateKey) || !QUICK_MESSAGE_UUID.test(body.clientMessageId)
    ) {
      return json(res, 400, { error: { code: "invalid_quick_message", message: "Choose a preset quick message." } });
    }
    const clientKey = `${bookingId}:${body.clientMessageId}`;
    const existing = quickMessageClientResults.get(clientKey);
    if (existing) return json(res, 201, { message: existing });
    const message = {
      id: randomUUID(),
      templateKey: body.templateKey,
      senderRole: bookingId === DRIVER_REQUEST_BOOKING_ID ? "driver" : "passenger",
      createdAt: new Date().toISOString(),
    };
    quickMessagesFor(bookingId).push(message);
    quickMessageClientResults.set(clientKey, message);
    return json(res, 201, { message });
  }
  if (pathname === `/api/bookings/${COMPLETED_BOOKING_ID}/receipt` && method === "POST") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    await readJsonBody(req);
    return json(res, 503, {
      error: {
        code: "email_not_configured",
        message: "Email receipts are not set up yet. Use Copy or save receipt instead.",
      },
    });
  }
  if (pathname === "/api/driver/route-estimate" && method === "POST") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    const body = await readJsonBody(req);
    if (!body || typeof body.bookingId !== "string" || !body.origin) {
      return json(res, 400, { error: { code: "invalid_route_estimate", message: "Provide the current location and ride request." } });
    }
    return json(res, 200, {
      route: { distanceMeters: 4_800, durationSeconds: 421, geometry: ROUTE_GEOMETRY },
      offer: {
        currency: "USD", fareCents: 1990, bookingFeeCents: 100, stripeFeeCents: 88, feesCents: 188,
        pickupFeeCents: 75, pickupFeeApproved: false,
        pickup: { distanceMiles: 2.98, durationMinutes: 7, payCents: 75, payPerMileCents: 25, payPerHourCents: 643 },
        trip: { distanceMiles: 13.9, durationMinutes: 20, payCents: 1802, payPerMileCents: 130, payPerHourCents: 5406 },
        total: { distanceMiles: 16.88, durationMinutes: 27, payCents: 1877, payPerMileCents: 111, payPerHourCents: 4171 },
      },
    });
  }
  if (pathname === "/api/customer/drivers" && method === "GET") {
    return json(res, 200, { drivers: [] });
  }
  if (pathname === "/api/customer/favorites" && method === "GET") {
    return json(res, 200, { driverIds: [] });
  }
  if (pathname === "/api/admin/operations" && method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    return json(res, 200, operationsPayload());
  }
  if (pathname === "/api/admin/direct-payments" && method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    return json(res, 200, { verifications: directPaymentVerifications.map((row) => ({ ...row })) });
  }
  const directPaymentVerifyMatch = pathname.match(/^\/api\/admin\/direct-payments\/([^/]+)\/verify$/);
  if (directPaymentVerifyMatch && method === "POST") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    const body = await readJsonBody(req);
    if (
      !body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((key) => !["kind", "approve"].includes(key)) ||
      !["ride", "wallet_topup"].includes(body.kind) || typeof body.approve !== "boolean"
    ) {
      return json(res, 400, { error: { code: "invalid_verification", message: "Choose the payment type and approve or reject it." } });
    }
    const id = directPaymentVerifyMatch[1];
    const row = directPaymentVerifications.find((item) => item.id === id && item.kind === body.kind);
    if (!row) {
      return json(res, 409, { error: { code: "verification_not_pending", message: "This Cash App payment is no longer waiting for review." } });
    }
    directPaymentVerifications = directPaymentVerifications.filter((item) => item !== row);
    const verification = {
      resolved: true, kind: row.kind, id: row.id, approved: body.approve,
      userId: row.userId, amountCents: row.amountCents, receiptCode: row.receiptCode,
    };
    if (row.kind === "ride") verification.bookingId = row.bookingId;
    if (row.kind === "wallet_topup" && body.approve) {
      walletBalanceCents += row.amountCents;
      verification.balanceCents = walletBalanceCents;
    }
    return json(res, 200, { verification });
  }
  if (pathname === "/api/wallet" && method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    return json(res, 200, {
      wallet: { balanceCents: walletBalanceCents, heldCents: 0, availableCents: walletBalanceCents, currency: "USD" },
      transactions: [], topups: [],
    });
  }
  if (pathname === "/api/payment-methods" && method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    return json(res, 200, { methods: [] });
  }
  if (pathname === "/api/wallet/topups" && method === "POST") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    const body = await readJsonBody(req);
    if (!body || typeof body !== "object" || Array.isArray(body) || ![2500, 5000, 10000].includes(body.amountCents) || body.provider !== "cash_app") {
      return json(res, 400, { error: { code: "invalid_topup", message: "Choose a $25, $50, or $100 Cash App top-up." } });
    }
    // Leave out cashtag and paymentLink so the dialog uses the single-$ config fallback.
    return json(res, 201, {
      topup: {
        topupId: randomUUID(), provider: "cash_app", status: "pending",
        amountCents: body.amountCents, receiptCode: "SLW-ABCDEFGHIJ",
      },
    });
  }
  if (pathname === "/api/admin/operations/retry" && method === "POST") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    const body = await readJsonBody(req);
    if (!body || !["card_releases", "tip_transfers", "refunds"].includes(body.job)) {
      return json(res, 400, { error: { code: "invalid_job", message: "Choose a valid job." } });
    }
    return json(res, 200, { result: { job: body.job } });
  }
  if (pathname === "/api/account/export" && method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
    }
    return json(res, 200, {
      exportedAt: new Date().toISOString(),
      account: {
        profile: {
          id: OWNER_ID,
          role: "passenger",
          full_name: "Owner Example",
          email: "owner@example.test",
        },
        email: "owner@example.test",
      },
      bookings: [activeBooking(), completedBooking()],
    });
  }
  if (pathname === "/api/client-events" && method === "POST") {
    const body = await readJsonBody(req);
    const singleEvent = body && !Array.isArray(body) && (typeof body.type === "string" || typeof body.name === "string");
    const events = Array.isArray(body?.events) ? body.events : singleEvent ? [body] : null;
    if (!events || events.length < 1 || events.length > 10) {
      return json(res, 400, { error: { code: "invalid_events", message: "Send one to ten client events." } });
    }
    return json(res, 202, { accepted: events.length });
  }
  if (pathname.startsWith("/api/trip-share/") && method === "GET") {
    return html(res, 404, "Ride link not found", "This ride link is invalid or has expired.");
  }
  if (pathname === "/api/bookings/00000000-0000-0000-0000-000000000000/safety" && method === "GET") {
    return json(res, 401, { error: { code: "sign_in_required", message: "Sign in to continue." } });
  }

  console.error(`[mock] unhandled API request: ${method} ${url.pathname}`);
  return json(res, 404, { error: { code: "not_found", message: "Not found." } });
}

async function handleStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end("Bad request");
    return;
  }
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = resolve(join(ROOT, normalize(relative)));
  if (target !== ROOT && !target.startsWith(`${ROOT}${sep}`)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const info = await stat(target);
    if (!info.isFile()) throw new Error("not a file");
    const body = await readFile(target);
    const contentType = CONTENT_TYPES.get(extname(target).toLowerCase()) || "application/octet-stream";
    res.writeHead(200, {
      "content-type": contentType,
      "content-length": body.length,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": "geolocation=(self), camera=(), microphone=()",
      "content-security-policy":
        "default-src 'self'; script-src 'self' https://js.stripe.com; style-src 'self'; img-src 'self' data: blob: https://steadlane.now; connect-src 'self' https://test.supabase.co https://api.stripe.com; frame-src https://js.stripe.com https://*.stripe.com; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found");
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      await handleStatic(req, res, url);
    }
  } catch (error) {
    console.error("[mock] error", error);
    if (!res.headersSent) json(res, 500, { error: { code: "internal_error", message: "Mock error." } });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Steadlane mock server listening on http://${HOST}:${PORT}`);
});
