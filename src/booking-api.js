const BOOKING_STATUSES = new Set([
  "pending", "assigned", "accepted", "driver_en_route", "arrived", "in_progress", "completed", "cancelled",
]);
const PAYMENT_STATUSES = new Set([
  "method_required", "authorization_pending", "authorized", "capture_pending", "capture_failed",
  "authorization_failed", "authorization_expired", "due_on_arrival", "received", "paid",
  "partially_refunded", "refunded", "reconciliation_required", "cancelled",
]);

function apiError(payload, status) {
  const message = payload?.error?.message || payload?.message || payload?.error;
  if (typeof message === "string" && message.length <= 300) return new Error(message);
  if (status === 401) return new Error("Please sign in again to continue.");
  if (status === 403) return new Error("You do not have permission to do that.");
  return new Error("The request could not be completed. Try again.");
}

async function readResponse(response) {
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("The service returned an unreadable response.");
    }
  }
  if (!response.ok) throw apiError(payload, response.status);
  return payload;
}

function normalizeProfile(profile) {
  if (!profile || typeof profile !== "object") return null;
  return {
    id: profile.id,
    email: profile.email ?? null,
    role: profile.role,
    fullName: profile.full_name ?? profile.fullName ?? null,
    phone: profile.phone ?? null,
    createdAt: profile.created_at ?? profile.createdAt ?? null,
    pricingAdmin: profile.pricingAdmin === true || profile.pricing_admin === true,
  };
}

function normalizeAdminAccount(account) {
  if (
    !account || typeof account !== "object" || Array.isArray(account) ||
    !isUuid(account.id) ||
    !(account.email === null || (
      typeof account.email === "string" &&
      account.email.length > 0 &&
      account.email.length <= 320
    )) ||
    !(account.fullName === null || (
      typeof account.fullName === "string" &&
      account.fullName.length >= 2 &&
      account.fullName.length <= 120
    )) ||
    !["passenger", "driver"].includes(account.role) ||
    !(account.emailConfirmedAt === null || (
      typeof account.emailConfirmedAt === "string" &&
      Number.isFinite(Date.parse(account.emailConfirmedAt))
    )) ||
    typeof account.createdAt !== "string" ||
    !Number.isFinite(Date.parse(account.createdAt))
  ) return null;
  return {
    id: account.id,
    email: account.email,
    fullName: account.fullName,
    role: account.role,
    emailConfirmedAt: account.emailConfirmedAt,
    createdAt: account.createdAt,
  };
}

function normalizeAdminAccountPage(payload) {
  if (
    !payload || typeof payload !== "object" || Array.isArray(payload) ||
    !Array.isArray(payload.accounts) || payload.accounts.length > 25
  ) return null;
  const accounts = payload.accounts.map(normalizeAdminAccount);
  if (
    accounts.some((account) => account === null) ||
    new Set(accounts.map(({ id }) => id)).size !== accounts.length
  ) return null;
  let nextCursor = null;
  if (payload.nextCursor !== null) {
    const cursor = payload.nextCursor;
    if (
      !cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
      typeof cursor.createdAt !== "string" || !Number.isFinite(Date.parse(cursor.createdAt)) ||
      !isUuid(cursor.id)
    ) return null;
    nextCursor = { createdAt: cursor.createdAt, id: cursor.id };
  }
  return { accounts, nextCursor };
}

function normalizeBooking(row) {
  if (!row || typeof row !== "object") return null;
  const fareTotalCents = row.fare_total_cents;
  const fareTotal = row.fareTotal ?? (
    Number.isFinite(Number(fareTotalCents)) ? Number(fareTotalCents) / 100 : null
  );
  const fareStopCents = row.fare_stop_cents ?? row.fareStopCents;
  const databaseStatus = row.status;
  const status = databaseStatus === "assigned" ? "accepted" : databaseStatus;
  const rawPaymentStatus = row.payment_status ?? row.paymentStatus ?? null;
  const normalizedPaymentStatus = String(rawPaymentStatus).toLowerCase();
  const paymentStatus = [
    "method_required",
    "authorization_pending",
    "authorized",
    "capture_pending",
    "capture_failed",
    "authorization_failed",
    "authorization_expired",
    "due_on_arrival",
    "received",
    "paid",
    "partially_refunded",
    "refunded",
    "reconciliation_required",
    "cancelled",
  ].includes(normalizedPaymentStatus) ? normalizedPaymentStatus : null;
  const stops = Array.isArray(row.stops) ? row.stops : [];

  return {
    id: row.id,
    isOwnRequest: row.isOwnRequest === true,
    requestedDriverName: typeof row.requestedDriverName === "string" ? row.requestedDriverName : null,
    driverName: typeof row.driverName === "string" ? row.driverName : null,
    dispatchStatus: ["waiting", "fallback", "cancelled_no_drivers"].includes(row.dispatchStatus)
      ? row.dispatchStatus
      : null,
    dispatchMessage: typeof row.dispatchMessage === "string" && row.dispatchMessage.length <= 300
      ? row.dispatchMessage
      : null,
    cancellationReason: typeof row.cancellationReason === "string" ? row.cancellationReason : null,
    pickupLabel: row.pickup_label ?? row.pickupLabel ?? "",
    destinationLabel: row.destination_label ?? row.destinationLabel ?? "",
    pickupAt: row.pickup_at ?? row.pickupAt ?? null,
    recurringSeriesId: row.recurring_series_id ?? row.recurringSeriesId ?? null,
    stops: stops.map((stop) => ({
      placeId: stop?.place_id ?? stop?.placeId ?? null,
      label: stop?.label ?? "",
      latitude: Number(stop?.latitude ?? stop?.lat),
      longitude: Number(stop?.longitude ?? stop?.lon),
    })),
    passengerCount: Number(row.passenger_count ?? row.passengerCount),
    distanceMiles: Number(row.distance_miles ?? row.distanceMiles),
    durationMinutes: Number(row.duration_minutes ?? row.durationMinutes),
    fareTotal,
    stopCount: Number(row.stop_count ?? row.stopCount ?? row.stops?.length ?? 0),
    stopCharge: fareStopCents === null || fareStopCents === undefined
      ? null
      : Number(fareStopCents) / 100,
    currency: row.currency || "USD",
    status,
    paymentMethod: row.payment_method ?? row.paymentMethod ?? null,
    paymentStatus,
    paymentAuthorizedAt: row.payment_authorized_at ?? row.paymentAuthorizedAt ?? null,
    paymentReceivedAt: row.payment_received_at ?? row.paymentReceivedAt ?? null,
    paymentReceivedBy: row.payment_received_by ?? row.paymentReceivedBy ?? null,
    driverEnRouteAt: row.driver_en_route_at ?? row.driverEnRouteAt ?? null,
    arrivedAt: row.arrived_at ?? row.arrivedAt ?? null,
    inProgressAt: row.in_progress_at ?? row.inProgressAt ?? null,
    completedAt: row.completed_at ?? row.completedAt ?? null,
    driverId: row.assigned_driver_id ?? row.driver_id ?? row.driverId ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null,
    passengerName: row.passenger_name ?? row.passengerName ?? null,
    passengerPhone: row.passenger_phone ?? row.passengerPhone ?? null,
    routeGeometry: row.route_geometry ?? row.routeGeometry ?? null,
  };
}

function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function normalizeCustomerDrivers(payload) {
  const drivers = payload?.drivers;
  if (!Array.isArray(drivers) || drivers.length > 100) return null;
  const normalized = drivers.map((driver) => {
    if (
      !driver || typeof driver !== "object" || Array.isArray(driver) || !isUuid(driver.id) ||
      typeof driver.displayName !== "string" || driver.displayName.length < 2 || driver.displayName.length > 120 ||
      !(driver.available === true || driver.available === false || driver.available === null) ||
      typeof driver.isFavorite !== "boolean" ||
      !(driver.favoritePosition === null || (
        Number.isInteger(driver.favoritePosition) && driver.favoritePosition >= 1 && driver.favoritePosition <= 20
      )) ||
      (driver.isFavorite !== (driver.favoritePosition !== null))
    ) return null;
    return {
      id: driver.id,
      displayName: driver.displayName,
      available: driver.available,
      isFavorite: driver.isFavorite,
      favoritePosition: driver.favoritePosition,
    };
  });
  if (normalized.some((driver) => driver === null)) return null;
  return normalized;
}

function normalizeFavoriteDriverIds(payload) {
  const driverIds = payload?.driverIds;
  if (
    !Array.isArray(driverIds) || driverIds.length > 20 ||
    driverIds.some((id) => !isUuid(id)) || new Set(driverIds).size !== driverIds.length
  ) return null;
  return [...driverIds];
}

function validateFavoriteDriverIds(driverIds) {
  if (
    !Array.isArray(driverIds) || driverIds.length > 20 ||
    driverIds.some((id) => !isUuid(id)) || new Set(driverIds).size !== driverIds.length
  ) throw new TypeError("Choose up to 20 unique driver profiles.");
}

function normalizeDirectoryProfile(payload) {
  const profile = payload?.profile;
  if (
    !profile || typeof profile !== "object" || Array.isArray(profile) ||
    typeof profile.visible !== "boolean" ||
    !(typeof profile.displayName === "string" || (!profile.visible && profile.displayName == null)) ||
    profile.displayName?.length > 120 ||
    (profile.visible && profile.displayName.trim().length < 2)
  ) return null;
  return { visible: profile.visible, displayName: profile.displayName || "" };
}

function normalizeRatesResponse(payload) {
  const rates = payload?.rates;
  if (
    payload?.currency !== "USD" || payload?.provisional !== true ||
    !rates || ![rates.baseFare, rates.perMile, rates.perMinute, rates.minimumFare, rates.bookingFee].every(Number.isFinite) ||
    !(rates.stopFeePerStop === null || Number.isFinite(rates.stopFeePerStop))
  ) return null;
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

function validCoordinate(latitude, longitude) {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function normalizeLiveLocation(location) {
  if (
    !location || typeof location !== "object" || Array.isArray(location) ||
    !validCoordinate(location.latitude, location.longitude) ||
    typeof location.recordedAt !== "string" || !Number.isFinite(Date.parse(location.recordedAt))
  ) return null;
  return {
    latitude: location.latitude,
    longitude: location.longitude,
    recordedAt: location.recordedAt,
  };
}

function normalizeTracking(tracking) {
  if (
    !tracking || typeof tracking !== "object" || Array.isArray(tracking) ||
    !isUuid(tracking.bookingId) || !BOOKING_STATUSES.has(tracking.status) ||
    typeof tracking.pickupAt !== "string" || !Number.isFinite(Date.parse(tracking.pickupAt)) ||
    !(tracking.driverName === null || (typeof tracking.driverName === "string" && tracking.driverName.length <= 120)) ||
    !(tracking.location === null || normalizeLiveLocation(tracking.location)) ||
    !(tracking.distanceMeters === null || (Number.isFinite(tracking.distanceMeters) && tracking.distanceMeters > 0)) ||
    !(tracking.etaSeconds === null || (Number.isInteger(tracking.etaSeconds) && tracking.etaSeconds > 0)) ||
    !(tracking.etaUpdatedAt === null || (typeof tracking.etaUpdatedAt === "string" && Number.isFinite(Date.parse(tracking.etaUpdatedAt)))) ||
    !Array.isArray(tracking.activity) || tracking.activity.length > 50
  ) return null;
  const activity = tracking.activity.map((entry) => {
    const validStatusEvent = entry?.type === "status_changed" && BOOKING_STATUSES.has(entry.status);
    const validDispatchEvent = entry?.type === "dispatch_updated" &&
      typeof entry.message === "string" && entry.message.length > 0 && entry.message.length <= 300;
    if (
      !entry || typeof entry !== "object" || Array.isArray(entry) ||
      !isUuid(entry.id) || (!validStatusEvent && !validDispatchEvent) ||
      typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt))
    ) return null;
    return {
      id: entry.id,
      type: entry.type,
      status: validStatusEvent ? entry.status : null,
      message: validDispatchEvent ? entry.message : null,
      createdAt: entry.createdAt,
    };
  });
  if (activity.some((entry) => entry === null)) return null;
  return {
    bookingId: tracking.bookingId,
    status: tracking.status,
    pickupAt: tracking.pickupAt,
    driverName: tracking.driverName,
    location: tracking.location === null ? null : normalizeLiveLocation(tracking.location),
    distanceMeters: tracking.distanceMeters,
    etaSeconds: tracking.etaSeconds,
    etaUpdatedAt: tracking.etaUpdatedAt,
    activity,
  };
}

function normalizeSupportTicket(ticket) {
  if (
    !ticket || typeof ticket !== "object" || Array.isArray(ticket) ||
    !isUuid(ticket.id) || !(ticket.bookingId === null || isUuid(ticket.bookingId)) ||
    !["safety", "ride", "payment", "account", "other"].includes(ticket.category) ||
    typeof ticket.message !== "string" || ticket.message.length < 1 || ticket.message.length > 2000 ||
    !["new", "in_review", "resolved"].includes(ticket.status) ||
    typeof ticket.createdAt !== "string" || !Number.isFinite(Date.parse(ticket.createdAt))
  ) return null;
  return {
    id: ticket.id,
    bookingId: ticket.bookingId,
    category: ticket.category,
    message: ticket.message,
    status: ticket.status,
    createdAt: ticket.createdAt,
  };
}

function normalizeDriverEarnings(payload) {
  const summary = payload?.summary;
  if (
    !summary || summary.currency !== "USD" ||
    !Number.isSafeInteger(summary.completedRideCount) || summary.completedRideCount < 0 ||
    !Number.isSafeInteger(summary.grossCompletedFareCents) || summary.grossCompletedFareCents < 0 ||
    summary.provisional !== true ||
    summary.description !== "Gross completed provisional fares; not net earnings or a payout." ||
    !Array.isArray(payload.activity) || payload.activity.length > 100
  ) return null;
  const activity = payload.activity.map((entry) => {
    if (
      !entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.bookingId) ||
      typeof entry.completedAt !== "string" || !Number.isFinite(Date.parse(entry.completedAt)) ||
      typeof entry.pickupLabel !== "string" || typeof entry.destinationLabel !== "string" ||
      !Number.isSafeInteger(entry.grossFareCents) || entry.grossFareCents < 0 || entry.currency !== "USD" ||
      !PAYMENT_STATUSES.has(entry.paymentStatus) || entry.provisional !== true
    ) return null;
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
  if (activity.some((entry) => entry === null)) return null;
  return {
    summary: {
      currency: summary.currency,
      completedRideCount: summary.completedRideCount,
      grossCompletedFareCents: summary.grossCompletedFareCents,
      provisional: true,
      description: summary.description,
    },
    activity,
  };
}

function normalizeSeries(series) {
  if (!series || typeof series !== "object") return null;
  return {
    id: series.id,
    status: series.status,
    weekdays: Array.isArray(series.weekdays) ? series.weekdays.map(Number) : [],
    startDate: series.start_date ?? series.startDate ?? null,
    endDate: series.end_date ?? series.endDate ?? null,
    pickupTime: series.pickup_time ?? series.pickupTime ?? null,
    timeZone: series.time_zone ?? series.timeZone ?? "America/New_York",
    createdAt: series.created_at ?? series.createdAt ?? null,
    cancelledAt: series.cancelled_at ?? series.cancelledAt ?? null,
  };
}

function normalizeAvailability(availability) {
  if (!Array.isArray(availability)) return [];
  return availability.map((window) => ({
    dayOfWeek: Number(window.dayOfWeek ?? window.day_of_week),
    startTime: window.startTime ?? window.start_time,
    endTime: window.endTime ?? window.end_time,
  }));
}

/**
 * Create a same-origin client for Steadlane's authenticated Worker API.
 * Auth tokens are fetched just before each call and are never put in URLs.
 */
export function createBookingApi(authClient) {
  if (authClient !== null && authClient !== undefined && typeof authClient.getAccessToken !== "function") {
    throw new TypeError("A Steadlane auth client is required when one is provided.");
  }

  async function request(path, { method = "GET", body, signal, auth = "required" } = {}) {
    if (typeof window === "undefined") throw new Error("The booking API is available in a browser.");
    const target = new URL(path, window.location.origin);
    if (target.origin !== window.location.origin) {
      throw new TypeError("Booking API requests must stay on this site.");
    }

    let token = null;
    if (authClient) {
      try {
        token = await authClient.getAccessToken();
      } catch (error) {
        if (auth !== "optional") throw error;
      }
    }
    if (auth === "required" && !token) throw new Error("Sign in to continue.");

    const headers = new Headers({ accept: "application/json" });
    if (token) headers.set("authorization", `Bearer ${token}`);
    if (body !== undefined) headers.set("content-type", "application/json");
    let response;
    try {
      response = await fetch(target, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new Error("Could not reach Steadlane. Check your connection and try again.");
    }
    return readResponse(response);
  }

  return Object.freeze({
    async getPricing() {
      return request("/api/rates", { auth: "optional" });
    },

    async getProfile() {
      const payload = await request("/api/me");
      return normalizeProfile(payload?.profile);
    },

    async updateProfile({ fullName, phone }) {
      const payload = await request("/api/me", {
        method: "PATCH",
        body: { fullName, phone },
      });
      return normalizeProfile(payload?.profile);
    },

    async searchAddresses(query, { signal, fullAddress = false } = {}) {
      const params = new URLSearchParams({ q: String(query ?? "") });
      if (fullAddress) params.set("mode", "full");
      const payload = await request(`/api/address?${params}`, { signal, auth: "optional" });
      return { suggestions: Array.isArray(payload?.suggestions) ? payload.suggestions : [] };
    },

    async createRouteQuote(input) {
      const payload = await request("/api/route-quote", { method: "POST", body: input, auth: "optional" });
      return payload?.quote ?? null;
    },

    async createBooking({ quoteId, idempotencyKey, paymentMethod, requestedDriverId = null }) {
      if (requestedDriverId !== null && !isUuid(requestedDriverId)) {
        throw new TypeError("Choose a valid preferred driver.");
      }
      const body = { quoteId, idempotencyKey, paymentMethod };
      if (requestedDriverId !== null) body.requestedDriverId = requestedDriverId;
      const payload = await request("/api/bookings", {
        method: "POST",
        body,
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async listCustomerDrivers({ pickupAt, signal } = {}) {
      if (
        typeof pickupAt !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(pickupAt) ||
        !Number.isFinite(Date.parse(pickupAt)) || Date.parse(pickupAt) <= Date.now()
      ) {
        throw new TypeError("Choose a valid pickup time before loading driver preferences.");
      }
      const params = new URLSearchParams({ pickupAt });
      const payload = await request(`/api/customer/drivers?${params}`, { signal });
      const drivers = normalizeCustomerDrivers(payload);
      if (!drivers) throw new Error("The driver directory returned an invalid response.");
      return { drivers };
    },

    async getCustomerFavorites() {
      const payload = await request("/api/customer/favorites");
      const driverIds = normalizeFavoriteDriverIds(payload);
      if (!driverIds) throw new Error("Your favorite drivers could not be read.");
      return { driverIds };
    },

    async updateCustomerFavorites({ driverIds } = {}) {
      validateFavoriteDriverIds(driverIds);
      const payload = await request("/api/customer/favorites", {
        method: "PUT",
        body: { driverIds },
      });
      const savedDriverIds = normalizeFavoriteDriverIds(payload);
      if (!savedDriverIds) throw new Error("Your favorite drivers could not be saved.");
      return { driverIds: savedDriverIds };
    },

    async getDriverDirectoryProfile() {
      const payload = await request("/api/driver/directory-profile");
      const profile = normalizeDirectoryProfile(payload);
      if (!profile) throw new Error("The directory profile returned an invalid response.");
      return { profile };
    },

    async updateDriverDirectoryProfile({ visible, displayName } = {}) {
      if (typeof visible !== "boolean" || typeof displayName !== "string" || displayName.length > 120 || (visible && displayName.trim().length < 2)) {
        throw new TypeError("Enter a display name between 2 and 120 characters to opt in.");
      }
      const payload = await request("/api/driver/directory-profile", {
        method: "PATCH",
        body: { visible, displayName: displayName.trim() },
      });
      const profile = normalizeDirectoryProfile(payload);
      if (!profile) throw new Error("The directory profile returned an invalid response.");
      return { profile };
    },

    async updateAdminRates({ rates } = {}) {
      const required = ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee"];
      if (
        !rates || typeof rates !== "object" ||
        required.some((key) => !Number.isFinite(rates[key])) ||
        !(rates.stopFeePerStop === null || Number.isFinite(rates.stopFeePerStop))
      ) {
        throw new TypeError("Enter a complete provisional USD rate schedule.");
      }
      const payload = await request("/api/admin/rates", { method: "PATCH", body: { rates } });
      const normalized = normalizeRatesResponse(payload);
      if (!normalized) throw new Error("The pricing service returned an invalid rate schedule.");
      return normalized;
    },

    async listAdminAccounts({ search = "", cursor = null, signal } = {}) {
      if (typeof search !== "string") throw new TypeError("Search accounts by name or email.");
      const normalizedSearch = search.trim();
      if (normalizedSearch.length > 120 || /[\u0000-\u001f\u007f]/.test(normalizedSearch)) {
        throw new TypeError("Search with up to 120 letters or numbers.");
      }
      if (cursor !== null && (
        !cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
        typeof cursor.createdAt !== "string" || !Number.isFinite(Date.parse(cursor.createdAt)) ||
        !isUuid(cursor.id)
      )) {
        throw new TypeError("The account list cursor is invalid. Refresh and try again.");
      }
      const params = new URLSearchParams();
      if (normalizedSearch) params.set("search", normalizedSearch);
      if (cursor) {
        params.set("afterCreatedAt", cursor.createdAt);
        params.set("afterId", cursor.id);
      }
      const query = params.toString();
      const suffix = query ? "?" + query : "";
      const payload = await request("/api/admin/accounts" + suffix, { signal });
      const page = normalizeAdminAccountPage(payload);
      if (!page) throw new Error("The account list returned invalid details.");
      return page;
    },

    async updateAdminAccountRole({ accountId, role } = {}) {
      if (!isUuid(accountId)) throw new TypeError("Choose a valid account.");
      if (!["passenger", "driver"].includes(role)) {
        throw new TypeError("Choose passenger-only or driver and passenger access.");
      }
      const payload = await request("/api/admin/accounts/" + encodeURIComponent(accountId) + "/role", {
        method: "PATCH",
        body: { role },
      });
      const account = normalizeAdminAccount(payload?.account);
      if (!account || account.emailConfirmedAt === null || account.role !== role) {
        throw new Error("The account role could not be confirmed.");
      }
      return { account };
    },

    async listBookings() {
      const payload = await request("/api/bookings?limit=50");
      const bookings = Array.isArray(payload?.bookings) ? payload.bookings : [];
      return bookings.map(normalizeBooking).filter(Boolean);
    },

    async createCheckoutSession({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/checkout-session`, {
        method: "POST",
        body: {},
      });
      return {
        url: typeof payload?.url === "string" ? payload.url : null,
        paymentStatus: typeof payload?.paymentStatus === "string" ? payload.paymentStatus : null,
      };
    },

    async cancelBooking({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        method: "POST",
        body: {},
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async respondToBooking({ bookingId, decision }) {
      const payload = await request("/api/driver-response", {
        method: "POST",
        body: { bookingId, decision },
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async updateBookingLifecycle({ bookingId, status }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/lifecycle`, {
        method: "POST",
        body: { status },
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async updateDriverLocation({ bookingId, latitude, longitude, recordedAt }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/location`, {
        method: "PUT",
        body: { latitude, longitude, recordedAt },
      });
      const location = normalizeLiveLocation(payload?.location);
      if (!location) throw new Error("The tracking service returned an invalid location.");
      return { location };
    },

    async clearDriverLocation({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/location`, {
        method: "DELETE",
      });
      if (payload?.location !== null) throw new Error("The tracking service did not confirm location removal.");
      return { location: null };
    },

    async getBookingTracking({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/tracking`);
      const tracking = normalizeTracking(payload?.tracking);
      if (!tracking) throw new Error("The tracking service returned an invalid ride update.");
      return { tracking };
    },

    async getDriverEarnings() {
      const payload = await request("/api/driver/earnings");
      const earnings = normalizeDriverEarnings(payload);
      if (!earnings) throw new Error("The earnings service returned an invalid summary.");
      return earnings;
    },

    async listSupportTickets({ bookingId } = {}) {
      const path = bookingId
        ? `/api/bookings/${encodeURIComponent(bookingId)}/support`
        : "/api/support";
      const payload = await request(path);
      const tickets = Array.isArray(payload?.tickets) && payload.tickets.length <= 50
        ? payload.tickets.map(normalizeSupportTicket)
        : null;
      if (!tickets || tickets.some((ticket) => ticket === null)) {
        throw new Error("The support service returned invalid ticket history.");
      }
      return { tickets };
    },

    async createSupportTicket({ bookingId, category, message }) {
      const path = bookingId
        ? `/api/bookings/${encodeURIComponent(bookingId)}/support`
        : "/api/support";
      const payload = await request(path, {
        method: "POST",
        body: { category, message },
      });
      const ticket = normalizeSupportTicket(payload?.ticket);
      if (!ticket) throw new Error("The support service returned an invalid ticket.");
      return { ticket };
    },

    async markPaymentReceived({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/payment-received`, {
        method: "POST",
        body: {},
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async getDriverAvailability() {
      const payload = await request("/api/driver/availability");
      return normalizeAvailability(payload?.availability);
    },

    async saveDriverAvailability({ availability }) {
      const payload = await request("/api/driver/availability", {
        method: "PUT",
        body: { availability },
      });
      return normalizeAvailability(payload?.availability);
    },

    async createRecurringBooking({ quoteId, idempotencyKey, weekdays, startDate, endDate, pickupTime, paymentMethod, requestedDriverId = null }) {
      if (requestedDriverId !== null && !isUuid(requestedDriverId)) {
        throw new TypeError("Choose a valid preferred driver.");
      }
      const body = { quoteId, idempotencyKey, weekdays, startDate, endDate, pickupTime, paymentMethod };
      if (requestedDriverId !== null) body.requestedDriverId = requestedDriverId;
      const payload = await request("/api/recurring-bookings", {
        method: "POST",
        body,
      });
      const bookings = Array.isArray(payload?.bookings) ? payload.bookings : [];
      return {
        series: normalizeSeries(payload?.series),
        bookings: bookings.map(normalizeBooking).filter(Boolean),
      };
    },

    async cancelRecurringBooking({ seriesId }) {
      const payload = await request(`/api/recurring-bookings/${encodeURIComponent(seriesId)}/cancel`, {
        method: "POST",
        body: {},
      });
      return { series: normalizeSeries(payload?.series) };
    },
  });
}
