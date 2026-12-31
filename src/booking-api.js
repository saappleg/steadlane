import { t } from "./i18n.js";

const BOOKING_STATUSES = new Set([
  "pending", "assigned", "accepted", "driver_en_route", "arrived", "in_progress", "completed", "cancelled",
]);
const PAYMENT_STATUSES = new Set([
  "method_required", "authorization_pending", "authorized", "capture_pending", "capture_failed",
  "authorization_failed", "authorization_expired", "due_on_arrival", "received", "paid",
  "partially_refunded", "refunded", "reconciliation_required", "cancelled",
]);
const DRIVER_ACCESS_APPLICATION_STATUSES = new Set(["pending", "approved", "declined"]);
const DRIVER_ACCESS_APPLICATION_DECISIONS = new Set(["approved", "declined"]);
const TIP_STATUSES = new Set(["pending", "transfer_pending", "transferred", "failed", "refunded", "reconciliation_required"]);
const SUPPORT_CONVERSATION_STATUSES = new Set(["open", "escalated", "resolved"]);
const SUPPORT_ALERT_DELIVERY_STATUSES = new Set([
  "not_required", "accepted", "already_accepted", "pending", "not_configured", "failed", "unknown",
]);
export const QUICK_MESSAGE_TEMPLATE_KEYS = Object.freeze([
  "at_pickup", "coming_out", "two_minutes", "on_my_way", "rideshare_zone", "at_door", "running_late", "waiting",
]);
const QUICK_MESSAGE_TEMPLATE_SET = new Set(QUICK_MESSAGE_TEMPLATE_KEYS);
const QUICK_MESSAGE_SENDER_ROLES = new Set(["passenger", "driver"]);

function apiError(payload, status) {
  const message = payload?.error?.message || payload?.message || payload?.error;
  if (typeof message === "string" && message.length <= 300) return new Error(message);
  if (status === 401) return new Error(t("Please sign in again to continue.", "Inicia sesión de nuevo para continuar."));
  if (status === 403) return new Error(t("You do not have permission to do that.", "No tienes permiso para hacer eso."));
  return new Error(t("The request could not be completed. Try again.", "No se pudo completar la solicitud. Inténtalo de nuevo."));
}

async function readResponse(response) {
  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(t("The service returned an unreadable response.", "El servicio devolvió una respuesta ilegible."));
    }
  }
  if (!response.ok) {
    const error = apiError(payload, response.status);
    error.status = response.status;
    const code = payload?.error?.code;
    if (typeof code === "string" && /^[a-z0-9_]{1,80}$/.test(code)) error.code = code;
    throw error;
  }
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

function normalizeDriverAccessHistoryEvent(event, submissionCount) {
  if (
    !event || typeof event !== "object" || Array.isArray(event) ||
    !["submitted", "approved", "declined"].includes(event.status) ||
    !Number.isInteger(event.submissionNumber) ||
    event.submissionNumber < 1 || event.submissionNumber > submissionCount ||
    typeof event.createdAt !== "string" || !Number.isFinite(Date.parse(event.createdAt)) ||
    typeof event.checksAttested !== "boolean" ||
    !(event.attestedAt === null || (
      typeof event.attestedAt === "string" && Number.isFinite(Date.parse(event.attestedAt))
    )) ||
    event.checksAttested !== (event.status === "approved") ||
    event.checksAttested !== (event.attestedAt !== null)
  ) return null;
  return {
    status: event.status,
    submissionNumber: event.submissionNumber,
    createdAt: event.createdAt,
    checksAttested: event.checksAttested,
    attestedAt: event.attestedAt,
  };
}

function normalizeMyDriverAccessApplication(application) {
  if (application === null) return null;
  if (
    !application || typeof application !== "object" || Array.isArray(application) ||
    !isUuid(application.id) ||
    !DRIVER_ACCESS_APPLICATION_STATUSES.has(application.status) ||
    typeof application.submittedAt !== "string" || !Number.isFinite(Date.parse(application.submittedAt)) ||
    !(application.reviewedAt === null || (
      typeof application.reviewedAt === "string" && Number.isFinite(Date.parse(application.reviewedAt))
    )) ||
    !Number.isInteger(application.submissionCount) || application.submissionCount < 1 ||
    application.submissionCount > 1_000_000 ||
    typeof application.checksAttested !== "boolean" ||
    !(application.attestedAt === null || (
      typeof application.attestedAt === "string" && Number.isFinite(Date.parse(application.attestedAt))
    )) ||
    application.checksAttested !== (application.status === "approved") ||
    application.checksAttested !== (application.attestedAt !== null) ||
    !Array.isArray(application.history) || application.history.length > 40 ||
    typeof application.historyHasMore !== "boolean"
  ) return null;
  const history = application.history.map((event) =>
    normalizeDriverAccessHistoryEvent(event, application.submissionCount));
  if (history.some((event) => event === null)) return null;
  return {
    id: application.id,
    status: application.status,
    submittedAt: application.submittedAt,
    reviewedAt: application.reviewedAt,
    submissionCount: application.submissionCount,
    checksAttested: application.checksAttested,
    attestedAt: application.attestedAt,
    history,
    historyHasMore: application.historyHasMore,
  };
}

function normalizeAdminDriverAccessApplication(application) {
  if (
    !application || typeof application !== "object" || Array.isArray(application) ||
    !isUuid(application.id) || !isUuid(application.accountId) ||
    !(application.email === null || (
      typeof application.email === "string" && application.email.length > 0 && application.email.length <= 320
    )) ||
    !(application.fullName === null || (
      typeof application.fullName === "string" && application.fullName.length >= 2 && application.fullName.length <= 120
    )) ||
    !DRIVER_ACCESS_APPLICATION_STATUSES.has(application.status) ||
    typeof application.submittedAt !== "string" || !Number.isFinite(Date.parse(application.submittedAt)) ||
    !(application.reviewedAt === null || (
      typeof application.reviewedAt === "string" && Number.isFinite(Date.parse(application.reviewedAt))
    )) ||
    !(application.emailConfirmedAt === null || (
      typeof application.emailConfirmedAt === "string" && Number.isFinite(Date.parse(application.emailConfirmedAt))
    )) ||
    typeof application.createdAt !== "string" || !Number.isFinite(Date.parse(application.createdAt)) ||
    typeof application.checksAttested !== "boolean" ||
    !(application.attestedAt === null || (
      typeof application.attestedAt === "string" && Number.isFinite(Date.parse(application.attestedAt))
    )) ||
    !(application.attestedBy === null || isUuid(application.attestedBy)) ||
    application.checksAttested !== (application.status === "approved") ||
    application.checksAttested !== (application.attestedAt !== null) ||
    application.checksAttested !== (application.attestedBy !== null)
  ) return null;
  return {
    id: application.id,
    accountId: application.accountId,
    email: application.email,
    fullName: application.fullName,
    status: application.status,
    submittedAt: application.submittedAt,
    reviewedAt: application.reviewedAt,
    emailConfirmedAt: application.emailConfirmedAt,
    createdAt: application.createdAt,
    checksAttested: application.checksAttested,
    attestedAt: application.attestedAt,
    attestedBy: application.attestedBy,
  };
}

function normalizeAdminDriverAccessApplicationPage(payload) {
  if (
    !payload || typeof payload !== "object" || Array.isArray(payload) ||
    !Array.isArray(payload.applications) || payload.applications.length > 25
  ) return null;
  const applications = payload.applications.map(normalizeAdminDriverAccessApplication);
  if (
    applications.some((application) => application === null) ||
    new Set(applications.map(({ id }) => id)).size !== applications.length
  ) return null;
  let nextCursor = null;
  if (payload.nextCursor !== null) {
    const cursor = payload.nextCursor;
    if (
      !cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
      typeof cursor.submittedAt !== "string" || !Number.isFinite(Date.parse(cursor.submittedAt)) ||
      !isUuid(cursor.id)
    ) return null;
    nextCursor = { submittedAt: cursor.submittedAt, id: cursor.id };
  }
  return { applications, nextCursor };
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
    amountDueCents: Number.isSafeInteger(row.amount_due_cents)
      ? row.amount_due_cents
      : Number.isSafeInteger(row.amountDueCents)
        ? row.amountDueCents
        : Number.isFinite(Number(fareTotalCents)) ? Number(fareTotalCents) : null,
    amountDue: (() => {
      const due = Number.isSafeInteger(row.amount_due_cents)
        ? row.amount_due_cents
        : Number.isSafeInteger(row.amountDueCents) ? row.amountDueCents : null;
      if (due !== null) return due / 100;
      return fareTotal;
    })(),
    loyaltyDiscountCents: Number.isSafeInteger(row.loyalty_discount_cents) ? row.loyalty_discount_cents
      : Number.isSafeInteger(row.loyaltyDiscountCents) ? row.loyaltyDiscountCents : 0,
    loyaltyCouponDiscountCents: Number.isSafeInteger(row.loyalty_coupon_discount_cents) ? row.loyalty_coupon_discount_cents
      : Number.isSafeInteger(row.loyaltyCouponDiscountCents) ? row.loyaltyCouponDiscountCents : 0,
    loyaltyBucksAppliedCents: Number.isSafeInteger(row.loyalty_bucks_applied_cents) ? row.loyalty_bucks_applied_cents
      : Number.isSafeInteger(row.loyaltyBucksAppliedCents) ? row.loyaltyBucksAppliedCents : 0,
    loyaltyCouponPercent: Number.isInteger(row.loyalty_coupon_percent) ? row.loyalty_coupon_percent
      : Number.isInteger(row.loyaltyCouponPercent) ? row.loyaltyCouponPercent : 0,
    offerBase: normalizeDriverOffer(row.offerBase),
    stopCount: Number(row.stop_count ?? row.stopCount ?? row.stops?.length ?? 0),
    stopCharge: fareStopCents === null || fareStopCents === undefined
      ? null
      : Number(fareStopCents) / 100,
    currency: row.currency || "USD",
    status,
    boardingPinRequired: (row.boarding_pin_required ?? row.boardingPinRequired) === true,
    paymentMethod: row.payment_method ?? row.paymentMethod ?? null,
    paymentStatus,
    directPaymentStatus: row.directPaymentStatus === "pending_verification" || row.direct_payment_status === "pending_verification"
      ? "pending_verification"
      : null,
    paymentAuthorizedAt: row.payment_authorized_at ?? row.paymentAuthorizedAt ?? null,
    paymentReceivedAt: row.payment_received_at ?? row.paymentReceivedAt ?? null,
    paymentReceivedBy: row.payment_received_by ?? row.paymentReceivedBy ?? null,
    driverOnOtherRideAt: row.driver_on_other_ride_at ?? row.driverOnOtherRideAt ?? null,
    driverEnRouteAt: row.driver_en_route_at ?? row.driverEnRouteAt ?? null,
    arrivedAt: row.arrived_at ?? row.arrivedAt ?? null,
    extraTime: row.extra_time_v1 === true,
    extraFailed: row.extra_time_failed === true,
    serverOffset: row.serverTimeMs ? row.serverTimeMs - Date.now() : 0,
    waitStartedAt: row.wait_started_at || null,
    pauseSeconds: Number(row.travel_pause_seconds || 0),
    extraSeconds: Number(row.extra_travel_seconds || 0),
    extraCents: Number(row.extra_time_cents || 0),
    extraPaidAt: row.extra_time_paid_at || null,
    extraRefund: Number(row.extra_time_refunded_cents || 0),
    inProgressAt: row.in_progress_at ?? row.inProgressAt ?? null,
    completedAt: row.completed_at ?? row.completedAt ?? null,
    driverId: row.assigned_driver_id ?? row.driver_id ?? row.driverId ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null,
    passengerName: row.passenger_name ?? row.passengerName ?? null,
    passengerPhone: row.passenger_phone ?? row.passengerPhone ?? null,
    pickupDistanceMiles: row.pickup_distance_miles !== undefined && row.pickup_distance_miles !== null
      ? Number(row.pickup_distance_miles)
      : row.pickupDistanceMiles !== undefined && row.pickupDistanceMiles !== null
        ? Number(row.pickupDistanceMiles)
        : null,
    pickupRatePerMile: row.pickup_rate_per_mile !== undefined && row.pickup_rate_per_mile !== null
      ? Number(row.pickup_rate_per_mile)
      : row.pickupRatePerMile !== undefined && row.pickupRatePerMile !== null
        ? Number(row.pickupRatePerMile)
        : 0.25,
    pickupFeeCents: Number.isFinite(Number(row.pickup_fee_cents ?? row.pickupFeeCents))
      ? Number(row.pickup_fee_cents ?? row.pickupFeeCents)
      : 0,
    pickupFeeApprovedAt: row.pickup_fee_approved_at ?? row.pickupFeeApprovedAt ?? null,
    routeGeometry: row.route_geometry ?? row.routeGeometry ?? null,
    hasRated: row.hasRated === true,
    myRatingStars: Number.isInteger(row.myRatingStars) && row.myRatingStars >= 1 && row.myRatingStars <= 5
      ? row.myRatingStars
      : null,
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
      (driver.isFavorite !== (driver.favoritePosition !== null)) ||
      typeof driver.hometown !== "string" || driver.hometown.length > 100 ||
      !Array.isArray(driver.languages) || driver.languages.length < 1 || driver.languages.length > 10 ||
      driver.languages.some((language) => typeof language !== "string" || language.length < 1 || language.length > 40) ||
      !driver.vehicle || typeof driver.vehicle !== "object" || Array.isArray(driver.vehicle) ||
      ["make", "model", "color"].some((key) => typeof driver.vehicle[key] !== "string" || driver.vehicle[key].length < 1 || driver.vehicle[key].length > 80) ||
      typeof driver.drivingStory !== "string" || driver.drivingStory.length > 500 || typeof driver.hasPhoto !== "boolean" ||
      !driver.rating || typeof driver.rating !== "object" || !Number.isFinite(driver.rating.average) ||
      driver.rating.average < 0 || driver.rating.average > 5 || !Number.isSafeInteger(driver.rating.count) || driver.rating.count < 0
    ) return null;
    return {
      id: driver.id,
      displayName: driver.displayName,
      available: driver.available,
      isFavorite: driver.isFavorite,
      favoritePosition: driver.favoritePosition,
      hometown: driver.hometown,
      languages: [...driver.languages],
      vehicle: { make: driver.vehicle.make, model: driver.vehicle.model, color: driver.vehicle.color },
      drivingStory: driver.drivingStory,
      hasPhoto: driver.hasPhoto,
      rating: { average: driver.rating.average, count: driver.rating.count },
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
  ) throw new TypeError(t("Choose up to 20 unique driver profiles.", "Elige hasta 20 perfiles de conductor únicos."));
}

function normalizeDirectoryProfile(payload) {
  const profile = payload?.profile;
  if (
    !profile || typeof profile !== "object" || Array.isArray(profile) ||
    typeof profile.visible !== "boolean" ||
    !(typeof profile.displayName === "string" || (!profile.visible && profile.displayName == null)) ||
    profile.displayName?.length > 120 ||
    (profile.visible && profile.displayName.trim().length < 2) ||
    !(profile.hometown === null || (typeof profile.hometown === "string" && profile.hometown.length <= 100)) ||
    !Array.isArray(profile.languages) || profile.languages.length > 10 ||
    profile.languages.some((language) => typeof language !== "string" || language.length < 1 || language.length > 40) ||
    !profile.vehicle || typeof profile.vehicle !== "object" || Array.isArray(profile.vehicle) ||
    ["make", "model", "color"].some((key) => !(profile.vehicle[key] === null || (typeof profile.vehicle[key] === "string" && profile.vehicle[key].length <= 80))) ||
    !(profile.drivingStory === null || (typeof profile.drivingStory === "string" && profile.drivingStory.length <= 500)) ||
    !(profile.licensePlate === null || (typeof profile.licensePlate === "string" && profile.licensePlate.length <= 20)) ||
    typeof profile.photoAvailable !== "boolean" ||
    !(profile.photoUrl === undefined || profile.photoUrl === null || isSafeDriverPhotoUrl(profile.photoUrl))
  ) return null;
  return {
    visible: profile.visible,
    displayName: profile.displayName || "",
    hometown: profile.hometown || "",
    languages: [...profile.languages],
    vehicle: { make: profile.vehicle.make || "", model: profile.vehicle.model || "", color: profile.vehicle.color || "" },
    drivingStory: profile.drivingStory || "",
    licensePlate: profile.licensePlate || "",
    photoAvailable: profile.photoAvailable,
    photoUrl: profile.photoUrl || null,
  };
}

function isSafeDriverPhotoUrl(value, upload = false) {
  try {
    const url = new URL(value);
    const expectedPath = upload
      ? "/storage/v1/object/upload/sign/driver-profile-private/"
      : "/storage/v1/object/sign/driver-profile-private/";
    return url.protocol === "https:" && url.hostname.endsWith(".supabase.co") &&
      url.pathname.includes(expectedPath) && url.searchParams.has("token") &&
      !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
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
    !Number.isSafeInteger(summary.takeHomePayCents) || summary.takeHomePayCents < 0 ||
    !Number.isSafeInteger(summary.estimatedStripeFeeCount) || summary.estimatedStripeFeeCount < 0 ||
    summary.estimatedStripeFeeCount > summary.completedRideCount ||
    typeof summary.takeHomeDescription !== "string" ||
    summary.takeHomeDescription !== "Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout." ||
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
      !Number.isSafeInteger(entry.bookingFeeCents) || entry.bookingFeeCents < 0 ||
      !Number.isSafeInteger(entry.stripeFeeCents) || entry.stripeFeeCents < 0 ||
      typeof entry.stripeFeeEstimated !== "boolean" ||
      !Number.isSafeInteger(entry.pickupFeeCents) || entry.pickupFeeCents < 0 ||
      !Number.isSafeInteger(entry.takeHomePayCents) || entry.takeHomePayCents < 0 ||
      entry.takeHomePayCents !== Math.max(0, entry.grossFareCents - entry.bookingFeeCents - entry.stripeFeeCents) + entry.pickupFeeCents ||
      !PAYMENT_STATUSES.has(entry.paymentStatus) || entry.provisional !== true
    ) return null;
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
  if (activity.some((entry) => entry === null)) return null;
  let transferredTips = null;
  if (payload.transferredTips !== undefined && payload.transferredTips !== null) {
    const tips = payload.transferredTips;
    if (
      !tips || typeof tips !== "object" || Array.isArray(tips) ||
      !tips.summary || typeof tips.summary !== "object" || Array.isArray(tips.summary) ||
      tips.summary.currency !== "USD" ||
      !Number.isSafeInteger(tips.summary.tipCount) || tips.summary.tipCount < 0 ||
      !Number.isSafeInteger(tips.summary.transferredTipCents) || tips.summary.transferredTipCents < 0 ||
      !Array.isArray(tips.activity) || tips.activity.length > 100
    ) return null;
    const tipActivity = tips.activity.map((entry) => {
      if (
        !entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.bookingId) ||
        !Number.isSafeInteger(entry.amountCents) || entry.amountCents < 50 || entry.amountCents > 10_000 ||
        entry.currency !== "USD" ||
        typeof entry.transferredAt !== "string" || !Number.isFinite(Date.parse(entry.transferredAt))
      ) return null;
      return {
        bookingId: entry.bookingId,
        amountCents: entry.amountCents,
        transferredAt: entry.transferredAt,
        currency: entry.currency,
      };
    });
    if (tipActivity.some((entry) => entry === null)) return null;
    transferredTips = {
      summary: {
        currency: tips.summary.currency,
        tipCount: tips.summary.tipCount,
        transferredTipCents: tips.summary.transferredTipCents,
      },
      activity: tipActivity,
    };
  }
  return {
    summary: {
      currency: summary.currency,
      completedRideCount: summary.completedRideCount,
      grossCompletedFareCents: summary.grossCompletedFareCents,
      takeHomePayCents: summary.takeHomePayCents,
      estimatedStripeFeeCount: summary.estimatedStripeFeeCount,
      provisional: true,
      description: summary.description,
      takeHomeDescription: summary.takeHomeDescription,
    },
    activity,
    transferredTips,
  };
}

function optionalText(value, maxLength = 240) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" || value.length > maxLength) return null;
  return value.trim();
}

function requiredText(value, maxLength = 240) {
  const text = optionalText(value, maxLength);
  return text ? text : null;
}

function normalizeQuickMessage(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  if (Object.keys(entry).some((key) => !["id", "templateKey", "senderRole", "createdAt"].includes(key))) return null;
  if (
    !isUuid(entry.id) || !QUICK_MESSAGE_TEMPLATE_SET.has(entry.templateKey) ||
    !QUICK_MESSAGE_SENDER_ROLES.has(entry.senderRole) ||
    typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt))
  ) return null;
  return {
    id: entry.id,
    templateKey: entry.templateKey,
    senderRole: entry.senderRole,
    createdAt: new Date(entry.createdAt).toISOString(),
  };
}

function normalizeBookingSafety(payload) {
  const safety = payload?.safety;
  if (
    !safety || typeof safety !== "object" || Array.isArray(safety) ||
    (safety.boardingCode !== null && (typeof safety.boardingCode !== "string" || !/^\d{4}(?:\d{2})?$/.test(safety.boardingCode))) ||
    typeof safety.shareUrl !== "string" || safety.shareUrl.length > 2048 ||
    typeof safety.shareExpiresAt !== "string" || !Number.isFinite(Date.parse(safety.shareExpiresAt))
  ) return null;
  let shareUrl;
  try {
    shareUrl = new URL(safety.shareUrl);
  } catch {
    return null;
  }
  const localHttp = shareUrl.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(shareUrl.hostname);
  const host = shareUrl.hostname.toLowerCase();
  const trustedHost = shareUrl.protocol === "https:" &&
    (host === "steadlane.now" || host === "sapplegater.workers.dev" || host.endsWith(".sapplegater.workers.dev"));
  let sameOrigin = false;
  try {
    sameOrigin = typeof window !== "undefined" && window.location?.origin === shareUrl.origin;
  } catch {
    sameOrigin = false;
  }
  if (
    (!trustedHost && !sameOrigin && !localHttp) || shareUrl.username || shareUrl.password || shareUrl.hash ||
    !shareUrl.pathname.startsWith("/api/trip-share/") || shareUrl.pathname.length <= "/api/trip-share/".length
  ) return null;
  return {
    boardingCode: safety.boardingCode,
    shareUrl: safety.shareUrl,
    shareExpiresAt: new Date(safety.shareExpiresAt).toISOString(),
  };
}

function normalizeAccountExport(payload) {
  if (
    !payload || typeof payload !== "object" || Array.isArray(payload) ||
    typeof payload.exportedAt !== "string" || !Number.isFinite(Date.parse(payload.exportedAt)) ||
    !payload.account || typeof payload.account !== "object" || Array.isArray(payload.account) ||
    !Array.isArray(payload.bookings) || payload.bookings.length > 1000
  ) return null;
  return payload;
}

const ADMIN_OPERATIONS_COUNT_KEYS = ["activeRides", "pendingRequests", "paymentReview", "failedExtraTime", "tipReconciliations", "paymentRiskEvents"];

function normalizeOperationRow(row, fields) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const result = {};
  for (const [key, rule] of Object.entries(fields)) {
    const value = row[key];
    if (rule === "id") {
      if (typeof value !== "string" || !isUuid(value)) return null;
      result[key] = value;
    } else if (rule === "text") {
      const text = optionalText(value);
      if (text === null) return null;
      result[key] = text;
    } else if (rule === "requiredText") {
      const text = requiredText(value);
      if (text === null) return null;
      result[key] = text;
    } else if (rule === "date") {
      if (value === null || value === undefined) {
        result[key] = null;
      } else if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
        result[key] = value;
      } else {
        return null;
      }
    } else if (rule === "amount") {
      if (!(value === null || (Number.isSafeInteger(value) && value >= 0))) return null;
      result[key] = value;
    } else if (rule === "currency") {
      if (value === null || value === undefined || value === "") {
        result[key] = "USD";
      } else if (typeof value === "string" && /^[A-Z]{3}$/.test(value)) {
        result[key] = value;
      } else {
        return null;
      }
    }
  }
  return result;
}

function normalizeAdminOperations(payload) {
  const operations = payload?.operations;
  if (!operations || typeof operations !== "object" || Array.isArray(operations)) return null;
  if (typeof operations.generatedAt !== "string" || !Number.isFinite(Date.parse(operations.generatedAt))) return null;
  const counts = operations.counts;
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return null;
  const safeCounts = {};
  for (const key of ADMIN_OPERATIONS_COUNT_KEYS) {
    const value = counts[key];
    // Older Worker builds do not send payment risk counts yet.
    if (key === "paymentRiskEvents" && (value === undefined || value === null)) {
      safeCounts[key] = 0;
      continue;
    }
    if (!Number.isSafeInteger(value) || value < 0) return null;
    safeCounts[key] = value;
  }
  const listRules = {
    activeRides: { id: "id", status: "requiredText", pickupLabel: "text", destinationLabel: "text", pickupAt: "date", paymentStatus: "text", paymentMethod: "text" },
    pendingRequests: { id: "id", pickupLabel: "text", destinationLabel: "text", pickupAt: "date", paymentStatus: "text", dispatchStatus: "text" },
    paymentReview: { id: "id", bookingId: "id", kind: "requiredText", label: "text", amountCents: "amount", currency: "currency", createdAt: "date" },
    failedExtraTime: { id: "id", bookingId: "id", label: "text", amountCents: "amount", currency: "currency", createdAt: "date" },
    tipReconciliations: { id: "id", bookingId: "id", amountCents: "amount", currency: "currency", status: "requiredText", createdAt: "date" },
    paymentRiskEvents: {
      id: "requiredText", kind: "requiredText", bookingId: "id", status: "requiredText",
      reason: "text", amountCents: "amount", currency: "currency", evidenceDueBy: "date", updatedAt: "date",
    },
  };
  const normalized = { generatedAt: operations.generatedAt, counts: safeCounts };
  for (const [listName, rules] of Object.entries(listRules)) {
    const list = operations[listName];
    if (listName === "paymentRiskEvents" && (list === undefined || list === null)) {
      normalized[listName] = [];
      continue;
    }
    if (!Array.isArray(list) || list.length > 100) return null;
    const rows = list.map((row) => normalizeOperationRow(row, rules));
    if (rows.some((row) => row === null)) return null;
    if (listName === "paymentRiskEvents" && rows.some((row) => !["dispute", "early_fraud_warning"].includes(row.kind))) return null;
    normalized[listName] = rows;
  }
  return normalized;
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

function normalizePaymentIntent(payload, { tip = false, live = false } = {}) {
  const payment = payload?.payment;
  if (!payment || typeof payment !== "object" || Array.isArray(payment) ||
    typeof payment.paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(payment.paymentIntentId) ||
    typeof payment.clientSecret !== "string" || !payment.clientSecret.startsWith(`${payment.paymentIntentId}_secret_`) ||
    typeof payment.publishableKey !== "string" || !/^pk_(test|live)_[A-Za-z0-9_]{20,}$/.test(payment.publishableKey) ||
    !payment.publishableKey.startsWith(live ? "pk_live_" : "pk_test_") ||
    !Number.isSafeInteger(payment.amountCents) || payment.amountCents < 1 || payment.amountCents > 500_000 ||
    payment.currency !== "usd" || payment.testMode !== !live ||
    (tip && (!isUuid(payment.tipId) || payment.amountCents < 50 || payment.amountCents > 10_000)) ||
    (!tip && payment.tipId !== undefined)
  ) return null;
  return {
    paymentIntentId: payment.paymentIntentId,
    clientSecret: payment.clientSecret,
    publishableKey: payment.publishableKey,
    amountCents: payment.amountCents,
    currency: "usd",
    testMode: !live,
    ...(tip ? { tipId: payment.tipId } : {}),
  };
}

function normalizeWallet(payload) {
  const wallet = payload?.wallet;
  if (!wallet || typeof wallet !== "object" || Array.isArray(wallet) ||
    !Number.isSafeInteger(wallet.balanceCents) || wallet.balanceCents < 0 ||
    !Number.isSafeInteger(wallet.heldCents) || wallet.heldCents < 0 ||
    !Number.isSafeInteger(wallet.availableCents) || wallet.availableCents < 0 ||
    wallet.availableCents !== wallet.balanceCents - wallet.heldCents || wallet.currency !== "USD" ||
    !Array.isArray(payload.transactions) || payload.transactions.length > 50 ||
    !Array.isArray(payload.topups) || payload.topups.length > 20) return null;
  const transactions = payload.transactions.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.id) ||
      ![ "topup", "ride_charge", "cancellation_fee", "refund", "adjustment" ].includes(entry.kind) ||
      !Number.isSafeInteger(entry.amountCents) || entry.amountCents === 0 ||
      !Number.isSafeInteger(entry.balanceAfterCents) || entry.balanceAfterCents < 0) return null;
    return { id: entry.id, kind: entry.kind, amountCents: entry.amountCents, balanceAfterCents: entry.balanceAfterCents,
      bookingId: isUuid(entry.bookingId) ? entry.bookingId : null,
      note: typeof entry.note === "string" ? entry.note.slice(0, 200) : null,
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : null };
  });
  const topups = payload.topups.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.id) ||
      ![2500, 5000, 10000].includes(entry.amountCents) ||
      ![ "stripe", "paypal", "venmo", "cash_app" ].includes(entry.provider) ||
      ![ "pending", "pending_verification", "paid", "failed", "cancelled" ].includes(entry.status) ||
      typeof entry.receiptCode !== "string" || !/^SLW-[A-Z0-9]{10}$/.test(entry.receiptCode)) return null;
    return { id: entry.id, amountCents: entry.amountCents, provider: entry.provider, status: entry.status,
      receiptCode: entry.receiptCode, createdAt: typeof entry.createdAt === "string" ? entry.createdAt : null };
  });
  if (transactions.some((entry) => !entry) || topups.some((entry) => !entry)) return null;
  return {
    wallet: { balanceCents: wallet.balanceCents, heldCents: wallet.heldCents, availableCents: wallet.availableCents, currency: "USD" },
    transactions, topups,
  };
}

function normalizeTopup(topup) {
  if (!topup || typeof topup !== "object" || Array.isArray(topup) || !isUuid(topup.topupId) ||
    ![2500, 5000, 10000].includes(topup.amountCents) ||
    ![ "stripe", "paypal", "venmo", "cash_app" ].includes(topup.provider) ||
    ![ "pending", "pending_verification", "paid", "failed", "cancelled" ].includes(topup.status) ||
    typeof topup.receiptCode !== "string" || !/^SLW-[A-Z0-9]{10}$/.test(topup.receiptCode)) return null;
  const safeUrl = (value) => typeof value === "string" && /^https:\/\/[^\s]{6,480}$/.test(value) ? value : undefined;
  const result = { topupId: topup.topupId, amountCents: topup.amountCents, provider: topup.provider,
    status: topup.status, receiptCode: topup.receiptCode };
  if (safeUrl(topup.approvalUrl)) result.approvalUrl = topup.approvalUrl;
  if (safeUrl(topup.paymentLink)) result.paymentLink = topup.paymentLink;
  if (typeof topup.cashtag === "string" && /^\$[A-Za-z][A-Za-z0-9_-]{1,20}$/.test(topup.cashtag)) result.cashtag = topup.cashtag;
  if (typeof topup.reference === "string" && /^[A-Za-z0-9._-]{4,80}$/.test(topup.reference)) result.reference = topup.reference;
  return result;
}

function normalizeBackupMethod(method) {
  if (!method || typeof method !== "object" || Array.isArray(method) || !isUuid(method.id) ||
    method.provider !== "stripe" || typeof method.brand !== "string" || !/^[a-z0-9_]{2,32}$/.test(method.brand) ||
    typeof method.last4 !== "string" || !/^[0-9]{4}$/.test(method.last4) ||
    !Number.isInteger(method.expMonth) || method.expMonth < 1 || method.expMonth > 12 ||
    !Number.isInteger(method.expYear) || method.expYear < 2024 || method.expYear > 2100 ||
    ![ "credit", "debit", "prepaid", "unknown" ].includes(method.funding) || typeof method.isDefault !== "boolean") return null;
  return { id: method.id, provider: "stripe", brand: method.brand, last4: method.last4,
    expMonth: method.expMonth, expYear: method.expYear, funding: method.funding, isDefault: method.isDefault };
}

function normalizeDirectPayment(payment) {
  if (!payment || typeof payment !== "object" || Array.isArray(payment) || !isUuid(payment.paymentId) ||
    ![ "paypal", "venmo", "venmo_manual", "cash_app", "zelle" ].includes(payment.provider) ||
    ![ "pending", "pending_verification", "authorized", "captured", "voided", "failed" ].includes(payment.status) ||
    !Number.isSafeInteger(payment.amountCents) || payment.amountCents < 1 || payment.amountCents > 500_000 ||
    typeof payment.receiptCode !== "string" || !/^SL-[A-Z0-9]{10}$/.test(payment.receiptCode)) return null;
  const safeUrl = (value) => typeof value === "string" && /^https:\/\/[^\s]{6,480}$/.test(value) ? value : undefined;
  const result = { paymentId: payment.paymentId, provider: payment.provider, status: payment.status,
    amountCents: payment.amountCents, receiptCode: payment.receiptCode };
  for (const key of ["approvalUrl", "paymentLink"]) {
    if (safeUrl(payment[key])) result[key] = payment[key];
  }
  if (typeof payment.providerReference === "string" && /^[A-Za-z0-9._-]{4,160}$/.test(payment.providerReference)) result.providerReference = payment.providerReference;
  if (typeof payment.providerOrderId === "string" && /^[A-Za-z0-9_-]{4,80}$/.test(payment.providerOrderId)) result.providerOrderId = payment.providerOrderId;
  if (typeof payment.cashtag === "string" && /^\$[A-Za-z][A-Za-z0-9_-]{1,20}$/.test(payment.cashtag)) result.cashtag = payment.cashtag;
  if (typeof payment.venmoRecipient === "string" && /^[A-Za-z0-9_-]{1,30}$/.test(payment.venmoRecipient)) {
    result.venmoRecipient = payment.venmoRecipient;
  }
  if (payment.provider === "venmo_manual" && result.paymentLink) {
    let link;
    try { link = new URL(result.paymentLink); } catch { return null; }
    if (!result.venmoRecipient || link.protocol !== "https:" || link.hostname !== "venmo.com" ||
      link.username || link.password || link.port || link.pathname.toLowerCase() !== `/u/${result.venmoRecipient.toLowerCase()}` ||
      link.search || link.hash) return null;
  }
  if (typeof payment.zelleRecipient === "string" && payment.zelleRecipient.length >= 3 && payment.zelleRecipient.length <= 254) result.zelleRecipient = payment.zelleRecipient;
  return result;
}


const LOYALTY_LEDGER_KIND_SET = new Set(["owner_grant", "owner_adjustment", "ride_reward", "ride_redemption", "redemption_refund"]);
const LOYALTY_COUPON_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{3,23}$/;

function normalizeLoyaltyLedgerEntry(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.id) ||
    !LOYALTY_LEDGER_KIND_SET.has(entry.kind) ||
    !Number.isSafeInteger(entry.amountCents) || entry.amountCents === 0 || Math.abs(entry.amountCents) > 500000 ||
    !Number.isSafeInteger(entry.balanceAfterCents) || entry.balanceAfterCents < 0 ||
    !(entry.bookingId === null || entry.bookingId === undefined || isUuid(entry.bookingId)) ||
    !(entry.note === null || entry.note === undefined || (typeof entry.note === "string" && entry.note.length <= 200)) ||
    typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt))) return null;
  return {
    id: entry.id,
    kind: entry.kind,
    amountCents: entry.amountCents,
    balanceAfterCents: entry.balanceAfterCents,
    note: entry.note ?? null,
    bookingId: entry.bookingId ?? null,
    createdAt: entry.createdAt,
  };
}

function normalizeLoyaltyCoupon(coupon) {
  if (!coupon || typeof coupon !== "object" || Array.isArray(coupon) || !isUuid(coupon.id) ||
    typeof coupon.code !== "string" || !LOYALTY_COUPON_CODE_REGEX.test(coupon.code) ||
    typeof coupon.title !== "string" || coupon.title.length < 2 || coupon.title.length > 80 ||
    !Number.isInteger(coupon.percentOff) || coupon.percentOff < 1 || coupon.percentOff > 100 ||
    !(coupon.maxDiscountCents === null || (Number.isSafeInteger(coupon.maxDiscountCents) && coupon.maxDiscountCents >= 50 && coupon.maxDiscountCents <= 500000)) ||
    !Number.isSafeInteger(coupon.minFareCents) || coupon.minFareCents < 0 || coupon.minFareCents > 500000 ||
    !(coupon.expiresAt === null || (typeof coupon.expiresAt === "string" && Number.isFinite(Date.parse(coupon.expiresAt)))) ||
    !["active", "revoked"].includes(coupon.status)) return null;
  return {
    id: coupon.id,
    code: coupon.code,
    title: coupon.title,
    percentOff: coupon.percentOff,
    maxDiscountCents: coupon.maxDiscountCents,
    minFareCents: coupon.minFareCents,
    expiresAt: coupon.expiresAt,
    status: coupon.status,
  };
}

function normalizeAdminLoyaltyCoupon(coupon) {
  const base = normalizeLoyaltyCoupon(coupon);
  if (!base || !(coupon.riderId === null || isUuid(coupon.riderId)) ||
    !(coupon.riderName === null || (typeof coupon.riderName === "string" && coupon.riderName.length >= 1 && coupon.riderName.length <= 120)) ||
    !Number.isSafeInteger(coupon.redemptionCount) || coupon.redemptionCount < 0 ||
    typeof coupon.createdAt !== "string" || !Number.isFinite(Date.parse(coupon.createdAt))) return null;
  return {
    ...base,
    riderId: coupon.riderId,
    riderName: coupon.riderName,
    redemptionCount: coupon.redemptionCount,
    createdAt: coupon.createdAt,
  };
}

function normalizeLoyalty(payload) {
  const loyalty = payload?.loyalty;
  if (!loyalty || typeof loyalty !== "object" || Array.isArray(loyalty) ||
    !Number.isSafeInteger(loyalty.bucksBalanceCents) || loyalty.bucksBalanceCents < 0 ||
    !Number.isSafeInteger(loyalty.lifetimeEarnedCents) || loyalty.lifetimeEarnedCents < 0 ||
    !Number.isSafeInteger(loyalty.lifetimeRedeemedCents) || loyalty.lifetimeRedeemedCents < 0 ||
    !Number.isInteger(loyalty.earnRateBps) || loyalty.earnRateBps < 0 || loyalty.earnRateBps > 2500 ||
    !Array.isArray(loyalty.ledger) || loyalty.ledger.length > 50 ||
    !Array.isArray(loyalty.coupons) || loyalty.coupons.length > 20) return null;
  const ledger = loyalty.ledger.map(normalizeLoyaltyLedgerEntry);
  const coupons = loyalty.coupons.map(normalizeLoyaltyCoupon);
  if (ledger.some((entry) => !entry) || coupons.some((coupon) => !coupon)) return null;
  return {
    bucksBalanceCents: loyalty.bucksBalanceCents,
    lifetimeEarnedCents: loyalty.lifetimeEarnedCents,
    lifetimeRedeemedCents: loyalty.lifetimeRedeemedCents,
    earnRateBps: loyalty.earnRateBps,
    ledger,
    coupons,
  };
}

function normalizeLoyaltyPreview(payload) {
  const preview = payload?.preview;
  if (!preview || typeof preview !== "object" || Array.isArray(preview) ||
    !Number.isSafeInteger(preview.fareCents) || preview.fareCents < 100 || preview.fareCents > 500000 ||
    !Number.isSafeInteger(preview.couponDiscountCents) || preview.couponDiscountCents < 0 ||
    !Number.isInteger(preview.couponPercent) || preview.couponPercent < 0 || preview.couponPercent > 100 ||
    !Number.isSafeInteger(preview.bucksAppliedCents) || preview.bucksAppliedCents < 0 ||
    !Number.isSafeInteger(preview.discountCents) || preview.discountCents < 0 ||
    !Number.isSafeInteger(preview.amountDueCents) || preview.amountDueCents < 100 || preview.amountDueCents > 500000 ||
    !Number.isSafeInteger(preview.bucksBalanceCents) || preview.bucksBalanceCents < 0 ||
    preview.minimumDueCents !== 100 ||
    preview.discountCents !== preview.couponDiscountCents + preview.bucksAppliedCents ||
    preview.amountDueCents !== preview.fareCents - preview.discountCents) return null;
  let coupon = null;
  if (preview.coupon !== null) {
    if (!preview.coupon || typeof preview.coupon !== "object" || Array.isArray(preview.coupon) ||
      !isUuid(preview.coupon.id) || typeof preview.coupon.code !== "string" || !LOYALTY_COUPON_CODE_REGEX.test(preview.coupon.code) ||
      typeof preview.coupon.title !== "string" || preview.coupon.title.length < 2 || preview.coupon.title.length > 80) return null;
    coupon = { id: preview.coupon.id, code: preview.coupon.code, title: preview.coupon.title };
  }
  return {
    fareCents: preview.fareCents,
    couponDiscountCents: preview.couponDiscountCents,
    couponPercent: preview.couponPercent,
    coupon,
    bucksAppliedCents: preview.bucksAppliedCents,
    discountCents: preview.discountCents,
    amountDueCents: preview.amountDueCents,
    bucksBalanceCents: preview.bucksBalanceCents,
    minimumDueCents: 100,
  };
}

function normalizeAdminLoyaltyAccount(account) {
  if (!account || typeof account !== "object" || Array.isArray(account) || !isUuid(account.userId) ||
    typeof account.displayName !== "string" || account.displayName.length < 1 || account.displayName.length > 120 ||
    !(account.email === null || (typeof account.email === "string" && account.email.length <= 320)) ||
    !Number.isSafeInteger(account.bucksBalanceCents) || account.bucksBalanceCents < 0 ||
    !Number.isSafeInteger(account.lifetimeEarnedCents) || account.lifetimeEarnedCents < 0 ||
    !Number.isSafeInteger(account.lifetimeRedeemedCents) || account.lifetimeRedeemedCents < 0 ||
    typeof account.updatedAt !== "string" || !Number.isFinite(Date.parse(account.updatedAt))) return null;
  return {
    userId: account.userId,
    displayName: account.displayName,
    email: account.email,
    bucksBalanceCents: account.bucksBalanceCents,
    lifetimeEarnedCents: account.lifetimeEarnedCents,
    lifetimeRedeemedCents: account.lifetimeRedeemedCents,
    updatedAt: account.updatedAt,
  };
}

function normalizeAdminLoyaltyRider(rider) {
  const account = normalizeAdminLoyaltyAccount({ ...rider, updatedAt: rider?.updatedAt ?? new Date(0).toISOString() });
  if (!account || !Array.isArray(rider.ledger) || rider.ledger.length > 50) return null;
  const ledger = rider.ledger.map(normalizeLoyaltyLedgerEntry);
  if (ledger.some((entry) => !entry)) return null;
  return {
    userId: rider.userId,
    displayName: rider.displayName,
    email: rider.email,
    bucksBalanceCents: rider.bucksBalanceCents,
    lifetimeEarnedCents: rider.lifetimeEarnedCents,
    lifetimeRedeemedCents: rider.lifetimeRedeemedCents,
    ledger,
  };
}

function normalizeAdminLoyalty(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
    !Number.isInteger(payload.earnRateBps) || payload.earnRateBps < 0 || payload.earnRateBps > 2500 ||
    !Array.isArray(payload.accounts) || payload.accounts.length > 25 ||
    !Array.isArray(payload.coupons) || payload.coupons.length > 50) return null;
  const accounts = payload.accounts.map(normalizeAdminLoyaltyAccount);
  const coupons = payload.coupons.map(normalizeAdminLoyaltyCoupon);
  const rider = payload.rider === null || payload.rider === undefined ? null : normalizeAdminLoyaltyRider(payload.rider);
  if (accounts.some((account) => !account) || coupons.some((coupon) => !coupon) ||
    (payload.rider !== null && payload.rider !== undefined && !rider)) return null;
  return { earnRateBps: payload.earnRateBps, accounts, coupons, rider };
}

function normalizeAdminDirectPayment(row) {
  if (!row || typeof row !== "object" || Array.isArray(row) ||
    !(row.provider === undefined || ["cash_app", "zelle", "venmo_manual"].includes(row.provider)) ||
    !["ride", "wallet_topup"].includes(row.kind) || !isUuid(row.id) || !isUuid(row.userId) ||
    !Number.isSafeInteger(row.amountCents) || row.amountCents < 1 || row.amountCents > 500_000 ||
    typeof row.reference !== "string" || !/^[A-Za-z0-9._-]{4,80}$/.test(row.reference) ||
    typeof row.receiptCode !== "string" ||
    !(row.kind === "ride" ? /^SL-[A-Z0-9]{10}$/ : /^SLW-[A-Z0-9]{10}$/).test(row.receiptCode) ||
    typeof row.createdAt !== "string" || !Number.isFinite(Date.parse(row.createdAt))) return null;
  if (row.kind === "ride") {
    if (!isUuid(row.bookingId) || row.topupId !== null) return null;
  } else if (row.bookingId !== null || !isUuid(row.topupId)) {
    return null;
  }
  return {
    kind: row.kind, id: row.id, userId: row.userId, amountCents: row.amountCents,
    ...(row.provider ? { provider: row.provider } : {}),
    reference: row.reference, receiptCode: row.receiptCode,
    bookingId: row.bookingId, topupId: row.topupId, createdAt: row.createdAt,
  };
}

function normalizeAdminDirectPayments(payload) {
  const list = payload?.verifications;
  if (!Array.isArray(list) || list.length > 100) return null;
  const rows = list.map(normalizeAdminDirectPayment);
  return rows.some((row) => !row) ? null : rows;
}

function normalizeAdminDirectVerification(payload) {
  const raw = payload?.verification;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || raw.resolved !== true ||
    !["ride", "wallet_topup"].includes(raw.kind) || !isUuid(raw.id) || !isUuid(raw.userId) ||
    typeof raw.approved !== "boolean" ||
    !Number.isSafeInteger(raw.amountCents) || raw.amountCents < 1 || raw.amountCents > 500_000 ||
    typeof raw.receiptCode !== "string" ||
    !(raw.kind === "ride" ? /^SL-[A-Z0-9]{10}$/ : /^SLW-[A-Z0-9]{10}$/).test(raw.receiptCode)) return null;
  const result = {
    resolved: true, kind: raw.kind, id: raw.id, approved: raw.approved,
    userId: raw.userId, amountCents: raw.amountCents, receiptCode: raw.receiptCode,
  };
  if (raw.kind === "ride") {
    if (!isUuid(raw.bookingId)) return null;
    result.bookingId = raw.bookingId;
  } else if (raw.balanceCents !== undefined && raw.balanceCents !== null) {
    if (!Number.isSafeInteger(raw.balanceCents) || raw.balanceCents < 0) return null;
    result.balanceCents = raw.balanceCents;
  }
  return result;
}

function normalizeDriverRoute(payload) {
  const route = payload?.route;
  const geometry = route?.geometry;
  if (!route || typeof route !== "object" || !Number.isFinite(route.distanceMeters) || route.distanceMeters < 0 ||
    route.distanceMeters > 4_100_000 || !Number.isInteger(route.durationSeconds) || route.durationSeconds < 0 ||
    route.durationSeconds > 86_400 || geometry?.type !== "LineString" || !Array.isArray(geometry.coordinates) ||
    geometry.coordinates.length < 2 || geometry.coordinates.length > 10_000 ||
    geometry.coordinates.some((point) => !Array.isArray(point) || point.length < 2 ||
      !validCoordinate(Number(point[1]), Number(point[0])))) return null;
  return {
    distanceMeters: route.distanceMeters,
    durationSeconds: route.durationSeconds,
    geometry: { type: "LineString", coordinates: geometry.coordinates.map((point) => [Number(point[0]), Number(point[1])]) },
  };
}

function normalizeDriverOffer(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const currency = typeof payload.currency === "string" && /^[A-Za-z]{3}$/.test(payload.currency)
    ? payload.currency.toUpperCase()
    : null;
  const isCents = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000;
  const isRate = (value) => value === null || isCents(value);
  const normalizeLeg = (leg, maxMiles) => {
    if (!leg || typeof leg !== "object" || Array.isArray(leg)) return null;
    if (
      typeof leg.distanceMiles !== "number" || !Number.isFinite(leg.distanceMiles) || leg.distanceMiles < 0 || leg.distanceMiles > maxMiles ||
      typeof leg.durationMinutes !== "number" || !Number.isFinite(leg.durationMinutes) || leg.durationMinutes < 0 || leg.durationMinutes > 100_000 ||
      !isCents(leg.payCents) || !isRate(leg.payPerMileCents) || !isRate(leg.payPerHourCents)
    ) return null;
    return {
      distanceMiles: leg.distanceMiles,
      durationMinutes: leg.durationMinutes,
      payCents: leg.payCents,
      payPerMileCents: leg.payPerMileCents,
      payPerHourCents: leg.payPerHourCents,
    };
  };
  const pickup = normalizeLeg(payload.pickup, 5_000);
  const trip = normalizeLeg(payload.trip, 5_000);
  const total = normalizeLeg(payload.total, 10_000);
  if (
    !currency || !isCents(payload.fareCents) || !isCents(payload.bookingFeeCents) ||
    !isCents(payload.stripeFeeCents) || !isCents(payload.feesCents) ||
    !isCents(payload.pickupFeeCents) || typeof payload.pickupFeeApproved !== "boolean" ||
    !pickup || !trip || !total
  ) return null;
  return {
    currency,
    fareCents: payload.fareCents,
    bookingFeeCents: payload.bookingFeeCents,
    stripeFeeCents: payload.stripeFeeCents,
    feesCents: payload.feesCents,
    pickupFeeCents: payload.pickupFeeCents,
    pickupFeeApproved: payload.pickupFeeApproved,
    pickup,
    trip,
    total,
  };
}

function normalizeDriverFeedback(payload) {
  if (!Array.isArray(payload?.feedback) || payload.feedback.length > 50) return null;
  let nextCursor = null;
  if (payload.nextCursor !== null) {
    const cursor = payload.nextCursor;
    if (!cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
      typeof cursor.createdAt !== "string" || cursor.createdAt.length > 64 ||
      !Number.isFinite(Date.parse(cursor.createdAt)) || !isUuid(cursor.bookingId)) return null;
    nextCursor = { createdAt: cursor.createdAt, bookingId: cursor.bookingId };
  }
  const feedback = payload.feedback.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.bookingId) ||
      !Number.isInteger(entry.stars) || entry.stars < 1 || entry.stars > 5 ||
      !(entry.comment === null || (typeof entry.comment === "string" && entry.comment.length <= 1000)) ||
      typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt))) return null;
    return { bookingId: entry.bookingId, stars: entry.stars, comment: entry.comment, createdAt: entry.createdAt };
  });
  if (feedback.some((entry) => entry === null)) return null;
  return { feedback, nextCursor };
}

function normalizeSupportConversation(payload, { includeUser = false } = {}) {
  const conversation = payload?.conversation;
  if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) || !isUuid(conversation.id) ||
    !SUPPORT_CONVERSATION_STATUSES.has(conversation.status) ||
    !(conversation.bookingId === null || isUuid(conversation.bookingId)) ||
    typeof conversation.updatedAt !== "string" || !Number.isFinite(Date.parse(conversation.updatedAt)) ||
    !Array.isArray(conversation.messages) || conversation.messages.length > 200) return null;
  const messages = conversation.messages.map((message) => {
    if (!message || typeof message !== "object" || Array.isArray(message) || !isUuid(message.id) ||
      !["user", "assistant", "owner"].includes(message.sender) || typeof message.message !== "string" ||
      message.message.length > 4000 || typeof message.createdAt !== "string" || !Number.isFinite(Date.parse(message.createdAt))) return null;
    return { id: message.id, sender: message.sender, message: message.message, createdAt: message.createdAt };
  });
  if (messages.some((message) => message === null)) return null;
  const value = {
    id: conversation.id,
    status: conversation.status,
    bookingId: conversation.bookingId,
    updatedAt: conversation.updatedAt,
    escalated: conversation.status === "escalated",
    messages,
  };
  if (includeUser) {
    const user = conversation.user;
    if (!user || !isUuid(user.id) || !(user.fullName === null || typeof user.fullName === "string") ||
      !(user.email === null || typeof user.email === "string")) return null;
    value.user = { id: user.id, fullName: user.fullName, email: user.email };
  }
  return value;
}

function normalizeAdminSupportList(payload) {
  if (!Array.isArray(payload?.conversations) || payload.conversations.length > 50) return null;
  let nextCursor = null;
  if (payload.nextCursor !== null) {
    const cursor = payload.nextCursor;
    if (!cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
      typeof cursor.updatedAt !== "string" || cursor.updatedAt.length > 64 ||
      !Number.isFinite(Date.parse(cursor.updatedAt)) || !isUuid(cursor.id)) return null;
    nextCursor = { updatedAt: cursor.updatedAt, id: cursor.id };
  }
  const conversations = payload.conversations.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !isUuid(entry.id) ||
      !SUPPORT_CONVERSATION_STATUSES.has(entry.status) || !(entry.bookingId === null || isUuid(entry.bookingId)) ||
      !entry.user || !isUuid(entry.user.id) || !(entry.user.fullName === null || typeof entry.user.fullName === "string") ||
      !(entry.user.email === null || typeof entry.user.email === "string") ||
      typeof entry.createdAt !== "string" || !Number.isFinite(Date.parse(entry.createdAt)) ||
      typeof entry.updatedAt !== "string" || !Number.isFinite(Date.parse(entry.updatedAt))) return null;
    return { ...entry, user: { ...entry.user } };
  });
  if (conversations.some((entry) => entry === null)) return null;
  return { conversations, nextCursor };
}

/**
 * Create a same-origin client for Steadlane's authenticated Worker API.
 * Auth tokens are fetched just before each call and are never put in URLs.
 */
export function createBookingApi(authClient, { weeklyBookingsEnabled = false, live = false } = {}) {
  if (authClient !== null && authClient !== undefined && typeof authClient.getAccessToken !== "function") {
    throw new TypeError(t("A Steadlane auth client is required when one is provided.", "Se requiere un cliente de autenticación de Steadlane cuando se proporciona uno."));
  }

  async function request(path, { method = "GET", body, signal, auth = "required" } = {}) {
    if (typeof window === "undefined") throw new Error(t("The booking API is available in a browser.", "La API de reservas está disponible en un navegador."));
    const target = new URL(path, window.location.origin);
    if (target.origin !== window.location.origin) {
      throw new TypeError(t("Booking API requests must stay on this site.", "Las solicitudes de la API de reservas deben permanecer en este sitio."));
    }

    let token = null;
    if (authClient) {
      try {
        token = await authClient.getAccessToken();
      } catch (error) {
        if (auth !== "optional") throw error;
      }
    }
    if (auth === "required" && !token) throw new Error(t("Sign in to continue.", "Inicia sesión para continuar."));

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
      throw new Error(t("Could not reach Steadlane. Check your connection and try again.", "No se pudo conectar con Steadlane. Revisa tu conexión e inténtalo de nuevo."));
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

    async getMyDriverAccessApplication() {
      const payload = await request("/api/driver-access-application");
      if (!payload || typeof payload !== "object" || !Object.hasOwn(payload, "application")) {
        throw new Error(t("The driver access request returned invalid details.", "La solicitud de acceso de conductor devolvió datos no válidos."));
      }
      const application = normalizeMyDriverAccessApplication(payload.application);
      if (payload.application !== null && !application) {
        throw new Error(t("The driver access request returned invalid details.", "La solicitud de acceso de conductor devolvió datos no válidos."));
      }
      return { application };
    },

    async submitDriverAccessApplication() {
      const payload = await request("/api/driver-access-application", {
        method: "POST",
        body: {},
      });
      const application = normalizeMyDriverAccessApplication(payload?.application);
      if (!application) throw new Error(t("The driver access request could not be confirmed.", "No se pudo confirmar la solicitud de acceso de conductor."));
      return { application };
    },

    async searchAddresses(query, { signal, fullAddress = false } = {}) {
      const params = new URLSearchParams({ q: String(query ?? "") });
      if (fullAddress) params.set("mode", "full");
      const payload = await request(`/api/address?${params}`, { signal, auth: "optional" });
      return { suggestions: Array.isArray(payload?.suggestions) ? payload.suggestions : [] };
    },

    async lookupCoordinates(latitude, longitude) {
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        throw new TypeError(t("A valid location is required.", "Se requiere una ubicación válida."));
      }
      const params = new URLSearchParams({ lat: String(latitude), lon: String(longitude) });
      const payload = await request(`/api/address/reverse?${params}`, { auth: "optional" });
      const place = payload?.place;
      if (
        !place ||
        typeof place.placeId !== "string" || !place.placeId.trim() ||
        typeof place.label !== "string" || !place.label.trim() ||
        !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude) ||
        Math.abs(place.latitude) > 90 || Math.abs(place.longitude) > 180
      ) {
        throw new Error(t("The location lookup returned an invalid place.", "La búsqueda de ubicación devolvió un lugar no válido."));
      }
      return {
        placeId: place.placeId.trim(),
        label: place.label.trim(),
        latitude: place.latitude,
        longitude: place.longitude,
      };
    },

    async createRouteQuote(input, { isCurrent = () => true, onRetry = () => {} } = {}) {
      const fetchQuote = () => request("/api/route-quote", { method: "POST", body: input, auth: "optional" });
      let payload;
      try {
        payload = await fetchQuote();
      } catch (error) {
        if (error.code !== "route_retryable" || !isCurrent()) throw error;
        onRetry();
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (!isCurrent()) return null;
        payload = await fetchQuote();
      }
      return payload?.quote ?? null;
    },

    async createRebookQuote(bookingId, input, { isCurrent = () => true, onRetry = () => {} } = {}) {
      if (typeof bookingId !== "string" || !bookingId.trim()) {
        throw new TypeError(t("Choose a valid ride to book again.", "Elige un viaje válido para reservar de nuevo."));
      }
      const fetchQuote = () => request(`/api/bookings/${encodeURIComponent(bookingId)}/rebook-quote`, {
        method: "POST",
        body: input,
      });
      let payload;
      try {
        payload = await fetchQuote();
      } catch (error) {
        if (error.code !== "route_retryable" || !isCurrent()) throw error;
        onRetry();
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (!isCurrent()) return null;
        payload = await fetchQuote();
      }
      return payload?.quote ?? null;
    },

    async createBooking({ quoteId, idempotencyKey, paymentMethod, requestedDriverId = null, loyaltyBucksCents = 0, couponCode = null, termsAccepted = false, termsVersion = null, boardingPinRequired = false, boardingPin = null }) {
      if (![ "card", "cash", "wallet", "paypal", "venmo", "venmo_manual", "cash_app", "zelle" ].includes(paymentMethod)) {
        throw new TypeError(t("Choose an available payment method.", "Elige un método de pago disponible."));
      }
      if (termsAccepted !== true || typeof termsVersion !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(termsVersion)) {
        throw new TypeError(t("Agree to the Service terms before requesting this ride.", "Acepta los Términos del servicio antes de solicitar este viaje."));
      }
      if (requestedDriverId !== null && !isUuid(requestedDriverId)) {
        throw new TypeError(t("Choose a valid preferred driver.", "Elige un conductor preferido válido."));
      }
      if (!Number.isSafeInteger(loyaltyBucksCents) || loyaltyBucksCents < 0 || loyaltyBucksCents > 500000) {
        throw new TypeError(t("Choose a valid Steadlane Bucks amount.", "Elige un monto válido de Steadlane Bucks."));
      }
      let normalizedCouponCode = null;
      if (couponCode !== null && couponCode !== undefined && couponCode !== "") {
        if (typeof couponCode !== "string") {
          throw new TypeError(t("Enter a valid coupon code.", "Ingresa un código de cupón válido."));
        }
        normalizedCouponCode = couponCode.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9_-]{3,23}$/.test(normalizedCouponCode)) {
          throw new TypeError(t("Enter a valid coupon code.", "Ingresa un código de cupón válido."));
        }
      }
      if (typeof boardingPinRequired !== "boolean") throw new TypeError("Choose a valid boarding PIN setting.");
      if (boardingPinRequired && (typeof boardingPin !== "string" || !/^\d{6}$/.test(boardingPin))) {
        throw new TypeError(t("Enter exactly six digits for the boarding PIN.", "Ingresa exactamente seis dígitos para el PIN de abordaje."));
      }
      if (!boardingPinRequired && boardingPin !== null) throw new TypeError("A boarding PIN requires opt-in.");
      const body = { quoteId, idempotencyKey, paymentMethod, termsAccepted: true, termsVersion };
      if (boardingPinRequired) {
        body.boardingPinRequired = true;
        body.boardingPin = boardingPin;
      }
      if (requestedDriverId !== null) body.requestedDriverId = requestedDriverId;
      if (loyaltyBucksCents > 0) body.loyaltyBucksCents = loyaltyBucksCents;
      if (normalizedCouponCode !== null) body.couponCode = normalizedCouponCode;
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
        throw new TypeError(t("Choose a valid pickup time before loading driver preferences.", "Elige una hora de recogida válida antes de cargar las preferencias de conductor."));
      }
      const params = new URLSearchParams({ pickupAt });
      const payload = await request(`/api/customer/drivers?${params}`, { signal });
      const drivers = normalizeCustomerDrivers(payload);
      if (!drivers) throw new Error(t("The driver directory returned an invalid response.", "El directorio de conductores devolvió una respuesta no válida."));
      return { drivers };
    },

    async getCustomerFavorites() {
      const payload = await request("/api/customer/favorites");
      const driverIds = normalizeFavoriteDriverIds(payload);
      if (!driverIds) throw new Error(t("Your favorite drivers could not be read.", "No se pudieron leer tus conductores favoritos."));
      return { driverIds };
    },

    async updateCustomerFavorites({ driverIds } = {}) {
      validateFavoriteDriverIds(driverIds);
      const payload = await request("/api/customer/favorites", {
        method: "PUT",
        body: { driverIds },
      });
      const savedDriverIds = normalizeFavoriteDriverIds(payload);
      if (!savedDriverIds) throw new Error(t("Your favorite drivers could not be saved.", "No se pudieron guardar tus conductores favoritos."));
      return { driverIds: savedDriverIds };
    },

    async getDriverDirectoryProfile() {
      const payload = await request("/api/driver/directory-profile");
      const profile = normalizeDirectoryProfile(payload);
      if (!profile) throw new Error(t("The directory profile returned an invalid response.", "El perfil del directorio devolvió una respuesta no válida."));
      return { profile };
    },

    async updateDriverDirectoryProfile({ visible, displayName, hometown = "", languages = [], vehicle = {}, drivingStory = "", licensePlate = "" } = {}) {
      const safeVehicle = {
        make: typeof vehicle.make === "string" ? vehicle.make.trim() : "",
        model: typeof vehicle.model === "string" ? vehicle.model.trim() : "",
        color: typeof vehicle.color === "string" ? vehicle.color.trim() : "",
      };
      const safeLanguages = Array.isArray(languages) ? languages.map((language) => typeof language === "string" ? language.trim() : "") : null;
      if (typeof visible !== "boolean" || typeof displayName !== "string" || displayName.length > 120 ||
        (visible && displayName.trim().length < 2) || typeof hometown !== "string" || hometown.length > 100 ||
        !safeLanguages || safeLanguages.length > 10 || safeLanguages.some((language) => language.length < 1 || language.length > 40) ||
        new Set(safeLanguages.map((language) => language.toLowerCase())).size !== safeLanguages.length ||
        Object.values(safeVehicle).some((part) => part.length > 80) || typeof drivingStory !== "string" || drivingStory.length > 500 ||
        typeof licensePlate !== "string" || licensePlate.length > 20 || (visible &&
          (hometown.trim().length < 2 || safeLanguages.length < 1 || !safeVehicle.make || !safeVehicle.model || !safeVehicle.color || !licensePlate.trim()))) {
        throw new TypeError(t("Check the display name, hometown, languages, vehicle, story, and plate before saving.", "Revisa el nombre visible, la ciudad natal, los idiomas, el vehículo, la historia y la placa antes de guardar."));
      }
      const payload = await request("/api/driver/directory-profile", {
        method: "PATCH",
        body: {
          visible,
          displayName: displayName.trim(),
          hometown: hometown.trim(),
          languages: safeLanguages,
          vehicle: safeVehicle,
          drivingStory: drivingStory.trim(),
          licensePlate: licensePlate.trim().toUpperCase(),
        },
      });
      const profile = normalizeDirectoryProfile(payload);
      if (!profile) throw new Error(t("The directory profile returned an invalid response.", "El perfil del directorio devolvió una respuesta no válida."));
      return { profile };
    },

    async createBookingPaymentIntent({ bookingId, savedPaymentMethodId = null }) {
      if (!isUuid(bookingId)) throw new TypeError(t("The ride request ID is invalid.", "El ID de la solicitud de viaje no es válido."));
      if (savedPaymentMethodId !== null && !isUuid(savedPaymentMethodId)) throw new TypeError("The saved card ID is invalid.");
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/payment-intent`, { method: "POST", body: savedPaymentMethodId ? { savedPaymentMethodId } : {} });
      const payment = normalizePaymentIntent(payload, { live });
      if (!payment) throw new Error(t("The payment service returned an invalid test payment.", "El servicio de pagos devolvió un pago de prueba no válido."));
      if (savedPaymentMethodId) {
        if (payload.payment.savedPaymentMethodSelected !== true || !["requires_action", "requires_capture", "processing"].includes(payload.payment.status)) {
          throw new Error("The saved card authorization was not confirmed. Refresh the ride before retrying.");
        }
        payment.savedPaymentMethodSelected = true;
        payment.status = payload.payment.status;
      }
      return { payment };
    },

    async createTipPaymentIntent({ bookingId, amountCents }) {
      if (!isUuid(bookingId) || !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 10_000) {
        throw new TypeError(t("Choose a valid completed ride and a tip between $0.50 and $100.00.", "Elige un viaje completado válido y una propina de entre $0.50 y $100.00."));
      }
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/tip-payment-intent`, {
        method: "POST", body: { amountCents },
      });
      const payment = normalizePaymentIntent(payload, { tip: true, live });
      if (!payment) throw new Error(live ? "The tip service returned an invalid payment." : "The tip service returned an invalid test payment.");
      return { payment };
    },

    async getBookingTip({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("The ride request ID is invalid.", "El ID de la solicitud de viaje no es válido."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/tip`);
      if (payload?.tip === null) return { tip: null };
      const tip = payload?.tip;
      if (!tip || !TIP_STATUSES.has(tip.status) || !Number.isSafeInteger(tip.amountCents) || tip.amountCents < 50 || tip.amountCents > 10_000 ||
        typeof tip.createdAt !== "string" || !Number.isFinite(Date.parse(tip.createdAt))) throw new Error(t("The tip status is invalid.", "El estado de la propina no es válido."));
      return { tip: { amountCents: tip.amountCents, status: tip.status, createdAt: tip.createdAt, currency: "USD" } };
    },

    async getRiderRating({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError("Invalid booking ID.");
      const result = await request(`/api/bookings/${encodeURIComponent(bookingId)}/rider-rating`);
      if (result?.rating !== null && (!Number.isInteger(result?.rating?.stars) || result.rating.stars < 1 || result.rating.stars > 5)) throw new Error("Invalid rider rating response.");
      return result;
    },

    async submitRiderRating({ bookingId, rating, comment = "" }) {
      if (!isUuid(bookingId) || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
        typeof comment !== "string" || comment.trim().length > 1000) throw new TypeError("Invalid rider rating.");
      const result = await request(`/api/bookings/${encodeURIComponent(bookingId)}/rider-rating`, {
        method: "POST", body: { rating, ...(comment.trim() ? { comment: comment.trim() } : {}) },
      });
      if (result?.rating?.stars !== rating) throw new Error("Rider rating was not confirmed.");
      return result;
    },

    async blockParticipant({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError("Invalid booking ID.");
      const result = await request(`/api/bookings/${encodeURIComponent(bookingId)}/block`, { method: "POST", body: {} });
      if (result?.blocked !== true) throw new Error("Block was not confirmed.");
      return result;
    },

    async submitRideRating({ bookingId, stars, comment = "" }) {
      if (!isUuid(bookingId) || !Number.isInteger(stars) || stars < 1 || stars > 5 || typeof comment !== "string" || comment.trim().length > 1000) {
        throw new TypeError(t("Choose a one-to-five-star rating and an optional comment up to 1,000 characters.", "Elige una calificación de una a cinco estrellas y un comentario opcional de hasta 1,000 caracteres."));
      }
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/rating`, {
        method: "POST", body: { stars, ...(comment.trim() ? { comment: comment.trim() } : {}) },
      });
      const rating = payload?.rating;
      if (!rating || rating.stars !== stars || typeof rating.createdAt !== "string" || !Number.isFinite(Date.parse(rating.createdAt)) || Object.hasOwn(rating, "comment")) {
        throw new Error(t("The service did not confirm the ride rating.", "El servicio no confirmó la calificación del viaje."));
      }
      return { rating: { stars: rating.stars, createdAt: rating.createdAt } };
    },

    async getAssignedDriverProfile({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("The ride request ID is invalid.", "El ID de la solicitud de viaje no es válido."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/driver-profile`);
      const profile = normalizeDirectoryProfile(payload);
      if (!profile || !profile.licensePlate) throw new Error(t("The assigned driver details are unavailable.", "Los datos del conductor asignado no están disponibles."));
      return { profile };
    },

    async getDriverRouteEstimate({ bookingId, origin }) {
      if (!isUuid(bookingId) || !origin || !validCoordinate(origin.latitude, origin.longitude)) {
        throw new TypeError(t("The pickup route request is invalid.", "La solicitud de ruta de recogida no es válida."));
      }
      const payload = await request("/api/driver/route-estimate", {
        method: "POST", body: { bookingId, origin: { latitude: origin.latitude, longitude: origin.longitude } },
      });
      const route = normalizeDriverRoute(payload);
      if (!route) throw new Error(t("The pickup road route could not be loaded.", "No se pudo cargar la ruta por carretera de la recogida."));
      const offer = payload?.offer == null ? null : normalizeDriverOffer(payload.offer);
      if (payload?.offer != null && !offer) {
        throw new Error(t("The offer pay estimate could not be loaded.", "No se pudo cargar el estimado de pago de la oferta."));
      }
      return { route, offer };
    },

    async createDriverPhotoUploadUrl({ contentType, byteLength }) {
      if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(contentType) ||
        !Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > 2_097_152) {
        throw new TypeError(t("Choose a JPEG, PNG, or WebP photo smaller than 2 MiB.", "Elige una foto JPEG, PNG o WebP de menos de 2 MiB."));
      }
      const payload = await request("/api/driver/directory-profile/photo-upload-url", {
        method: "POST", body: { contentType, byteLength },
      });
      const upload = payload?.upload;
      if (!upload || !isUuid(upload.photoId) || !isSafeDriverPhotoUrl(upload.url, true) || upload.method !== "PUT" ||
        upload.contentType !== contentType || upload.headers?.["x-upsert"] !== "true" ||
        typeof upload.expiresAt !== "string" || !Number.isFinite(Date.parse(upload.expiresAt)) || Date.parse(upload.expiresAt) <= Date.now()) {
        throw new Error(t("The photo upload service returned invalid details.", "El servicio de carga de fotos devolvió datos no válidos."));
      }
      return { upload: {
        photoId: upload.photoId,
        url: upload.url,
        method: "PUT",
        contentType,
        headers: { "x-upsert": "true" },
        expiresAt: upload.expiresAt,
      } };
    },

    async uploadDriverProfilePhoto({ url, contentType, headers, bytes }) {
      const isBinary = bytes instanceof Blob || bytes instanceof ArrayBuffer || bytes instanceof Uint8Array;
      const byteLength = bytes instanceof Blob ? bytes.size : bytes instanceof ArrayBuffer ? bytes.byteLength : bytes?.byteLength;
      if (!isSafeDriverPhotoUrl(url, true) || !new Set(["image/jpeg", "image/png", "image/webp"]).has(contentType) ||
        !isBinary || !Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > 2_097_152 ||
        !headers || headers["x-upsert"] !== "true") throw new TypeError(t("The driver photo upload is invalid.", "La carga de la foto del conductor no es válida."));
      let response;
      try {
        response = await fetch(url, {
          method: "PUT",
          headers: { "content-type": contentType, "cache-control": "no-store", "x-upsert": "true" },
          body: bytes,
          credentials: "omit",
          cache: "no-store",
        });
      } catch {
        throw new Error(t("The photo could not be uploaded. Check your connection and try again.", "No se pudo subir la foto. Revisa tu conexión e inténtalo de nuevo."));
      }
      if (!response.ok) throw new Error(t("The photo could not be uploaded. Try again.", "No se pudo subir la foto. Inténtalo de nuevo."));
      return { uploaded: true };
    },

    async finalizeDriverPhotoUpload({ photoId }) {
      if (!isUuid(photoId)) throw new TypeError(t("The photo upload ID is invalid.", "El ID de carga de la foto no es válido."));
      const payload = await request("/api/driver/directory-profile/photo", { method: "POST", body: { photoId } });
      const profile = normalizeDirectoryProfile(payload);
      if (!profile || !profile.photoAvailable) throw new Error(t("The driver photo could not be saved.", "No se pudo guardar la foto del conductor."));
      return { profile };
    },

    async deleteDriverPhoto() {
      const payload = await request("/api/driver/directory-profile/photo", { method: "DELETE" });
      const profile = normalizeDirectoryProfile(payload);
      if (!profile || profile.photoAvailable) throw new Error(t("The driver photo could not be removed.", "No se pudo quitar la foto del conductor."));
      return { profile };
    },

    async getDriverFeedback({ cursor = null } = {}) {
      if (cursor !== null && (!cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
        Object.keys(cursor).some((key) => !["createdAt", "bookingId"].includes(key)) ||
        typeof cursor.createdAt !== "string" || cursor.createdAt.length > 64 ||
        !Number.isFinite(Date.parse(cursor.createdAt)) || !isUuid(cursor.bookingId))) {
        throw new TypeError(t("The driver feedback list position is invalid.", "La posición de la lista de comentarios del conductor no es válida."));
      }
      const params = new URLSearchParams();
      if (cursor !== null) {
        params.set("cursorCreatedAt", cursor.createdAt);
        params.set("cursorBookingId", cursor.bookingId);
      }
      const path = cursor === null ? "/api/driver/feedback" : `/api/driver/feedback?${params}`;
      const payload = await request(path);
      const feedback = normalizeDriverFeedback(payload);
      if (!feedback) throw new Error(t("Driver feedback returned invalid details.", "Los comentarios del conductor devolvieron datos no válidos."));
      return feedback;
    },

    async askSupportAssistant({ conversationId = null, bookingId = null, message, messageId = crypto.randomUUID() } = {}) {
      if ((conversationId !== null && !isUuid(conversationId)) || (bookingId !== null && !isUuid(bookingId)) ||
        !isUuid(messageId) || typeof message !== "string" || message.trim().length < 1 || message.trim().length > 2000) {
        throw new TypeError(t("Write a support message of up to 2,000 characters.", "Escribe un mensaje de soporte de hasta 2,000 caracteres."));
      }
      const payload = await request("/api/support/assistant", {
        method: "POST", body: { conversationId, bookingId, messageId, message: message.trim() },
      });
      if (!isUuid(payload?.conversationId) || typeof payload.reply !== "string" || payload.reply.length > 2000 ||
        typeof payload.escalated !== "boolean" || !(payload.ticketId === null || isUuid(payload.ticketId)) ||
        typeof payload.emergency !== "boolean" || !SUPPORT_ALERT_DELIVERY_STATUSES.has(payload.alertDeliveryStatus)) {
        throw new Error(t("The support service returned an invalid response.", "El servicio de soporte devolvió una respuesta no válida."));
      }
      return {
        conversationId: payload.conversationId,
        reply: payload.reply,
        escalated: payload.escalated,
        ticketId: payload.ticketId,
        emergency: payload.emergency,
        alertDeliveryStatus: payload.alertDeliveryStatus,
      };
    },

    async getSupportConversation({ conversationId }) {
      if (!isUuid(conversationId)) throw new TypeError(t("The support conversation ID is invalid.", "El ID de la conversación de soporte no es válido."));
      const payload = await request(`/api/support/conversations/${encodeURIComponent(conversationId)}`);
      const conversation = normalizeSupportConversation(payload);
      if (!conversation) throw new Error(t("The support conversation returned invalid details.", "La conversación de soporte devolvió datos no válidos."));
      return { conversation };
    },

    async listAdminSupportConversations({ status = "open", before = null } = {}) {
      if (!new Set(["all", "open", "escalated", "resolved"]).has(status) ||
        (before !== null && (!before || typeof before !== "object" || Array.isArray(before) ||
          Object.keys(before).some((key) => !["updatedAt", "id"].includes(key)) ||
          typeof before.updatedAt !== "string" || before.updatedAt.length > 64 ||
          !Number.isFinite(Date.parse(before.updatedAt)) || !isUuid(before.id)))) {
        throw new TypeError(t("Choose a valid support queue filter.", "Elige un filtro de cola de soporte válido."));
      }
      const params = new URLSearchParams({ status });
      if (before) {
        params.set("before", before.updatedAt);
        params.set("beforeId", before.id);
      }
      const payload = await request(`/api/admin/support/conversations?${params}`);
      const page = normalizeAdminSupportList(payload);
      if (!page) throw new Error(t("The support queue returned invalid details.", "La cola de soporte devolvió datos no válidos."));
      return page;
    },

    async getAdminSupportConversation({ conversationId }) {
      if (!isUuid(conversationId)) throw new TypeError(t("The support conversation ID is invalid.", "El ID de la conversación de soporte no es válido."));
      const payload = await request(`/api/admin/support/conversations/${encodeURIComponent(conversationId)}`);
      const conversation = normalizeSupportConversation(payload, { includeUser: true });
      if (!conversation) throw new Error(t("The support conversation returned invalid details.", "La conversación de soporte devolvió datos no válidos."));
      return { conversation };
    },

    async replyAdminSupportConversation({ conversationId, message }) {
      if (!isUuid(conversationId) || typeof message !== "string" || message.trim().length < 1 || message.trim().length > 2000) {
        throw new TypeError(t("Write a support reply of up to 2,000 characters.", "Escribe una respuesta de soporte de hasta 2,000 caracteres."));
      }
      const payload = await request(`/api/admin/support/conversations/${encodeURIComponent(conversationId)}/reply`, {
        method: "POST", body: { message: message.trim() },
      });
      const value = payload?.message;
      if (!value || !isUuid(value.id) || value.sender !== "owner" || value.message !== message.trim() ||
        typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))) throw new Error(t("The support reply could not be confirmed.", "No se pudo confirmar la respuesta de soporte."));
      return { message: value };
    },

    async setAdminSupportConversationStatus({ conversationId, status }) {
      if (!isUuid(conversationId) || !SUPPORT_CONVERSATION_STATUSES.has(status)) throw new TypeError(t("Choose a valid support status.", "Elige un estado de soporte válido."));
      const payload = await request(`/api/admin/support/conversations/${encodeURIComponent(conversationId)}`, {
        method: "PATCH", body: { status },
      });
      if (payload?.conversation?.id !== conversationId || payload.conversation.status !== status ||
        typeof payload.conversation.updatedAt !== "string" || !Number.isFinite(Date.parse(payload.conversation.updatedAt))) {
        throw new Error(t("The support status could not be confirmed.", "No se pudo confirmar el estado de soporte."));
      }
      return { conversation: payload.conversation };
    },

    async updateAdminRates({ rates } = {}) {
      const required = ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee"];
      if (
        !rates || typeof rates !== "object" ||
        required.some((key) => !Number.isFinite(rates[key])) ||
        !(rates.stopFeePerStop === null || Number.isFinite(rates.stopFeePerStop))
      ) {
        throw new TypeError(t("Enter a complete provisional USD rate schedule.", "Escribe un esquema completo de tarifas provisionales en USD."));
      }
      const payload = await request("/api/admin/rates", { method: "PATCH", body: { rates } });
      const normalized = normalizeRatesResponse(payload);
      if (!normalized) throw new Error(t("The pricing service returned an invalid rate schedule.", "El servicio de precios devolvió un esquema de tarifas no válido."));
      return normalized;
    },

    async listAdminAccounts({ search = "", cursor = null, signal } = {}) {
      if (typeof search !== "string") throw new TypeError(t("Search accounts by name or email.", "Busca cuentas por nombre o correo."));
      const normalizedSearch = search.trim();
      if (normalizedSearch.length > 120 || /[\u0000-\u001f\u007f]/.test(normalizedSearch)) {
        throw new TypeError(t("Search with up to 120 letters or numbers.", "Busca con hasta 120 letras o números."));
      }
      if (cursor !== null && (
        !cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
        typeof cursor.createdAt !== "string" || !Number.isFinite(Date.parse(cursor.createdAt)) ||
        !isUuid(cursor.id)
      )) {
        throw new TypeError(t("The account list cursor is invalid. Refresh and try again.", "El cursor de la lista de cuentas no es válido. Actualiza e inténtalo de nuevo."));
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
      if (!page) throw new Error(t("The account list returned invalid details.", "La lista de cuentas devolvió datos no válidos."));
      return page;
    },

    async updateAdminAccountRole({ accountId, role, checksAttested = false } = {}) {
      if (!isUuid(accountId)) throw new TypeError(t("Choose a valid account.", "Elige una cuenta válida."));
      if (!["passenger", "driver"].includes(role)) {
        throw new TypeError(t("Choose passenger-only or driver and passenger access.", "Elige acceso solo de pasajero o acceso de conductor y pasajero."));
      }
      if (typeof checksAttested !== "boolean" || checksAttested !== (role === "driver")) {
        throw new TypeError(
          role === "driver"
            ? "Confirm that the off-app license, insurance, and background checks are complete before granting driver access."
            : "Passenger-only access does not include a driver-check attestation.",
        );
      }
      const body = { role };
      if (role === "driver") body.checksAttested = true;
      const payload = await request("/api/admin/accounts/" + encodeURIComponent(accountId) + "/role", {
        method: "PATCH",
        body,
      });
      const account = normalizeAdminAccount(payload?.account);
      if (!account || account.emailConfirmedAt === null || account.role !== role) {
        throw new Error(t("The account role could not be confirmed.", "No se pudo confirmar el rol de la cuenta."));
      }
      return { account };
    },

    async listAdminDriverAccessApplications({ status = "pending", search = "", cursor = null, signal } = {}) {
      if (!DRIVER_ACCESS_APPLICATION_STATUSES.has(status) && status !== "all") {
        throw new TypeError(t("Choose a valid driver access status.", "Elige un estado de acceso de conductor válido."));
      }
      if (typeof search !== "string") throw new TypeError(t("Search driver access requests by name or email.", "Busca solicitudes de acceso de conductor por nombre o correo."));
      const normalizedSearch = search.trim();
      if (normalizedSearch.length > 120 || /[\u0000-\u001f\u007f]/.test(normalizedSearch)) {
        throw new TypeError(t("Search with up to 120 letters or numbers.", "Busca con hasta 120 letras o números."));
      }
      if (cursor !== null && (
        !cursor || typeof cursor !== "object" || Array.isArray(cursor) ||
        typeof cursor.submittedAt !== "string" || !Number.isFinite(Date.parse(cursor.submittedAt)) ||
        !isUuid(cursor.id)
      )) {
        throw new TypeError(t("The driver access list cursor is invalid. Refresh and try again.", "El cursor de la lista de acceso de conductor no es válido. Actualiza e inténtalo de nuevo."));
      }
      const params = new URLSearchParams({ status });
      if (normalizedSearch) params.set("search", normalizedSearch);
      if (cursor) {
        params.set("afterSubmittedAt", cursor.submittedAt);
        params.set("afterId", cursor.id);
      }
      const payload = await request(`/api/admin/driver-access-applications?${params.toString()}`, { signal });
      const page = normalizeAdminDriverAccessApplicationPage(payload);
      if (!page) throw new Error(t("The driver access list returned invalid details.", "La lista de acceso de conductor devolvió datos no válidos."));
      return page;
    },

    async reviewAdminDriverAccessApplication({ applicationId, decision, checksAttested = false } = {}) {
      if (!isUuid(applicationId)) throw new TypeError(t("Choose a valid driver access request.", "Elige una solicitud de acceso de conductor válida."));
      if (!DRIVER_ACCESS_APPLICATION_DECISIONS.has(decision)) {
        throw new TypeError(t("Choose approve or decline.", "Elige aprobar o rechazar."));
      }
      if (typeof checksAttested !== "boolean" || checksAttested !== (decision === "approved")) {
        throw new TypeError(
          decision === "approved"
            ? "Confirm that the off-app license, insurance, and background checks are complete before approval."
            : "A declined request cannot include an approval attestation.",
        );
      }
      const body = { decision };
      if (decision === "approved") body.checksAttested = true;
      const payload = await request(
        "/api/admin/driver-access-applications/" + encodeURIComponent(applicationId),
        { method: "PATCH", body },
      );
      const application = normalizeAdminDriverAccessApplication(payload?.application);
      if (
        !application || application.status !== decision ||
        application.checksAttested !== (decision === "approved") ||
        (decision === "approved" && application.emailConfirmedAt === null)
      ) {
        throw new Error(t("The driver access decision could not be confirmed.", "No se pudo confirmar la decisión de acceso de conductor."));
      }
      return { application };
    },

    async listBookings() {
      const payload = await request("/api/bookings?limit=50");
      const bookings = Array.isArray(payload?.bookings) ? payload.bookings : [];
      return bookings.map(normalizeBooking).filter(Boolean);
    },

    async extraTimePayment(id) {
      const data = await request(`/api/bookings/${encodeURIComponent(id)}/extra-time-payment`, { method: "POST", body: {} });
      return data.payment;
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

    async cancelBooking({ bookingId, expectedStatus, feeCents }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        method: "POST",
        body: expectedStatus ? { expectedStatus, feeCents } : {},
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

    async updateBookingLifecycle({ bookingId, status, pin = null }) {
      if (pin !== null && (typeof pin !== "string" || !/^\d{6}$/.test(pin))) {
        throw new TypeError("Enter the six-digit boarding PIN from the rider.");
      }
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/lifecycle`, {
        method: "POST",
        body: { status, ...(status === "in_progress" && pin !== null ? { pin } : {}) },
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async getDriverOnline() {
      const payload = await request("/api/driver/online");
      if (typeof payload?.online !== "boolean") throw new Error("The driver availability response is invalid.");
      return { online: payload.online };
    },

    async setDriverOnline({ online }) {
      if (typeof online !== "boolean") throw new TypeError("Choose online or offline.");
      const payload = await request("/api/driver/online", { method: "PUT", body: { online } });
      if (typeof payload?.online !== "boolean" || payload.online !== online) throw new Error("Driver availability was not confirmed.");
      return { online: payload.online };
    },

    async setDriverOnOtherRide({ bookingId, onOtherRide = true }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/driver-busy`, {
        method: "POST",
        body: { onOtherRide },
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async recordPickupDistance({ bookingId, distanceMiles }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/pickup-distance`, {
        method: "POST",
        body: { distanceMiles },
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async approvePickupFee({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/approve-pickup-fee`, {
        method: "POST",
        body: {},
      });
      return { booking: normalizeBooking(payload?.booking) };
    },

    async savePushSubscription({ endpoint, p256dh, auth, platform = "web_push" }) {
      return request("/api/push/subscribe", {
        method: "POST",
        body: { endpoint, p256dh, auth, platform },
      });
    },

    async removePushSubscription({ endpoint }) {
      return request("/api/push/subscribe", {
        method: "DELETE",
        body: { endpoint },
      });
    },

    async updateDriverLocation({ bookingId, latitude, longitude, recordedAt }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/location`, {
        method: "PUT",
        body: { latitude, longitude, recordedAt },
      });
      const location = normalizeLiveLocation(payload?.location);
      if (!location) throw new Error(t("The tracking service returned an invalid location.", "El servicio de seguimiento devolvió una ubicación no válida."));
      return { location };
    },

    async clearDriverLocation({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/location`, {
        method: "DELETE",
      });
      if (payload?.location !== null) throw new Error(t("The tracking service did not confirm location removal.", "El servicio de seguimiento no confirmó la eliminación de la ubicación."));
      return { location: null };
    },

    async getBookingTracking({ bookingId }) {
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/tracking`);
      const tracking = normalizeTracking(payload?.tracking);
      if (!tracking) throw new Error(t("The tracking service returned an invalid ride update.", "El servicio de seguimiento devolvió una actualización de viaje no válida."));
      return { tracking };
    },

    async getQuickMessages({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("Choose a valid ride to load quick messages.", "Elige un viaje válido para cargar los mensajes rápidos."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/messages`);
      if (!Array.isArray(payload?.messages) || payload.messages.length > 50) {
        throw new Error(t("The ride message service returned invalid messages.", "El servicio de mensajes del viaje devolvió mensajes no válidos."));
      }
      const messages = payload.messages.map(normalizeQuickMessage);
      if (messages.some((message) => message === null)) {
        throw new Error(t("The ride message service returned invalid messages.", "El servicio de mensajes del viaje devolvió mensajes no válidos."));
      }
      return { messages };
    },

    async sendQuickMessage({ bookingId, templateKey, clientMessageId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("Choose a valid ride to send a quick message.", "Elige un viaje válido para enviar un mensaje rápido."));
      if (!QUICK_MESSAGE_TEMPLATE_SET.has(templateKey)) throw new TypeError(t("Choose a preset quick message.", "Elige un mensaje rápido predefinido."));
      if (!isUuid(clientMessageId)) throw new TypeError(t("Choose a valid message ID.", "Elige un ID de mensaje válido."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/messages`, {
        method: "POST",
        body: { templateKey, clientMessageId },
      });
      const message = normalizeQuickMessage(payload?.message);
      if (!message) throw new Error(t("The ride message service did not confirm the message.", "El servicio de mensajes del viaje no confirmó el mensaje."));
      return { message };
    },

    async getDriverEarnings() {
      const payload = await request("/api/driver/earnings");
      const earnings = normalizeDriverEarnings(payload);
      if (!earnings) throw new Error(t("The earnings service returned an invalid summary.", "El servicio de ganancias devolvió un resumen no válido."));
      return earnings;
    },

    async getBookingSafety({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("Choose a valid ride to load safety details.", "Elige un viaje válido para cargar los datos de seguridad."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/safety`);
      const safety = normalizeBookingSafety(payload);
      if (!safety) throw new Error(t("The safety service returned invalid details.", "El servicio de seguridad devolvió datos no válidos."));
      return { safety };
    },

    async emailBookingReceipt({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("Choose a valid ride to email a receipt.", "Elige un viaje válido para enviar el recibo por correo."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/receipt`, {
        method: "POST",
        body: {},
      });
      if (payload?.receipt?.sent !== true) throw new Error(t("The receipt service did not confirm the email.", "El servicio de recibos no confirmó el correo."));
      return { receipt: { sent: true } };
    },

    async getAccountExport() {
      const payload = await request("/api/account/export");
      const accountExport = normalizeAccountExport(payload);
      if (!accountExport) throw new Error(t("The account export returned invalid data.", "La exportación de la cuenta devolvió datos no válidos."));
      return accountExport;
    },

    async getAdminOperations() {
      const payload = await request("/api/admin/operations");
      const operations = normalizeAdminOperations(payload);
      if (!operations) throw new Error(t("The operations overview returned invalid data.", "El resumen de operaciones devolvió datos no válidos."));
      return { operations };
    },

    async retryAdminOperation({ job }) {
      if (!["card_releases", "tip_transfers", "refunds"].includes(job)) {
        throw new TypeError(t("Choose a valid operations retry job.", "Elige una tarea de reintento de operaciones válida."));
      }
      const payload = await request("/api/admin/operations/retry", { method: "POST", body: { job } });
      if (!payload?.result || typeof payload.result !== "object" || Array.isArray(payload.result) || payload.result.job !== job) {
        throw new Error(t("The operations retry did not confirm the job.", "El reintento de operaciones no confirmó la tarea."));
      }
      return { result: payload.result };
    },

    async getAdminDirectPayments() {
      const payload = await request("/api/admin/direct-payments");
      const verifications = normalizeAdminDirectPayments(payload);
      if (!verifications) throw new Error(t("The Cash App payment list returned invalid data.", "La lista de pagos de Cash App devolvió datos no válidos."));
      return { verifications };
    },

    async verifyAdminDirectPayment({ id, kind, approve }) {
      if (!isUuid(id) || !["ride", "wallet_topup"].includes(kind) || typeof approve !== "boolean") {
        throw new TypeError(t("Choose a valid Cash App payment decision.", "Elige una decisión válida para el pago de Cash App."));
      }
      const payload = await request(`/api/admin/direct-payments/${encodeURIComponent(id)}/verify`, {
        method: "POST", body: { kind, approve },
      });
      const verification = normalizeAdminDirectVerification(payload);
      if (!verification) throw new Error(t("The Cash App payment review was not confirmed.", "No se confirmó la revisión del pago de Cash App."));
      return { verification };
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
        throw new Error(t("The support service returned invalid ticket history.", "El servicio de soporte devolvió un historial de solicitudes no válido."));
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
      if (!ticket) throw new Error(t("The support service returned an invalid ticket.", "El servicio de soporte devolvió una solicitud no válida."));
      return { ticket };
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

    async getWallet() {
      const payload = await request("/api/wallet");
      const wallet = normalizeWallet(payload);
      if (!wallet) throw new Error(t("The Steadlane Wallet returned an invalid response.", "La Cartera Steadlane devolvió una respuesta no válida."));
      return wallet;
    },

    async createWalletTopup({ amountCents, provider }) {
      if (![2500, 5000, 10000].includes(amountCents)) throw new TypeError(t("Choose a $25, $50, or $100 top-up.", "Elige una recarga de $25, $50 o $100."));
      if (![ "stripe", "paypal", "venmo", "cash_app" ].includes(provider)) throw new TypeError(t("Choose a top-up payment method.", "Elige un método de pago para la recarga."));
      const payload = await request("/api/wallet/topups", { method: "POST", body: { amountCents, provider } });
      const topup = normalizeTopup(payload?.topup);
      if (!topup || topup.provider !== provider || topup.amountCents !== amountCents) {
        throw new Error(t("The wallet top-up service returned an invalid response.", "El servicio de recarga devolvió una respuesta no válida."));
      }
      let payment = null;
      if (payload?.payment !== undefined) {
        payment = normalizePaymentIntent(payload, { live });
        if (!payment) throw new Error(t("The wallet top-up payment returned an invalid response.", "El pago de recarga devolvió una respuesta no válida."));
      }
      return { topup, payment };
    },

    async confirmWalletTopup({ topupId }) {
      if (!isUuid(topupId)) throw new TypeError(t("The wallet top-up ID is invalid.", "El ID de recarga no es válido."));
      const payload = await request(`/api/wallet/topups/${encodeURIComponent(topupId)}/confirm`, { method: "POST", body: {} });
      const topup = normalizeTopup(payload?.topup);
      if (!topup || topup.topupId !== topupId || topup.status !== "paid") {
        throw new Error(t("The wallet top-up confirmation returned an invalid response.", "La confirmación de recarga devolvió una respuesta no válida."));
      }
      return { topup, duplicate: payload.duplicate === true };
    },

    async submitWalletTopupReference({ topupId, reference }) {
      if (!isUuid(topupId)) throw new TypeError(t("The wallet top-up ID is invalid.", "El ID de recarga no es válido."));
      if (typeof reference !== "string" || !/^[A-Za-z0-9._-]{4,80}$/.test(reference.trim())) {
        throw new TypeError(t("Enter the payment reference from your Cash App receipt.", "Ingresa la referencia de pago de tu recibo de Cash App."));
      }
      const payload = await request(`/api/wallet/topups/${encodeURIComponent(topupId)}/reference`, {
        method: "POST", body: { reference: reference.trim() },
      });
      const topup = normalizeTopup(payload?.topup);
      if (!topup || topup.topupId !== topupId || topup.status !== "pending_verification") {
        throw new Error(t("The Cash App reference returned an invalid response.", "La referencia de Cash App devolvió una respuesta no válida."));
      }
      return { topup };
    },

    async listPaymentMethods() {
      const payload = await request("/api/payment-methods");
      const methods = Array.isArray(payload?.methods) && payload.methods.length <= 20
        ? payload.methods.map(normalizeBackupMethod) : null;
      if (!methods || methods.some((method) => !method)) {
        throw new Error(t("The backup card service returned an invalid response.", "El servicio de tarjetas de respaldo devolvió una respuesta no válida."));
      }
      return { methods };
    },

    async createPaymentMethodSetupIntent() {
      const payload = await request("/api/payment-methods/setup-intent", { method: "POST", body: {} });
      const setup = payload?.setup;
      if (!setup || typeof setup !== "object" || Array.isArray(setup) ||
        typeof setup.setupIntentId !== "string" || !/^seti_[A-Za-z0-9]+$/.test(setup.setupIntentId) ||
        typeof setup.clientSecret !== "string" || !setup.clientSecret.startsWith(`${setup.setupIntentId}_secret_`) ||
        typeof setup.publishableKey !== "string" || !/^pk_(test|live)_[A-Za-z0-9_]{20,}$/.test(setup.publishableKey) ||
        !setup.publishableKey.startsWith(live ? "pk_live_" : "pk_test_") || typeof setup.testMode !== "boolean") {
        throw new Error(t("The backup card setup returned an invalid response.", "La configuración de tarjeta de respaldo devolvió una respuesta no válida."));
      }
      return { setup: { setupIntentId: setup.setupIntentId, clientSecret: setup.clientSecret,
        publishableKey: setup.publishableKey, testMode: setup.testMode } };
    },

    async savePaymentMethod({ setupIntentId }) {
      if (typeof setupIntentId !== "string" || !/^seti_[A-Za-z0-9]+$/.test(setupIntentId)) {
        throw new TypeError(t("The backup card setup ID is invalid.", "El ID de configuración de tarjeta no es válido."));
      }
      const payload = await request("/api/payment-methods", { method: "POST", body: { setupIntentId } });
      const method = normalizeBackupMethod(payload?.method);
      if (!method) throw new Error(t("The saved backup card returned an invalid response.", "La tarjeta de respaldo devolvió una respuesta no válida."));
      return { method };
    },

    async removePaymentMethod({ methodId }) {
      if (!isUuid(methodId)) throw new TypeError(t("The backup card ID is invalid.", "El ID de la tarjeta de respaldo no es válido."));
      const payload = await request(`/api/payment-methods/${encodeURIComponent(methodId)}`, { method: "DELETE" });
      if (payload?.removed !== true) throw new Error(t("The backup card could not be removed.", "No se pudo quitar la tarjeta de respaldo."));
      return { removed: true };
    },


    async getLoyalty() {
      const payload = await request("/api/loyalty");
      const loyalty = normalizeLoyalty(payload);
      if (!loyalty) throw new Error(t("The Steadlane Rewards details returned an invalid response.", "Los detalles de Steadlane Rewards devolvieron una respuesta no válida."));
      return { loyalty };
    },

    async previewLoyalty({ fareCents, bucksCents = 0, couponCode = null } = {}) {
      if (!Number.isSafeInteger(fareCents) || fareCents < 100 || fareCents > 500000) {
        throw new TypeError(t("Choose a valid fare before previewing rewards.", "Elige una tarifa válida antes de ver una vista previa de las recompensas."));
      }
      if (!Number.isSafeInteger(bucksCents) || bucksCents < 0 || bucksCents > 500000) {
        throw new TypeError(t("Choose a valid Steadlane Bucks amount.", "Elige un monto válido de Steadlane Bucks."));
      }
      let normalizedCouponCode = null;
      if (couponCode !== null && couponCode !== undefined && couponCode !== "") {
        if (typeof couponCode !== "string") throw new TypeError(t("Enter a valid coupon code.", "Ingresa un código de cupón válido."));
        normalizedCouponCode = couponCode.trim().toUpperCase();
        if (!LOYALTY_COUPON_CODE_REGEX.test(normalizedCouponCode)) {
          throw new TypeError(t("Enter a valid coupon code.", "Ingresa un código de cupón válido."));
        }
      }
      const payload = await request("/api/loyalty/preview", {
        method: "POST", body: { fareCents, bucksCents, couponCode: normalizedCouponCode },
      });
      const preview = normalizeLoyaltyPreview(payload);
      if (!preview || preview.fareCents !== fareCents) {
        throw new Error(t("The reward preview returned an invalid response.", "La vista previa de recompensas devolvió una respuesta no válida."));
      }
      return { preview };
    },

    async adminGetLoyalty({ userId = null } = {}) {
      if (userId !== null && !isUuid(userId)) throw new TypeError(t("Choose a valid account.", "Elige una cuenta válida."));
      const params = new URLSearchParams();
      if (userId !== null) params.set("userId", userId);
      const query = params.toString();
      const payload = await request(`/api/admin/loyalty${query ? `?${query}` : ""}`);
      const loyalty = normalizeAdminLoyalty(payload);
      if (!loyalty) throw new Error(t("The Steadlane Rewards details returned an invalid response.", "Los detalles de Steadlane Rewards devolvieron una respuesta no válida."));
      return { loyalty };
    },

    async adminGrantLoyaltyBucks({ userId, amountCents, note } = {}) {
      if (!isUuid(userId) || !Number.isSafeInteger(amountCents) || amountCents === 0 ||
        amountCents < -100000 || amountCents > 100000 || typeof note !== "string" ||
        note.trim().length < 2 || note.trim().length > 140) {
        throw new TypeError(t("Choose an account, an amount from -$1,000 to $1,000, and a note of 2 to 140 characters.", "Elige una cuenta, un monto de -$1,000 a $1,000 y una nota de 2 a 140 caracteres."));
      }
      const cleanNote = note.trim();
      const payload = await request("/api/admin/loyalty/bucks", {
        method: "POST", body: { userId, amountCents, note: cleanNote },
      });
      const account = payload?.account;
      const entry = normalizeLoyaltyLedgerEntry(account?.ledgerEntry);
      if (!account || typeof account !== "object" || Array.isArray(account) || account.userId !== userId ||
        !Number.isSafeInteger(account.bucksBalanceCents) || account.bucksBalanceCents < 0 ||
        !Number.isSafeInteger(account.lifetimeEarnedCents) || account.lifetimeEarnedCents < 0 ||
        !Number.isSafeInteger(account.lifetimeRedeemedCents) || account.lifetimeRedeemedCents < 0 ||
        !entry || entry.amountCents !== amountCents) {
        throw new Error(t("The Steadlane Bucks change returned an invalid response.", "El cambio de Steadlane Bucks devolvió una respuesta no válida."));
      }
      return {
        account: {
          userId: account.userId,
          bucksBalanceCents: account.bucksBalanceCents,
          lifetimeEarnedCents: account.lifetimeEarnedCents,
          lifetimeRedeemedCents: account.lifetimeRedeemedCents,
          ledgerEntry: entry,
        },
      };
    },

    async adminUpdateLoyaltySettings({ earnRateBps } = {}) {
      if (!Number.isInteger(earnRateBps) || earnRateBps < 0 || earnRateBps > 2500) {
        throw new TypeError(t("Choose an earn rate from 0% to 25%.", "Elige una tasa de ganancia de 0% a 25%."));
      }
      const payload = await request("/api/admin/loyalty/settings", {
        method: "PATCH", body: { earnRateBps },
      });
      if (!payload || payload.earnRateBps !== earnRateBps) {
        throw new Error(t("The earn rate returned an invalid response.", "La tasa de ganancia devolvió una respuesta no válida."));
      }
      return { earnRateBps };
    },

    async adminCreateLoyaltyCoupon({ riderId = null, title, percentOff, maxDiscountCents = null, minFareCents = 0, expiresAt = null, code = null } = {}) {
      if (!(riderId === null || isUuid(riderId)) || typeof title !== "string" || title.trim().length < 2 || title.trim().length > 80 ||
        !Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100 ||
        !(maxDiscountCents === null || (Number.isSafeInteger(maxDiscountCents) && maxDiscountCents >= 50 && maxDiscountCents <= 500000)) ||
        !Number.isSafeInteger(minFareCents) || minFareCents < 0 || minFareCents > 500000) {
        throw new TypeError(t("Check the coupon title, percent, and limits.", "Revisa el título, el porcentaje y los límites del cupón."));
      }
      let normalizedExpiry = null;
      if (expiresAt !== null && expiresAt !== undefined && expiresAt !== "") {
        if (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) {
          throw new TypeError(t("Choose a future expiry date for this coupon.", "Elige una fecha de vencimiento futura para este cupón."));
        }
        normalizedExpiry = new Date(expiresAt).toISOString();
      }
      let normalizedCode = null;
      if (code !== null && code !== undefined && code !== "") {
        if (typeof code !== "string") throw new TypeError(t("Enter a valid coupon code.", "Ingresa un código de cupón válido."));
        normalizedCode = code.trim().toUpperCase();
        if (!LOYALTY_COUPON_CODE_REGEX.test(normalizedCode)) {
          throw new TypeError(t("Use 4 to 24 letters, numbers, dashes, or underscores for the coupon code.", "Usa de 4 a 24 letras, números, guiones o guiones bajos para el código del cupón."));
        }
      }
      const payload = await request("/api/admin/loyalty/coupons", {
        method: "POST",
        body: {
          riderId, title: title.trim(), percentOff, maxDiscountCents, minFareCents,
          expiresAt: normalizedExpiry, code: normalizedCode,
        },
      });
      const coupon = normalizeAdminLoyaltyCoupon(payload?.coupon);
      if (!coupon || coupon.percentOff !== percentOff || coupon.riderId !== riderId) {
        throw new Error(t("The coupon returned an invalid response.", "El cupón devolvió una respuesta no válida."));
      }
      return { coupon };
    },

    async adminRevokeLoyaltyCoupon({ couponId } = {}) {
      if (!isUuid(couponId)) throw new TypeError(t("The coupon ID is invalid.", "El ID del cupón no es válido."));
      const payload = await request(`/api/admin/loyalty/coupons/${encodeURIComponent(couponId)}/revoke`, {
        method: "POST", body: {},
      });
      if (!payload?.coupon || payload.coupon.id !== couponId || payload.coupon.status !== "revoked") {
        throw new Error(t("The coupon could not be revoked.", "No se pudo revocar el cupón."));
      }
      return { coupon: { id: couponId, status: "revoked" } };
    },

    async startDirectPayment({ bookingId, provider }) {
      if (!isUuid(bookingId) || ![ "paypal", "venmo", "venmo_manual", "cash_app", "zelle" ].includes(provider)) {
        throw new TypeError(t("Choose a valid ride and direct payment method.", "Elige un viaje y método de pago directo válidos."));
      }
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/direct-payment`, {
        method: "POST", body: { provider },
      });
      const payment = normalizeDirectPayment(payload?.payment);
      if (!payment || payment.provider !== provider) throw new Error(t("The direct payment service returned an invalid response.", "El servicio de pago directo devolvió una respuesta no válida."));
      return { payment };
    },

    async getDirectPayment({ bookingId }) {
      if (!isUuid(bookingId)) throw new TypeError(t("The ride request ID is invalid.", "El ID de la solicitud de viaje no es válido."));
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/direct-payment`);
      if (payload?.payment === null) return { payment: null };
      const payment = normalizeDirectPayment(payload?.payment);
      if (!payment) throw new Error(t("The direct payment service returned an invalid response.", "El servicio de pago directo devolvió una respuesta no válida."));
      return { payment };
    },

    async confirmDirectPayment({ bookingId, reference = null }) {
      if (!isUuid(bookingId)) throw new TypeError(t("The ride request ID is invalid.", "El ID de la solicitud de viaje no es válido."));
      const body = {};
      if (reference !== null) {
        if (typeof reference !== "string" || !/^[A-Za-z0-9._-]{4,80}$/.test(reference.trim())) {
          throw new TypeError(t("Enter the payment reference from your Cash App receipt.", "Ingresa la referencia de pago de tu recibo de Cash App."));
        }
        body.reference = reference.trim();
      }
      const payload = await request(`/api/bookings/${encodeURIComponent(bookingId)}/direct-payment/confirm`, { method: "POST", body });
      const payment = normalizeDirectPayment(payload?.payment);
      if (!payment) throw new Error(t("The direct payment confirmation returned an invalid response.", "La confirmación de pago directo devolvió una respuesta no válida."));
      return { payment, bookingId: payload?.bookingId ?? bookingId };
    },

    async getDriverLedger() {
      const payload = await request("/api/driver/ledger");
      const ledger = payload?.ledger;
      if (!ledger || typeof ledger !== "object" || !Number.isSafeInteger(ledger.balanceOwedCents) ||
        ledger.balanceOwedCents < 0 || !Array.isArray(ledger.entries) || ledger.entries.length > 100) {
        throw new Error(t("The driver ledger returned an invalid response.", "El libro del conductor devolvió una respuesta no válida."));
      }
      return { ledger: { balanceOwedCents: ledger.balanceOwedCents, entries: ledger.entries } };
    },

    async createRecurringBooking({ quoteId, idempotencyKey, weekdays, startDate, endDate, pickupTime, paymentMethod, requestedDriverId = null }) {
      if (!weeklyBookingsEnabled || paymentMethod !== "card") throw new Error(t("Weekly ride requests are unavailable without enabled card checkout.", "Las solicitudes de viajes semanales no están disponibles sin el pago con tarjeta activado."));
      const payload = await request("/api/recurring-bookings", {
        method: "POST",
        body: { quoteId, idempotencyKey, weekdays, startDate, endDate, pickupTime, paymentMethod, requestedDriverId },
      });
      const series = normalizeSeries(payload?.series);
      const bookings = Array.isArray(payload?.bookings) ? payload.bookings.map(normalizeBooking) : [];
      if (!series?.id || !bookings.length || bookings.some(ride => !ride?.id || ride.recurringSeriesId !== series.id)) {
        throw new Error(t("Check your ride history before retrying this weekly request.", "Revisa tu historial de viajes antes de reintentar esta solicitud semanal."));
      }
      return { series, bookings };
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
