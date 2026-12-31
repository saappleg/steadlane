import assert from "node:assert/strict";
import test from "node:test";
import { createBookingApi, QUICK_MESSAGE_TEMPLATE_KEYS } from "../src/booking-api.js";

const ORIGIN = "https://steadlane.example";
const BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const EVENT_ID = "33333333-3333-4333-8333-333333333333";
const TICKET_ID = "44444444-4444-4444-8444-444444444444";
const DRIVER_ID = "55555555-5555-4555-8555-555555555555";
const DISPATCH_EVENT_ID = "66666666-6666-4666-8666-666666666666";

function installBrowserWindow(t) {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { origin: ORIGIN } };
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
}

function installFetchMock(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("booking API exposes lifecycle, tracking, earnings, and support methods", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    requests.push({ url, method: init.method || "GET", headers, body: init.body });
    assert.equal(url.origin, ORIGIN);
    assert.equal(headers.get("authorization"), "Bearer android-test-token");
    switch (url.pathname) {
      case `/api/bookings/${BOOKING_ID}/lifecycle`:
        return jsonResponse({ booking: { id: BOOKING_ID, status: "driver_en_route" } });
      case `/api/bookings/${BOOKING_ID}/location`:
        if ((init.method || "GET") === "PUT") {
          return jsonResponse({ location: { latitude: 39.1, longitude: -84.5, recordedAt: "2026-12-07T12:00:00.000Z" } });
        }
        return jsonResponse({ location: null });
      case `/api/bookings/${BOOKING_ID}/tracking`:
        return jsonResponse({ tracking: {
          bookingId: BOOKING_ID,
          status: "in_progress",
          pickupAt: "2026-12-07T11:00:00.000Z",
          driverName: "Driver Example",
          location: { latitude: 39.1, longitude: -84.5, recordedAt: "2026-12-07T12:00:00.000Z" },
          distanceMeters: 4_000,
          etaSeconds: 600,
          etaUpdatedAt: "2026-12-07T12:00:00.000Z",
          activity: [
            { id: EVENT_ID, type: "status_changed", status: "in_progress", createdAt: "2026-12-07T11:55:00.000Z" },
            {
              id: DISPATCH_EVENT_ID,
              type: "dispatch_updated",
              message: "A driver declined this request. Steadlane is checking the next listed driver.",
              createdAt: "2026-12-07T11:56:00.000Z",
            },
          ],
        } });
      case "/api/driver/earnings":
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
            bookingId: BOOKING_ID,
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
      case "/api/support":
        if ((init.method || "GET") === "POST") {
          return jsonResponse({ ticket: {
            id: TICKET_ID,
            bookingId: null,
            category: "account",
            message: "Help with my account",
            status: "new",
            createdAt: "2026-12-07T12:00:00.000Z",
          } }, 201);
        }
        return jsonResponse({ tickets: [{
          id: TICKET_ID,
          bookingId: null,
          category: "account",
          message: "Help with my account",
          status: "new",
          createdAt: "2026-12-07T12:00:00.000Z",
        }] });
      case `/api/bookings/${BOOKING_ID}/support`:
        if ((init.method || "GET") === "POST") {
          return jsonResponse({ ticket: {
            id: TICKET_ID,
            bookingId: BOOKING_ID,
            category: "ride",
            message: "Question about this ride",
            status: "new",
            createdAt: "2026-12-07T12:00:00.000Z",
          } }, 201);
        }
        return jsonResponse({ tickets: [{
          id: TICKET_ID,
          bookingId: BOOKING_ID,
          category: "ride",
          message: "Question about this ride",
          status: "new",
          createdAt: "2026-12-07T12:00:00.000Z",
        }] });
      default:
        assert.fail(`Unexpected request: ${url.pathname}`);
    }
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const lifecycle = await api.updateBookingLifecycle({ bookingId: BOOKING_ID, status: "driver_en_route" });
  const location = await api.updateDriverLocation({
    bookingId: BOOKING_ID,
    latitude: 39.1,
    longitude: -84.5,
    recordedAt: "2026-12-07T12:00:00.000Z",
  });
  const cleared = await api.clearDriverLocation({ bookingId: BOOKING_ID });
  const tracking = await api.getBookingTracking({ bookingId: BOOKING_ID });
  const earnings = await api.getDriverEarnings();
  const accountTickets = await api.listSupportTickets();
  const rideTickets = await api.listSupportTickets({ bookingId: BOOKING_ID });
  const accountTicket = await api.createSupportTicket({ category: "account", message: "Help with my account" });
  const rideTicket = await api.createSupportTicket({ bookingId: BOOKING_ID, category: "ride", message: "Question about this ride" });

  assert.equal(lifecycle.booking.status, "driver_en_route");
  assert.deepEqual(location.location, { latitude: 39.1, longitude: -84.5, recordedAt: "2026-12-07T12:00:00.000Z" });
  assert.deepEqual(cleared, { location: null });
  assert.equal(tracking.tracking.location.latitude, 39.1);
  assert.equal(tracking.tracking.activity[0].status, "in_progress");
  assert.equal(tracking.tracking.activity[1].type, "dispatch_updated");
  assert.match(tracking.tracking.activity[1].message, /next listed driver/);
  assert.equal(earnings.summary.grossCompletedFareCents, 2_800);
  assert.equal(earnings.summary.takeHomePayCents, 2_580);
  assert.equal(earnings.summary.estimatedStripeFeeCount, 0);
  assert.equal(earnings.activity[0].paymentStatus, "received");
  assert.equal(earnings.activity[0].stripeFeeCents, 120);
  assert.equal(earnings.activity[0].stripeFeeEstimated, false);
  assert.equal(earnings.activity[0].takeHomePayCents, 2_580);
  assert.equal(accountTickets.tickets[0].bookingId, null);
  assert.equal(rideTickets.tickets[0].bookingId, BOOKING_ID);
  assert.equal(accountTicket.ticket.category, "account");
  assert.equal(rideTicket.ticket.category, "ride");

  assert.deepEqual(requests.map(({ url, method }) => [url.pathname, method]), [
    [`/api/bookings/${BOOKING_ID}/lifecycle`, "POST"],
    [`/api/bookings/${BOOKING_ID}/location`, "PUT"],
    [`/api/bookings/${BOOKING_ID}/location`, "DELETE"],
    [`/api/bookings/${BOOKING_ID}/tracking`, "GET"],
    ["/api/driver/earnings", "GET"],
    ["/api/support", "GET"],
    [`/api/bookings/${BOOKING_ID}/support`, "GET"],
    ["/api/support", "POST"],
    [`/api/bookings/${BOOKING_ID}/support`, "POST"],
  ]);
  assert.deepEqual(JSON.parse(requests[0].body), { status: "driver_en_route" });
  assert.deepEqual(JSON.parse(requests[1].body), {
    latitude: 39.1,
    longitude: -84.5,
    recordedAt: "2026-12-07T12:00:00.000Z",
  });
  assert.equal(requests[2].body, undefined);
});

test("booking API rejects malformed live tracking and earnings response fields", async (t) => {
  installBrowserWindow(t);
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/tracking")) {
      return jsonResponse({ tracking: { bookingId: BOOKING_ID, status: "in_progress", location: { latitude: 200, longitude: -84, recordedAt: "bad" } } });
    }
    return jsonResponse({ summary: { currency: "USD", completedRideCount: -1 } });
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(() => api.getBookingTracking({ bookingId: BOOKING_ID }), /invalid ride update/);
  await assert.rejects(() => api.getDriverEarnings(), /invalid summary/);
});

test("booking API supports driver preferences, directory opt-in, owner rates, and requested drivers", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  const pickupAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ path: url.pathname, search: url.search, method: init.method || "GET", body });
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer android-test-token");
    if (url.pathname === "/api/me") {
      return jsonResponse({ profile: { id: BOOKING_ID, role: "passenger", pricingAdmin: true } });
    }
    if (url.pathname === "/api/customer/drivers") {
      assert.equal(url.searchParams.get("pickupAt"), pickupAt);
      return jsonResponse({ drivers: [{
        id: DRIVER_ID,
        displayName: "Driver Example",
        available: true,
        isFavorite: true,
        favoritePosition: 1,
        hometown: "Cincinnati, Ohio",
        languages: ["English"],
        vehicle: { make: "Honda", model: "Accord", color: "Blue" },
        drivingStory: "Saving for nursing school.",
        hasPhoto: true,
        rating: { average: 4.5, count: 2 },
      }] });
    }
    if (url.pathname === "/api/customer/favorites") {
      if ((init.method || "GET") === "PUT") return jsonResponse({ driverIds: body.driverIds });
      return jsonResponse({ driverIds: [DRIVER_ID] });
    }
    if (url.pathname === "/api/driver/directory-profile") {
      return jsonResponse({ profile: {
        visible: true, displayName: "Driver Example", hometown: "Cincinnati, Ohio", languages: ["English"],
        vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: "Saving for nursing school.",
        licensePlate: "ABC1234", photoAvailable: false,
      } });
    }
    if (url.pathname === "/api/admin/rates") {
      return jsonResponse({ currency: "USD", provisional: true, rates: body.rates });
    }
    if (url.pathname === "/api/bookings") {
      return jsonResponse({ booking: {
        id: BOOKING_ID,
        status: "pending",
        requestedDriverName: "Driver Example",
        dispatchStatus: "waiting",
        dispatchMessage: "Your request is waiting for driver availability.",
        cancellationReason: null,
      } }, 201);
    }
    assert.fail(`Unexpected request: ${url.pathname}`);
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const profile = await api.getProfile();
  const directory = await api.listCustomerDrivers({ pickupAt });
  const favorites = await api.getCustomerFavorites();
  const savedFavorites = await api.updateCustomerFavorites({ driverIds: [DRIVER_ID] });
  const driverProfile = await api.getDriverDirectoryProfile();
  const updatedProfile = await api.updateDriverDirectoryProfile({
    visible: true, displayName: " Driver Example ", hometown: " Cincinnati, Ohio ", languages: ["English"],
    vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: " Saving for nursing school. ",
    licensePlate: "abc1234",
  });
  const rates = {
    baseFare: 3.5,
    perMile: 2.1,
    perMinute: 0.35,
    minimumFare: 8,
    bookingFee: 1,
    stopFeePerStop: null,
  };
  const rateResult = await api.updateAdminRates({ rates });
  const booking = await api.createBooking({
    quoteId: "quote-test",
    idempotencyKey: "idem-test",
    paymentMethod: "card",
    requestedDriverId: DRIVER_ID,
    termsAccepted: true,
    termsVersion: "2026-12-28",
  });

  assert.equal(profile.pricingAdmin, true);
  assert.deepEqual(directory.drivers[0], {
    id: DRIVER_ID,
    displayName: "Driver Example",
    available: true,
    isFavorite: true,
    favoritePosition: 1,
    hometown: "Cincinnati, Ohio",
    languages: ["English"],
    vehicle: { make: "Honda", model: "Accord", color: "Blue" },
    drivingStory: "Saving for nursing school.",
    hasPhoto: true,
    rating: { average: 4.5, count: 2 },
  });
  assert.deepEqual(favorites, { driverIds: [DRIVER_ID] });
  assert.deepEqual(savedFavorites, { driverIds: [DRIVER_ID] });
  assert.equal(driverProfile.profile.visible, true);
  assert.deepEqual(updatedProfile.profile, {
    visible: true, displayName: "Driver Example", hometown: "Cincinnati, Ohio", languages: ["English"],
    vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: "Saving for nursing school.",
    licensePlate: "ABC1234", photoAvailable: false, photoUrl: null,
  });
  assert.deepEqual(rateResult.rates, rates);
  assert.equal(booking.booking.requestedDriverName, "Driver Example");
  assert.equal(booking.booking.dispatchStatus, "waiting");
  assert.equal(booking.booking.dispatchMessage, "Your request is waiting for driver availability.");
  assert.deepEqual(requests.map(({ path, method }) => [path, method]), [
    ["/api/me", "GET"],
    ["/api/customer/drivers", "GET"],
    ["/api/customer/favorites", "GET"],
    ["/api/customer/favorites", "PUT"],
    ["/api/driver/directory-profile", "GET"],
    ["/api/driver/directory-profile", "PATCH"],
    ["/api/admin/rates", "PATCH"],
    ["/api/bookings", "POST"],
  ]);
  assert.deepEqual(requests.find(({ path, method }) => path === "/api/customer/favorites" && method === "PUT").body, {
    driverIds: [DRIVER_ID],
  });
  assert.deepEqual(requests.find(({ path, method }) => path === "/api/driver/directory-profile" && method === "PATCH").body, {
    visible: true,
    displayName: "Driver Example",
    hometown: "Cincinnati, Ohio",
    languages: ["English"],
    vehicle: { make: "Honda", model: "Accord", color: "Blue" },
    drivingStory: "Saving for nursing school.",
    licensePlate: "ABC1234",
  });
  assert.deepEqual(requests.find(({ path }) => path === "/api/admin/rates").body, { rates });
  assert.deepEqual(requests.find(({ path }) => path === "/api/bookings").body, {
    quoteId: "quote-test",
    idempotencyKey: "idem-test",
    paymentMethod: "card",
    requestedDriverId: DRIVER_ID,
    termsAccepted: true,
    termsVersion: "2026-12-28",
  });
});

test("booking API validates favorite bounds, directory names, and driver identifiers", async (t) => {
  installBrowserWindow(t);
  installFetchMock(t, async () => jsonResponse({ driverIds: [] }));
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(() => api.updateCustomerFavorites({ driverIds: [DRIVER_ID, DRIVER_ID] }), /unique driver profiles/);
  await assert.rejects(() => api.updateDriverDirectoryProfile({
    visible: true, displayName: " ", hometown: "Cincinnati", languages: ["English"],
    vehicle: { make: "Honda", model: "Accord", color: "Blue" }, drivingStory: "", licensePlate: "ABC1234",
  }), /display name/);
  await assert.rejects(() => api.createBooking({ quoteId: "q", idempotencyKey: "i", paymentMethod: "card", termsVersion: "2026-12-28" }), /Agree to the Service terms/);
  await assert.rejects(() => api.createBooking({ quoteId: "q", idempotencyKey: "i", paymentMethod: "card", termsAccepted: true, termsVersion: "current" }), /Agree to the Service terms/);
  await assert.rejects(() => api.createBooking({ quoteId: "q", idempotencyKey: "i", paymentMethod: "tap_to_pay", requestedDriverId: DRIVER_ID, termsAccepted: true, termsVersion: "2026-12-28" }), /Choose an available payment method/);
  await assert.rejects(() => api.createBooking({ quoteId: "q", idempotencyKey: "i", paymentMethod: "card", requestedDriverId: "bad", termsAccepted: true, termsVersion: "2026-12-28" }), /valid preferred driver/);
});

test("booking API blocks weekly ride requests before network access", async (t) => {
  installBrowserWindow(t);
  let fetchCalls = 0;
  installFetchMock(t, async () => {
    fetchCalls += 1;
    throw new Error("Weekly requests must be blocked before network access.");
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const input = {
    quoteId: "quote-weekly",
    idempotencyKey: "idem-weekly",
    weekdays: [1, 3],
    startDate: "2026-12-08",
    endDate: "2026-12-31",
    pickupTime: "09:00",
    paymentMethod: "cash",
  };
  await assert.rejects(
    () => api.createRecurringBooking({ ...input, requestedDriverId: DRIVER_ID }),
    /Weekly ride requests are unavailable/,
  );
  await assert.rejects(() => api.createRecurringBooking(input), /Weekly ride requests are unavailable/);
  assert.equal(fetchCalls, 0);
});

test("booking API lists owner accounts and changes passenger or combined driver access", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  const cursor = { createdAt: "2026-01-01T00:00:00.000Z", id: DRIVER_ID };
  const passengerAccount = {
    id: BOOKING_ID,
    email: "passenger@example.test",
    fullName: "Passenger Example",
    role: "passenger",
    emailConfirmedAt: "2026-01-02T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const unconfirmedAccount = {
    id: DRIVER_ID,
    email: "new-driver@example.test",
    fullName: "New Driver",
    role: "passenger",
    emailConfirmedAt: null,
    createdAt: "2025-12-30T00:00:00.000Z",
  };
  const driverAccount = { ...passengerAccount, role: "driver" };
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ path: url.pathname, search: url.search, method: init.method || "GET", body });
    assert.equal(url.origin, ORIGIN);
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer android-test-token");
    if (url.pathname === "/api/admin/accounts") {
      assert.equal(url.searchParams.get("search"), "driver% name");
      assert.equal(url.searchParams.get("afterCreatedAt"), cursor.createdAt);
      assert.equal(url.searchParams.get("afterId"), cursor.id);
      return jsonResponse({ accounts: [passengerAccount, unconfirmedAccount], nextCursor: null });
    }
    if (url.pathname === "/api/admin/accounts/" + BOOKING_ID + "/role") {
      assert.equal((init.method || "GET"), "PATCH");
      assert.deepEqual(body, { role: "driver", checksAttested: true });
      return jsonResponse({ account: driverAccount });
    }
    assert.fail("Unexpected request: " + url.pathname);
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const page = await api.listAdminAccounts({ search: " driver% name ", cursor });
  const updated = await api.updateAdminAccountRole({ accountId: BOOKING_ID, role: "driver", checksAttested: true });

  assert.deepEqual(page, { accounts: [passengerAccount, unconfirmedAccount], nextCursor: null });
  assert.equal(updated.account.role, "driver");
  assert.equal(updated.account.emailConfirmedAt, passengerAccount.emailConfirmedAt);
  assert.deepEqual(requests.map(({ path, method }) => [path, method]), [
    ["/api/admin/accounts", "GET"],
    ["/api/admin/accounts/" + BOOKING_ID + "/role", "PATCH"],
  ]);
  assert.deepEqual(JSON.parse(requests[0].search ? JSON.stringify(Object.fromEntries(new URLSearchParams(requests[0].search))) : "{}"), {
    search: "driver% name",
    afterCreatedAt: cursor.createdAt,
    afterId: cursor.id,
  });

  await assert.rejects(
    () => api.updateAdminAccountRole({ accountId: BOOKING_ID, role: "both" }),
    /passenger-only or driver and passenger access/,
  );
  await assert.rejects(
    () => api.updateAdminAccountRole({ accountId: BOOKING_ID, role: "driver" }),
    /license, insurance, and background checks are complete/,
  );
  await assert.rejects(
    () => api.listAdminAccounts({ search: "x".repeat(121) }),
    /up to 120 letters or numbers/,
  );
  await assert.rejects(
    () => api.listAdminAccounts({ cursor: { createdAt: "bad", id: DRIVER_ID } }),
    /cursor is invalid/,
  );
});

test("booking API rejects malformed account pages and role updates", async (t) => {
  installBrowserWindow(t);
  let responsePayload = { accounts: [], nextCursor: null };
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.pathname === "/api/admin/accounts") return jsonResponse(responsePayload);
    return jsonResponse({ account: {
      id: BOOKING_ID,
      email: "passenger@example.test",
      fullName: "Passenger Example",
      role: "passenger",
      emailConfirmedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    } });
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });

  responsePayload = { accounts: [{ id: BOOKING_ID, email: "person@example.test", role: "owner" }], nextCursor: null };
  await assert.rejects(() => api.listAdminAccounts(), /invalid details/);

  responsePayload = { accounts: [], nextCursor: { createdAt: "bad", id: DRIVER_ID } };
  await assert.rejects(() => api.listAdminAccounts(), /invalid details/);

  await assert.rejects(
    () => api.updateAdminAccountRole({ accountId: BOOKING_ID, role: "passenger" }),
    /could not be confirmed/,
  );
});

test("booking API submits and reads driver access, then owner-lists and attests review decisions", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  const application = {
    id: EVENT_ID,
    status: "pending",
    submittedAt: "2026-12-08T10:00:00.000Z",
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
        createdAt: "2026-12-08T10:00:00.000Z",
        checksAttested: false,
        attestedAt: null,
      },
    ],
    historyHasMore: false,
  };
  const pendingItem = {
    id: EVENT_ID,
    accountId: DRIVER_ID,
    email: "driver@example.test",
    fullName: "Driver Example",
    status: "pending",
    submittedAt: application.submittedAt,
    reviewedAt: null,
    emailConfirmedAt: "2026-12-01T10:00:00.000Z",
    createdAt: "2026-11-30T10:00:00.000Z",
    checksAttested: false,
    attestedAt: null,
    attestedBy: null,
  };
  const approvedItem = {
    ...pendingItem,
    status: "approved",
    reviewedAt: "2026-12-09T10:00:00.000Z",
    checksAttested: true,
    attestedAt: "2026-12-09T10:00:00.000Z",
    attestedBy: BOOKING_ID,
  };
  const cursor = { submittedAt: "2026-01-01T00:00:00.000Z", id: DRIVER_ID };
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    const method = init.method || "GET";
    requests.push({ path: url.pathname, search: url.search, method, body });
    assert.equal(url.origin, ORIGIN);
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer android-test-token");
    if (url.pathname === "/api/driver-access-application" && method === "GET") {
      return jsonResponse({ application });
    }
    if (url.pathname === "/api/driver-access-application" && method === "POST") {
      return jsonResponse({ application }, 201);
    }
    if (url.pathname === "/api/admin/driver-access-applications") {
      assert.equal(url.searchParams.get("status"), "pending");
      assert.equal(url.searchParams.get("search"), "driver% name");
      assert.equal(url.searchParams.get("afterSubmittedAt"), cursor.submittedAt);
      assert.equal(url.searchParams.get("afterId"), cursor.id);
      return jsonResponse({ applications: [pendingItem], nextCursor: null });
    }
    if (url.pathname === "/api/admin/driver-access-applications/" + EVENT_ID) {
      assert.equal(method, "PATCH");
      assert.deepEqual(body, { decision: "approved", checksAttested: true });
      return jsonResponse({ application: approvedItem });
    }
    assert.fail("Unexpected request: " + method + " " + url.pathname);
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  assert.deepEqual(await api.getMyDriverAccessApplication(), { application });
  assert.deepEqual(await api.submitDriverAccessApplication(), { application });
  const page = await api.listAdminDriverAccessApplications({ search: " driver% name ", cursor });
  const reviewed = await api.reviewAdminDriverAccessApplication({
    applicationId: EVENT_ID,
    decision: "approved",
    checksAttested: true,
  });

  assert.deepEqual(page, { applications: [pendingItem], nextCursor: null });
  assert.deepEqual(reviewed.application, approvedItem);
  assert.deepEqual(requests.map(({ path, method }) => [path, method]), [
    ["/api/driver-access-application", "GET"],
    ["/api/driver-access-application", "POST"],
    ["/api/admin/driver-access-applications", "GET"],
    ["/api/admin/driver-access-applications/" + EVENT_ID, "PATCH"],
  ]);
  assert.deepEqual(requests[1].body, {});
  assert.equal(requests[2].search.includes("afterSubmittedAt"), true);
  assert.equal(requests[2].search.includes("afterId=" + DRIVER_ID), true);
  assert.deepEqual(reviewed.application, approvedItem);
});

test("booking API validates driver access review attestation, page cursors, and response shape", async (t) => {
  installBrowserWindow(t);
  let responsePayload = { applications: [], nextCursor: null };
  installFetchMock(t, async () => jsonResponse(responsePayload));
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });

  await assert.rejects(
    () => api.reviewAdminDriverAccessApplication({ applicationId: EVENT_ID, decision: "approved" }),
    /license, insurance, and background checks are complete/,
  );
  await assert.rejects(
    () => api.reviewAdminDriverAccessApplication({ applicationId: EVENT_ID, decision: "declined", checksAttested: true }),
    /declined request cannot include an approval attestation/,
  );
  await assert.rejects(
    () => api.listAdminDriverAccessApplications({ status: "other" }),
    /valid driver access status/,
  );
  await assert.rejects(
    () => api.listAdminDriverAccessApplications({ search: "x".repeat(121) }),
    /up to 120 letters or numbers/,
  );
  await assert.rejects(
    () => api.listAdminDriverAccessApplications({ cursor: { submittedAt: "bad", id: DRIVER_ID } }),
    /cursor is invalid/,
  );

  responsePayload = {
    applications: [{
      id: EVENT_ID,
      accountId: DRIVER_ID,
      email: "driver@example.test",
      fullName: "Driver Example",
      status: "approved",
      submittedAt: "2026-12-08T10:00:00.000Z",
      reviewedAt: "2026-12-09T10:00:00.000Z",
      emailConfirmedAt: "2026-12-01T10:00:00.000Z",
      createdAt: "2026-11-30T10:00:00.000Z",
      checksAttested: false,
      attestedAt: null,
      attestedBy: null,
    }],
    nextCursor: null,
  };
  await assert.rejects(() => api.listAdminDriverAccessApplications(), /invalid details/);
});

test("booking API normalizes native test payments, private ratings, driver routes, and support messages", async (t) => {
  installBrowserWindow(t);
  const publishableKey = "pk_test_steadlane_test_worker_publishable_key_001";
  const paymentIntentId = "pi_steadlaneapi001";
  const clientSecret = `${paymentIntentId}_secret_api001`;
  const feedbackCreatedAt = "2026-12-09T18:00:00.000Z";
  const supportUpdatedAt = "2026-12-09T18:01:00.000Z";
  const calls = [];
  let feedbackCalls = 0;
  let supportListCalls = 0;
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: url.pathname, search: url.search, method: init.method || "GET", body });
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer android-test-token");
    if (url.pathname === `/api/bookings/${BOOKING_ID}/payment-intent`) {
      return jsonResponse({ payment: {
        paymentIntentId, clientSecret, publishableKey, amountCents: 2_800, currency: "usd", testMode: true,
      } }, 201);
    }
    if (url.pathname === `/api/bookings/${BOOKING_ID}/tip-payment-intent`) {
      assert.deepEqual(body, { amountCents: 500 });
      return jsonResponse({ payment: {
        paymentIntentId, clientSecret, publishableKey, amountCents: 500, currency: "usd", testMode: true,
        tipId: EVENT_ID,
      } }, 201);
    }
    if (url.pathname === `/api/bookings/${BOOKING_ID}/rating`) {
      assert.deepEqual(body, { stars: 4, comment: "Thanks!" });
      return jsonResponse({ rating: { stars: 4, createdAt: "2026-12-09T18:00:00.000Z" } }, 201);
    }
    if (url.pathname === "/api/driver/route-estimate") {
      assert.deepEqual(body, { bookingId: BOOKING_ID, origin: { latitude: 39.1, longitude: -84.5 } });
      return jsonResponse({
        route: {
          distanceMeters: 4_800, durationSeconds: 421,
          geometry: { type: "LineString", coordinates: [[-84.5, 39.1], [-84.4, 39.2]] },
        },
        offer: {
          currency: "USD", fareCents: 1600, bookingFeeCents: 100, stripeFeeCents: 76, feesCents: 176,
          pickupFeeCents: 75, pickupFeeApproved: false,
          pickup: { distanceMiles: 2.98, durationMinutes: 7, payCents: 75, payPerMileCents: 25, payPerHourCents: 643 },
          trip: { distanceMiles: 10, durationMinutes: 20, payCents: 1424, payPerMileCents: 142, payPerHourCents: 4272 },
          total: { distanceMiles: 12.98, durationMinutes: 27, payCents: 1499, payPerMileCents: 115, payPerHourCents: 3331 },
        },
      });
    }
    if (url.pathname === "/api/driver/feedback") {
      feedbackCalls += 1;
      if (feedbackCalls === 1) {
        assert.equal(url.search, "");
        return jsonResponse({ feedback: [{
          bookingId: BOOKING_ID, stars: 4, comment: "Thanks!", createdAt: feedbackCreatedAt,
        }], nextCursor: { createdAt: feedbackCreatedAt, bookingId: DRIVER_ID } });
      }
      assert.deepEqual([...url.searchParams.entries()], [
        ["cursorCreatedAt", feedbackCreatedAt], ["cursorBookingId", DRIVER_ID],
      ]);
      return jsonResponse({ feedback: [{
        bookingId: EVENT_ID, stars: 5, comment: null, createdAt: feedbackCreatedAt,
      }], nextCursor: null });
    }
    if (url.pathname === "/api/admin/support/conversations") {
      supportListCalls += 1;
      assert.equal(url.searchParams.get("status"), "all");
      if (supportListCalls === 1) {
        assert.deepEqual([...url.searchParams.entries()], [["status", "all"]]);
        return jsonResponse({ conversations: [{
          id: TICKET_ID, status: "open", bookingId: null,
          user: { id: DRIVER_ID, fullName: "Passenger Example", email: "passenger@example.test" },
          createdAt: feedbackCreatedAt, updatedAt: supportUpdatedAt, lastActivityAt: supportUpdatedAt,
        }], nextCursor: { updatedAt: supportUpdatedAt, id: TICKET_ID } });
      }
      assert.deepEqual([...url.searchParams.entries()], [
        ["status", "all"], ["before", supportUpdatedAt], ["beforeId", TICKET_ID],
      ]);
      return jsonResponse({ conversations: [{
        id: BOOKING_ID, status: "escalated", bookingId: null,
        user: { id: DRIVER_ID, fullName: "Passenger Example", email: "passenger@example.test" },
        createdAt: feedbackCreatedAt, updatedAt: supportUpdatedAt, lastActivityAt: supportUpdatedAt,
      }], nextCursor: null });
    }
    if (url.pathname === "/api/support/assistant") {
      assert.equal(body.messageId, EVENT_ID);
      return jsonResponse({
        conversationId: TICKET_ID,
        reply: "I saved this for support review.",
        escalated: true,
        ticketId: TICKET_ID,
        emergency: false,
        alertDeliveryStatus: "accepted",
      }, 201);
    }
    if (url.pathname === `/api/support/conversations/${TICKET_ID}`) {
      return jsonResponse({ conversation: {
        id: TICKET_ID, status: "escalated", bookingId: BOOKING_ID,
        createdAt: "2026-12-09T18:00:00.000Z", updatedAt: "2026-12-09T18:01:00.000Z",
        messages: [{ id: EVENT_ID, sender: "user", message: "Help", createdAt: "2026-12-09T18:00:00.000Z" }],
      } });
    }
    assert.fail(`Unexpected API path: ${url.pathname}`);
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const ridePayment = await api.createBookingPaymentIntent({ bookingId: BOOKING_ID });
  const tipPayment = await api.createTipPaymentIntent({ bookingId: BOOKING_ID, amountCents: 500 });
  const rating = await api.submitRideRating({ bookingId: BOOKING_ID, stars: 4, comment: " Thanks!\r\n " });
  const route = await api.getDriverRouteEstimate({ bookingId: BOOKING_ID, origin: { latitude: 39.1, longitude: -84.5 } });
  const feedback = await api.getDriverFeedback();
  const olderFeedback = await api.getDriverFeedback({ cursor: feedback.nextCursor });
  const supportQueue = await api.listAdminSupportConversations({ status: "all" });
  const olderSupportQueue = await api.listAdminSupportConversations({ status: "all", before: supportQueue.nextCursor });
  const support = await api.askSupportAssistant({ messageId: EVENT_ID, message: "Help" });
  const conversation = await api.getSupportConversation({ conversationId: TICKET_ID });
  assert.equal(ridePayment.payment.testMode, true);
  assert.equal(tipPayment.payment.tipId, EVENT_ID);
  assert.deepEqual(rating, { rating: { stars: 4, createdAt: "2026-12-09T18:00:00.000Z" } });
  assert.deepEqual(route.route.geometry.coordinates, [[-84.5, 39.1], [-84.4, 39.2]]);
  assert.equal(route.offer.total.payPerHourCents, 3331);
  assert.equal(route.offer.trip.payPerMileCents, 142);
  assert.equal(route.offer.pickup.payPerMileCents, 25);
  assert.equal(route.offer.bookingFeeCents, 100);
  assert.equal(route.offer.stripeFeeCents, 76);
  assert.equal(route.offer.feesCents, 176);
  assert.equal(feedback.feedback[0].comment, "Thanks!");
  assert.deepEqual(feedback.nextCursor, { createdAt: feedbackCreatedAt, bookingId: DRIVER_ID });
  assert.equal(olderFeedback.feedback[0].bookingId, EVENT_ID);
  assert.equal(olderFeedback.nextCursor, null);
  assert.deepEqual(supportQueue.nextCursor, { updatedAt: supportUpdatedAt, id: TICKET_ID });
  assert.equal(olderSupportQueue.conversations[0].id, BOOKING_ID);
  assert.equal(olderSupportQueue.nextCursor, null);
  assert.equal(support.escalated, true);
  assert.equal(support.alertDeliveryStatus, "accepted");
  assert.equal(conversation.conversation.status, "escalated");
  assert.deepEqual(calls.map(({ path, method }) => [path, method]), [
    [`/api/bookings/${BOOKING_ID}/payment-intent`, "POST"],
    [`/api/bookings/${BOOKING_ID}/tip-payment-intent`, "POST"],
    [`/api/bookings/${BOOKING_ID}/rating`, "POST"],
    ["/api/driver/route-estimate", "POST"],
    ["/api/driver/feedback", "GET"],
    ["/api/driver/feedback", "GET"],
    ["/api/admin/support/conversations", "GET"],
    ["/api/admin/support/conversations", "GET"],
    ["/api/support/assistant", "POST"],
    [`/api/support/conversations/${TICKET_ID}`, "GET"],
  ]);
});

test("booking API rejects unknown support alert delivery states", async (t) => {
  installBrowserWindow(t);
  installFetchMock(t, async () => jsonResponse({
    conversationId: TICKET_ID,
    reply: "A support response.",
    escalated: true,
    ticketId: TICKET_ID,
    emergency: false,
    alertDeliveryStatus: "sent",
  }, 201));
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(
    () => api.askSupportAssistant({ messageId: EVENT_ID, message: "Help" }),
    /invalid response/,
  );
});

test("booking API rejects partial and malformed tuple cursors before network access", async (t) => {
  installBrowserWindow(t);
  let fetchCalls = 0;
  installFetchMock(t, async () => {
    fetchCalls += 1;
    return jsonResponse({ feedback: [], conversations: [], nextCursor: null });
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(() => api.getDriverFeedback({ cursor: { createdAt: "2026-12-09T18:00:00.000Z" } }), /position is invalid/);
  await assert.rejects(() => api.getDriverFeedback({ cursor: { createdAt: "invalid", bookingId: BOOKING_ID } }), /position is invalid/);
  await assert.rejects(() => api.listAdminSupportConversations({
    before: { updatedAt: "2026-12-09T18:00:00.000Z" },
  }), /valid support queue filter/);
  await assert.rejects(() => api.listAdminSupportConversations({
    before: { updatedAt: "2026-12-09T18:00:00.000Z", id: "not-a-uuid" },
  }), /valid support queue filter/);
  assert.equal(fetchCalls, 0);
});

test("booking API rejects unknown single ride payment methods before network access", async (t) => {
  installBrowserWindow(t);
  let fetchCalls = 0;
  installFetchMock(t, async () => {
    fetchCalls += 1;
    return jsonResponse({ booking: { id: BOOKING_ID, status: "pending" } }, 201);
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(() => api.createBooking({
    quoteId: BOOKING_ID, idempotencyKey: EVENT_ID, paymentMethod: "tap_to_pay", termsAccepted: true, termsVersion: "2026-12-28",
  }), /Choose an available payment method/);
  await assert.rejects(() => api.createBooking({
    quoteId: BOOKING_ID, idempotencyKey: EVENT_ID, paymentMethod: "card",
  }), /Agree to the Service terms/);
  assert.equal(fetchCalls, 0);
});

test("booking API requests a rebook quote for a saved ride and retries once when retryable", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  let calls = 0;
  installFetchMock(t, async (input, init = {}) => {
    calls += 1;
    const url = new URL(input);
    const headers = new Headers(init.headers);
    requests.push({ url, method: init.method || "GET", headers, body: init.body ? JSON.parse(init.body) : null });
    assert.equal(url.origin, ORIGIN);
    assert.equal(url.pathname, `/api/bookings/${BOOKING_ID}/rebook-quote`);
    assert.equal(init.method, "POST");
    assert.equal(headers.get("authorization"), "Bearer android-test-token");
    if (calls === 1) {
      return jsonResponse({ error: { code: "route_retryable", message: "Temporary denial" } }, 502);
    }
    return jsonResponse({ quote: {
      id: "99999999-9999-4999-8999-999999999999",
      expiresAt: "2026-12-07T12:30:00.000Z",
      bookingEligible: true,
      stops: [],
      route: { distanceMiles: 12.4, durationMinutes: 18, geometry: { type: "LineString", coordinates: [[-84.6, 39.0], [-84.5, 39.1]] } },
      fare: {
        total: 25.5, knownSubtotal: 25.5, baseFare: 3, distanceCharge: 10, durationCharge: 6,
        minimumAdjustment: 0, bookingFee: 1.5, stopCharge: 0, stopCount: 0, bookable: true,
      },
    } });
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const input = { extraTimePolicy: "v1", pickupAt: "2026-12-07T11:00:00.000Z", passengerCount: 2 };
  let retried = false;
  const quote = await api.createRebookQuote(BOOKING_ID, input, { onRetry: () => { retried = true; } });
  assert.equal(retried, true);
  assert.equal(calls, 2);
  assert.deepEqual(requests[0].body, input);
  assert.equal(quote.id, "99999999-9999-4999-8999-999999999999");
  assert.equal(quote.fare.total, 25.5);
  await assert.rejects(api.createRebookQuote("", input), /valid ride/);
});

test("booking API looks up a place from coordinates", async (t) => {
  installBrowserWindow(t);
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/api/address/reverse");
    assert.equal(url.searchParams.get("lat"), "39.1099");
    assert.equal(url.searchParams.get("lon"), "-84.5371");
    assert.equal(new Headers(init.headers).get("authorization"), null);
    return jsonResponse({
      place: {
        placeId: "reverse-ohio-001",
        label: "1301 Western Ave, Cincinnati, OH 45203, USA",
        latitude: 39.1099,
        longitude: -84.5371,
      },
    });
  });
  const api = createBookingApi(null);
  const place = await api.lookupCoordinates(39.1099, -84.5371);
  assert.deepEqual(place, {
    placeId: "reverse-ohio-001",
    label: "1301 Western Ave, Cincinnati, OH 45203, USA",
    latitude: 39.1099,
    longitude: -84.5371,
  });
  await assert.rejects(api.lookupCoordinates(Number.NaN, -84.5), /valid location/);
});

test("booking API exposes safety, email receipt, account export, and owner operations methods", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    const headers = new Headers(init.headers);
    requests.push({ url, method, headers, body: init.body });
    assert.equal(url.origin, ORIGIN);
    assert.equal(headers.get("authorization"), "Bearer android-test-token");
    switch (url.pathname) {
      case `/api/bookings/${BOOKING_ID}/safety`:
        return jsonResponse({ safety: {
          boardingCode: "4821",
          shareUrl: `${ORIGIN}/api/trip-share/share.token`,
          shareExpiresAt: "2026-12-27T22:00:00.000Z",
        } });
      case `/api/bookings/${BOOKING_ID}/receipt`:
        assert.equal(method, "POST");
        assert.deepEqual(JSON.parse(init.body), {});
        return jsonResponse({ receipt: { sent: true } });
      case "/api/account/export":
        return jsonResponse({
          exportedAt: "2026-12-27T10:00:00.000Z",
          account: { email: "rider@example.com", profile: { id: DRIVER_ID } },
          bookings: [{ id: BOOKING_ID }],
        });
      case "/api/admin/operations":
        return jsonResponse({ operations: {
          generatedAt: "2026-12-27T10:00:00.000Z",
          counts: { activeRides: 1, pendingRequests: 0, paymentReview: 1, failedExtraTime: 1, tipReconciliations: 1, paymentRiskEvents: 1 },
          activeRides: [{
            id: BOOKING_ID, status: "in_progress", pickupLabel: "Pickup", destinationLabel: "Destination",
            pickupAt: "2026-12-27T11:00:00.000Z", paymentStatus: "authorized", paymentMethod: "card",
          }],
          pendingRequests: [],
          paymentReview: [{
            id: EVENT_ID, bookingId: BOOKING_ID, kind: "capture", label: "Card capture needs review",
            amountCents: 2450, currency: "USD", createdAt: "2026-12-27T09:00:00.000Z",
          }],
          failedExtraTime: [{
            id: TICKET_ID, bookingId: BOOKING_ID, label: "Extra-time charge failed",
            amountCents: 300, currency: "USD", createdAt: "2026-12-27T09:10:00.000Z",
          }],
          tipReconciliations: [{
            id: DRIVER_ID, bookingId: BOOKING_ID, amountCents: 500, currency: "USD",
            status: "reconciliation_required", createdAt: "2026-12-27T09:20:00.000Z",
          }],
          paymentRiskEvents: [{
            id: "dp_steadlane001", kind: "dispute", bookingId: BOOKING_ID, status: "needs_response",
            reason: "fraudulent", amountCents: 2450, currency: "USD",
            evidenceDueBy: "2027-01-03T09:00:00.000Z", updatedAt: "2026-12-27T09:30:00.000Z",
          }],
        } });
      case "/api/admin/operations/retry":
        assert.equal(method, "POST");
        return jsonResponse({ result: { job: JSON.parse(init.body).job, processed: 2 } });
      default:
        assert.fail(`Unexpected request: ${url.pathname}`);
    }
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const safety = await api.getBookingSafety({ bookingId: BOOKING_ID });
  const receipt = await api.emailBookingReceipt({ bookingId: BOOKING_ID });
  const accountExport = await api.getAccountExport();
  const operations = await api.getAdminOperations();
  const retry = await api.retryAdminOperation({ job: "tip_transfers" });

  assert.deepEqual(safety.safety, {
    boardingCode: "4821",
    shareUrl: `${ORIGIN}/api/trip-share/share.token`,
    shareExpiresAt: "2026-12-27T22:00:00.000Z",
  });
  assert.deepEqual(receipt, { receipt: { sent: true } });
  assert.equal(accountExport.account.email, "rider@example.com");
  assert.equal(accountExport.bookings[0].id, BOOKING_ID);
  assert.equal(operations.operations.counts.activeRides, 1);
  assert.equal(operations.operations.activeRides[0].status, "in_progress");
  assert.equal(operations.operations.paymentReview[0].label, "Card capture needs review");
  assert.equal(operations.operations.failedExtraTime[0].amountCents, 300);
  assert.equal(operations.operations.tipReconciliations[0].status, "reconciliation_required");
  assert.equal(operations.operations.counts.paymentRiskEvents, 1);
  assert.equal(operations.operations.paymentRiskEvents[0].id, "dp_steadlane001");
  assert.equal(operations.operations.paymentRiskEvents[0].kind, "dispute");
  assert.equal(operations.operations.paymentRiskEvents[0].status, "needs_response");
  assert.deepEqual(retry, { result: { job: "tip_transfers", processed: 2 } });
  assert.deepEqual(requests.map(({ url, method }) => [url.pathname, method]), [
    [`/api/bookings/${BOOKING_ID}/safety`, "GET"],
    [`/api/bookings/${BOOKING_ID}/receipt`, "POST"],
    ["/api/account/export", "GET"],
    ["/api/admin/operations", "GET"],
    ["/api/admin/operations/retry", "POST"],
  ]);
  assert.deepEqual(JSON.parse(requests[4].body), { job: "tip_transfers" });
  await assert.rejects(api.getBookingSafety({ bookingId: "not-a-uuid" }), /valid ride/);
  await assert.rejects(api.emailBookingReceipt({ bookingId: "not-a-uuid" }), /valid ride/);
  await assert.rejects(api.retryAdminOperation({ job: "unexpected_job" }), /valid operations retry job/);
});

test("booking API keeps server error codes and rejects malformed safety and operations data", async (t) => {
  installBrowserWindow(t);
  installFetchMock(t, async (input) => {
    const url = new URL(input);
    if (url.pathname === `/api/bookings/${BOOKING_ID}/receipt`) {
      return jsonResponse({ error: { code: "email_not_configured", message: "Email receipts are not set up yet." } }, 503);
    }
    if (url.pathname === `/api/bookings/${BOOKING_ID}/safety`) {
      return jsonResponse({ safety: {
        boardingCode: "12",
        shareUrl: "http://example.com/api/trip-share/token",
        shareExpiresAt: "2026-12-27T22:00:00.000Z",
      } });
    }
    if (url.pathname === "/api/admin/operations") {
      return jsonResponse({ operations: {
        generatedAt: "not-a-date",
        counts: { activeRides: -1, pendingRequests: 0, paymentReview: 0, failedExtraTime: 0, tipReconciliations: 0 },
        activeRides: [], pendingRequests: [], paymentReview: [], failedExtraTime: [], tipReconciliations: [],
      } });
    }
    assert.fail(`Unexpected request: ${url.pathname}`);
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(api.emailBookingReceipt({ bookingId: BOOKING_ID }), (error) => {
    assert.equal(error.code, "email_not_configured");
    assert.equal(error.status, 503);
    assert.match(error.message, /not set up/);
    return true;
  });
  await assert.rejects(api.getBookingSafety({ bookingId: BOOKING_ID }), /invalid details/);
  await assert.rejects(api.getAdminOperations(), /invalid data/);
});

test("booking API loads and sends preset quick messages with strict validation", async (t) => {
  installBrowserWindow(t);
  const listingId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const sentId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const clientMessageId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || "GET";
    const headers = new Headers(init.headers);
    requests.push({ url, method, headers, body: init.body });
    assert.equal(url.origin, ORIGIN);
    assert.equal(headers.get("authorization"), "Bearer android-test-token");
    if (url.pathname === `/api/bookings/${BOOKING_ID}/messages` && method === "GET") {
      return jsonResponse({ messages: [
        { id: listingId, templateKey: "on_my_way", senderRole: "driver", createdAt: "2026-12-27T12:00:00.000Z" },
        { id: sentId, templateKey: "at_pickup", senderRole: "passenger", createdAt: "2026-12-27T12:01:00.000Z" },
      ] });
    }
    if (url.pathname === `/api/bookings/${BOOKING_ID}/messages` && method === "POST") {
      assert.deepEqual(JSON.parse(init.body), { templateKey: "at_door", clientMessageId });
      return jsonResponse({ message: {
        id: sentId, templateKey: "at_door", senderRole: "passenger", createdAt: "2026-12-27T12:02:00.000Z",
      } }, 201);
    }
    assert.fail(`Unexpected request: ${url.pathname}`);
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const loaded = await api.getQuickMessages({ bookingId: BOOKING_ID });
  assert.equal(loaded.messages.length, 2);
  assert.deepEqual(loaded.messages[0], {
    id: listingId, templateKey: "on_my_way", senderRole: "driver", createdAt: "2026-12-27T12:00:00.000Z",
  });
  const sent = await api.sendQuickMessage({ bookingId: BOOKING_ID, templateKey: "at_door", clientMessageId });
  assert.deepEqual(sent.message, {
    id: sentId, templateKey: "at_door", senderRole: "passenger", createdAt: "2026-12-27T12:02:00.000Z",
  });
  assert.deepEqual(requests.map(({ url, method }) => [url.pathname, method]), [
    [`/api/bookings/${BOOKING_ID}/messages`, "GET"],
    [`/api/bookings/${BOOKING_ID}/messages`, "POST"],
  ]);
  assert.deepEqual(QUICK_MESSAGE_TEMPLATE_KEYS, [
    "at_pickup", "coming_out", "two_minutes", "on_my_way", "rideshare_zone", "at_door", "running_late", "waiting",
  ]);
  await assert.rejects(api.getQuickMessages({ bookingId: "not-a-uuid" }), /valid ride/);
  await assert.rejects(api.sendQuickMessage({ bookingId: BOOKING_ID, templateKey: "free text", clientMessageId }), /preset quick message/);
  await assert.rejects(api.sendQuickMessage({ bookingId: BOOKING_ID, templateKey: "at_door", clientMessageId: "bad" }), /valid message ID/);
});

test("booking API rejects malformed quick messages and keeps server error codes", async (t) => {
  installBrowserWindow(t);
  let mode = "bad-list";
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    if ((init.method || "GET") === "GET") {
      if (mode === "too-many") {
        return jsonResponse({ messages: Array.from({ length: 51 }, (_, index) => ({
          id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, "0")}`,
          templateKey: "at_pickup", senderRole: "passenger", createdAt: "2026-12-27T12:00:00.000Z",
        })) });
      }
      return jsonResponse({ messages: [{
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", templateKey: "free text", senderRole: "passenger",
        createdAt: "2026-12-27T12:00:00.000Z",
      }] });
    }
    return jsonResponse({ error: { code: "message_rate_limited", message: "Wait a minute before sending another message." } }, 429);
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(api.getQuickMessages({ bookingId: BOOKING_ID }), /invalid messages/);
  mode = "too-many";
  await assert.rejects(api.getQuickMessages({ bookingId: BOOKING_ID }), /invalid messages/);
  await assert.rejects(api.sendQuickMessage({
    bookingId: BOOKING_ID, templateKey: "waiting", clientMessageId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  }), (error) => {
    assert.equal(error.code, "message_rate_limited");
    assert.equal(error.status, 429);
    assert.match(error.message, /Wait a minute/);
    return true;
  });
});

test("booking API lists pending Cash App payments and sends owner approve or reject decisions", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  const ridePayment = {
    kind: "ride", id: EVENT_ID, userId: DRIVER_ID, amountCents: 2000, reference: "CA-REF-1234",
    receiptCode: "SL-ABCDEFGHIJ", bookingId: BOOKING_ID, topupId: null, createdAt: "2026-12-28T12:00:00.000Z",
  };
  const topupPayment = {
    kind: "wallet_topup", id: TICKET_ID, userId: DRIVER_ID, amountCents: 2500, reference: "CA-TOPUP-1",
    receiptCode: "SLW-ABCDEFGHIJ", bookingId: null, topupId: TICKET_ID, createdAt: "2026-12-28T12:05:00.000Z",
  };
  let response = { verifications: [ridePayment, topupPayment] };
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url, method: init.method || "GET", body });
    if (url.pathname === "/api/admin/direct-payments") return jsonResponse(response);
    if (url.pathname === `/api/admin/direct-payments/${EVENT_ID}/verify`) {
      return jsonResponse({ verification: {
        resolved: true, kind: "ride", id: EVENT_ID, approved: false,
        userId: DRIVER_ID, amountCents: 2000, receiptCode: "SL-ABCDEFGHIJ", bookingId: BOOKING_ID,
      } });
    }
    if (url.pathname === `/api/admin/direct-payments/${TICKET_ID}/verify`) {
      return jsonResponse({ verification: {
        resolved: true, kind: "wallet_topup", id: TICKET_ID, approved: true,
        userId: DRIVER_ID, amountCents: 2500, receiptCode: "SLW-ABCDEFGHIJ", balanceCents: 7500,
      } });
    }
    throw new Error(`Unexpected request ${url.pathname}`);
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });

  const listed = await api.getAdminDirectPayments();
  assert.equal(listed.verifications.length, 2);
  assert.equal(listed.verifications[0].reference, "CA-REF-1234");
  assert.equal(listed.verifications[1].kind, "wallet_topup");

  const rejected = await api.verifyAdminDirectPayment({ id: EVENT_ID, kind: "ride", approve: false });
  assert.equal(rejected.verification.approved, false);
  assert.equal(rejected.verification.bookingId, BOOKING_ID);
  const approved = await api.verifyAdminDirectPayment({ id: TICKET_ID, kind: "wallet_topup", approve: true });
  assert.equal(approved.verification.balanceCents, 7500);
  assert.deepEqual(requests.map(({ url, method }) => [url.pathname, method]), [
    ["/api/admin/direct-payments", "GET"],
    [`/api/admin/direct-payments/${EVENT_ID}/verify`, "POST"],
    [`/api/admin/direct-payments/${TICKET_ID}/verify`, "POST"],
  ]);
  assert.deepEqual(requests[1].body, { kind: "ride", approve: false });
  assert.deepEqual(requests[2].body, { kind: "wallet_topup", approve: true });

  response = { verifications: [{ ...ridePayment, receiptCode: "SLW-ABCDEFGHIJ" }] };
  await assert.rejects(() => api.getAdminDirectPayments(), /invalid data/);
  response = { verifications: [{ ...topupPayment, bookingId: BOOKING_ID }] };
  await assert.rejects(() => api.getAdminDirectPayments(), /invalid data/);
  await assert.rejects(() => api.verifyAdminDirectPayment({ id: "bad", kind: "ride", approve: true }), /valid Cash App payment decision/);
});

test("booking API reports localized validation errors in Spanish and stays English by default", async (t) => {
  installBrowserWindow(t);
  const originalWindow = globalThis.window;
  const store = new Map();
  globalThis.window = {
    ...originalWindow,
    localStorage: {
      getItem(key) { return store.has(key) ? store.get(key) : null; },
      setItem(key, value) { store.set(key, String(value)); },
      removeItem(key) { store.delete(key); },
    },
  };
  t.after(() => {
    globalThis.window = originalWindow;
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(
    () => api.sendQuickMessage({ bookingId: BOOKING_ID, templateKey: "not_a_template", clientMessageId: EVENT_ID }),
    /Choose a preset quick message\./,
  );
  store.set("steadlane.locale.v1", "es");
  await assert.rejects(
    () => api.sendQuickMessage({ bookingId: BOOKING_ID, templateKey: "not_a_template", clientMessageId: EVENT_ID }),
    /Elige un mensaje rápido predefinido\./,
  );
  await assert.rejects(
    () => api.getQuickMessages({ bookingId: "not-a-uuid" }),
    /Elige un viaje válido para cargar los mensajes rápidos\./,
  );
  store.delete("steadlane.locale.v1");
  await assert.rejects(
    () => api.sendQuickMessage({ bookingId: BOOKING_ID, templateKey: "not_a_template", clientMessageId: EVENT_ID }),
    /Choose a preset quick message\./,
  );
});

test("saved card authorization validates ownership selection response and Zelle references remain pending", async (t) => {
  installBrowserWindow(t);
  const calls = [];
  const cardId = DRIVER_ID;
  const payment = {
    paymentIntentId: "pi_saved123", clientSecret: "pi_saved123_secret_example",
    publishableKey: "pk_test_abcdefghijklmnopqrstuvwxyz", amountCents: 2000, currency: "usd", testMode: true,
    savedPaymentMethodSelected: true, status: "requires_action",
  };
  installFetchMock(t, async (input, init) => {
    const path = new URL(input).pathname;
    const body = JSON.parse(init.body);
    calls.push({ path, body });
    if (path.endsWith("/payment-intent")) return jsonResponse({ payment });
    const direct = {
      paymentId: EVENT_ID, provider: "zelle", status: path.endsWith("/confirm") ? "pending_verification" : "pending",
      amountCents: 2000, receiptCode: "SL-ABCDEFGHIJ", zelleRecipient: "payments@example.test",
    };
    return jsonResponse({ payment: direct });
  });
  const api = createBookingApi({ getAccessToken: async () => "token" });
  const saved = await api.createBookingPaymentIntent({ bookingId: BOOKING_ID, savedPaymentMethodId: cardId });
  assert.equal(saved.payment.savedPaymentMethodSelected, true);
  assert.equal(saved.payment.status, "requires_action");
  assert.deepEqual(calls[0].body, { savedPaymentMethodId: cardId });
  const started = await api.startDirectPayment({ bookingId: BOOKING_ID, provider: "zelle" });
  assert.equal(started.payment.zelleRecipient, "payments@example.test");
  const confirmed = await api.confirmDirectPayment({ bookingId: BOOKING_ID, reference: "BANK1234" });
  assert.equal(confirmed.payment.status, "pending_verification");
  assert.deepEqual(calls[2].body, { reference: "BANK1234" });
  await assert.rejects(() => api.createBookingPaymentIntent({ bookingId: BOOKING_ID, savedPaymentMethodId: "invalid" }));
  payment.savedPaymentMethodSelected = false;
  await assert.rejects(() => api.createBookingPaymentIntent({ bookingId: BOOKING_ID, savedPaymentMethodId: cardId }));
});

test("driver availability and optional boarding PIN use the confirmed API contract", async (t) => {
  installBrowserWindow(t);
  const calls = [];
  installFetchMock(t, async (input, init = {}) => {
    const path = new URL(input).pathname;
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method || "GET", body });
    if (path === "/api/driver/online") return jsonResponse({ online: body?.online ?? false });
    if (path === "/api/bookings") return jsonResponse({ booking: { id: BOOKING_ID, status: "requested", boarding_pin_required: true } });
    return jsonResponse({ booking: { id: BOOKING_ID, status: "in_progress", boarding_pin_required: true } });
  });
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" }, { origin: ORIGIN });
  assert.deepEqual(await api.getDriverOnline(), { online: false });
  assert.deepEqual(await api.setDriverOnline({ online: true }), { online: true });
  await assert.rejects(api.updateBookingLifecycle({ bookingId: BOOKING_ID, status: "in_progress", pin: "123" }), /six-digit/);
  const started = await api.updateBookingLifecycle({ bookingId: BOOKING_ID, status: "in_progress", pin: "123456" });
  assert.equal(started.booking.boardingPinRequired, true);
  const booking = await api.createBooking({ quoteId: EVENT_ID, idempotencyKey: EVENT_ID, paymentMethod: "card", termsAccepted: true, termsVersion: "2026-12-31", boardingPinRequired: true, boardingPin: "123456" });
  assert.equal(booking.booking.boardingPinRequired, true);
  assert.deepEqual(calls.map(({ path, method }) => [path, method]), [
    ["/api/driver/online", "GET"], ["/api/driver/online", "PUT"],
    [`/api/bookings/${BOOKING_ID}/lifecycle`, "POST"], ["/api/bookings", "POST"],
  ]);
  assert.deepEqual(calls[2].body, { status: "in_progress", pin: "123456" });
  assert.equal(calls[3].body.boardingPinRequired, true);
  assert.equal(calls[3].body.boardingPin, "123456");
  await assert.rejects(api.createBooking({ quoteId: EVENT_ID, idempotencyKey: EVENT_ID, paymentMethod: "card", termsAccepted: true, termsVersion: "2026-12-31", boardingPinRequired: true, boardingPin: "123" }), /six digits/);
});

test("direct Venmo verifies the recipient link and keeps submitted references pending", async (t) => {
  installBrowserWindow(t);
  const calls = [];
  const direct = {
    paymentId: EVENT_ID, provider: "venmo_manual", status: "pending",
    amountCents: 2000, receiptCode: "SL-ABCDEFGHIJ", venmoRecipient: "StevenApplegate",
    paymentLink: "https://venmo.com/u/StevenApplegate",
  };
  installFetchMock(t, async (input, init) => {
    const path = new URL(input).pathname;
    calls.push({ path, body: JSON.parse(init.body) });
    return jsonResponse({ payment: { ...direct, status: path.endsWith("/confirm") ? "pending_verification" : "pending" } });
  });
  const api = createBookingApi({ getAccessToken: async () => "token" });
  const started = await api.startDirectPayment({ bookingId: BOOKING_ID, provider: "venmo_manual" });
  assert.equal(started.payment.venmoRecipient, "StevenApplegate");
  const confirmed = await api.confirmDirectPayment({ bookingId: BOOKING_ID, reference: "VENMO1234" });
  assert.equal(confirmed.payment.status, "pending_verification");
  assert.deepEqual(calls[1].body, { reference: "VENMO1234" });
  direct.paymentLink = "https://venmo.com.evil.example/u/StevenApplegate";
  await assert.rejects(() => api.startDirectPayment({ bookingId: BOOKING_ID, provider: "venmo_manual" }));
  direct.paymentLink = "https://venmo.com/u/AnotherRecipient";
  await assert.rejects(() => api.startDirectPayment({ bookingId: BOOKING_ID, provider: "venmo_manual" }));
});
