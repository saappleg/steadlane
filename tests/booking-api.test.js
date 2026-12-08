import assert from "node:assert/strict";
import test from "node:test";
import { createBookingApi } from "../src/booking-api.js";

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
            provisional: true,
            description: "Gross completed provisional fares; not net earnings or a payout.",
          },
          activity: [{
            bookingId: BOOKING_ID,
            completedAt: "2026-12-07T12:00:00.000Z",
            pickupLabel: "Pickup, Cincinnati",
            destinationLabel: "Destination, Cincinnati",
            grossFareCents: 2_800,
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
  assert.equal(earnings.activity[0].paymentStatus, "received");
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
      }] });
    }
    if (url.pathname === "/api/customer/favorites") {
      if ((init.method || "GET") === "PUT") return jsonResponse({ driverIds: body.driverIds });
      return jsonResponse({ driverIds: [DRIVER_ID] });
    }
    if (url.pathname === "/api/driver/directory-profile") {
      return jsonResponse({ profile: { visible: true, displayName: "Driver Example" } });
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
  const updatedProfile = await api.updateDriverDirectoryProfile({ visible: true, displayName: " Driver Example " });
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
    paymentMethod: "cash",
    requestedDriverId: DRIVER_ID,
  });

  assert.equal(profile.pricingAdmin, true);
  assert.deepEqual(directory.drivers[0], {
    id: DRIVER_ID,
    displayName: "Driver Example",
    available: true,
    isFavorite: true,
    favoritePosition: 1,
  });
  assert.deepEqual(favorites, { driverIds: [DRIVER_ID] });
  assert.deepEqual(savedFavorites, { driverIds: [DRIVER_ID] });
  assert.equal(driverProfile.profile.visible, true);
  assert.deepEqual(updatedProfile.profile, { visible: true, displayName: "Driver Example" });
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
  });
  assert.deepEqual(requests.find(({ path }) => path === "/api/admin/rates").body, { rates });
  assert.deepEqual(requests.find(({ path }) => path === "/api/bookings").body, {
    quoteId: "quote-test",
    idempotencyKey: "idem-test",
    paymentMethod: "cash",
    requestedDriverId: DRIVER_ID,
  });
});

test("booking API validates favorite bounds, directory names, and driver identifiers", async (t) => {
  installBrowserWindow(t);
  installFetchMock(t, async () => jsonResponse({ driverIds: [] }));
  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  await assert.rejects(() => api.updateCustomerFavorites({ driverIds: [DRIVER_ID, DRIVER_ID] }), /unique driver profiles/);
  await assert.rejects(() => api.updateDriverDirectoryProfile({ visible: true, displayName: " " }), /2 and 120 characters/);
  await assert.rejects(() => api.createBooking({ quoteId: "q", idempotencyKey: "i", paymentMethod: "cash", requestedDriverId: "bad" }), /valid preferred driver/);
});

test("booking API forwards selected recurring drivers and omits an empty preference", async (t) => {
  installBrowserWindow(t);
  const requests = [];
  installFetchMock(t, async (input, init = {}) => {
    const url = new URL(input);
    requests.push({ path: url.pathname, body: init.body ? JSON.parse(init.body) : null });
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer android-test-token");
    assert.equal(url.pathname, "/api/recurring-bookings");
    return jsonResponse({
      series: { id: EVENT_ID, status: "active", weekdays: [1, 3] },
      bookings: [{ id: BOOKING_ID, status: "pending" }],
    }, 201);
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
  const requested = await api.createRecurringBooking({ ...input, requestedDriverId: DRIVER_ID });
  const unrestricted = await api.createRecurringBooking(input);
  await assert.rejects(
    () => api.createRecurringBooking({ ...input, requestedDriverId: "not-a-uuid" }),
    /valid preferred driver/,
  );

  assert.equal(requested.bookings[0].id, BOOKING_ID);
  assert.equal(unrestricted.series.id, EVENT_ID);
  assert.deepEqual(requests.map(({ path, body }) => [path, body]), [
    ["/api/recurring-bookings", { ...input, requestedDriverId: DRIVER_ID }],
    ["/api/recurring-bookings", input],
  ]);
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
      assert.deepEqual(body, { role: "driver" });
      return jsonResponse({ account: driverAccount });
    }
    assert.fail("Unexpected request: " + url.pathname);
  });

  const api = createBookingApi({ getAccessToken: async () => "android-test-token" });
  const page = await api.listAdminAccounts({ search: " driver% name ", cursor });
  const updated = await api.updateAdminAccountRole({ accountId: BOOKING_ID, role: "driver" });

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
