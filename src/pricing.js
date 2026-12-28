export const DEFAULT_RATES = Object.freeze({
  baseFare: 3,
  perMile: 1,
  perMinute: 0.1,
  minimumFare: 5,
  bookingFee: 1,
  stopFeePerStop: 2,
  stopWaitPerMinute: 0.3,
});

const RATE_KEYS = Object.freeze([
  "baseFare",
  "perMile",
  "perMinute",
  "minimumFare",
  "bookingFee",
]);

function isRecord(value) {
  if (value === null || typeof value !== "object") {
    return false;
  }

  try {
    if (Array.isArray(value)) {
      return false;
    }

    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

function readNonnegativeNumber(record, key, errorMessage) {
  let descriptor;
  try {
    descriptor = Object.getOwnPropertyDescriptor(record, key);
  } catch {
    throw new Error(errorMessage);
  }

  if (
    descriptor === undefined ||
    !Object.hasOwn(descriptor, "value") ||
    !Number.isFinite(descriptor.value) ||
    descriptor.value < 0
  ) {
    throw new Error(errorMessage);
  }

  return descriptor.value;
}

function readOptionalDataProperty(record, key, errorMessage) {
  let descriptor;
  try {
    descriptor = Object.getOwnPropertyDescriptor(record, key);
  } catch {
    throw new Error(errorMessage);
  }

  if (descriptor !== undefined && !Object.hasOwn(descriptor, "value")) {
    throw new Error(errorMessage);
  }
  return descriptor;
}

function validateTrip(trip) {
  if (!isRecord(trip)) {
    throw new Error("Trip details must be provided as an object");
  }

  const errorMessage = "Fare inputs must be finite, nonnegative numbers";
  const distanceMiles = readNonnegativeNumber(trip, "distanceMiles", errorMessage);
  const durationMinutes = readNonnegativeNumber(trip, "durationMinutes", errorMessage);
  const stopCountDescriptor = readOptionalDataProperty(trip, "stopCount", errorMessage);
  const stopCount = stopCountDescriptor === undefined ? 0 : stopCountDescriptor.value;
  if (!Number.isSafeInteger(stopCount) || stopCount < 0 || stopCount > 3) {
    throw new Error("Stop count must be an integer from 0 to 3");
  }
  return { distanceMiles, durationMinutes, stopCount };
}

function validateRates(rates) {
  if (!isRecord(rates)) {
    throw new Error("Fare rates must be provided as an object");
  }

  const errorMessage = "Fare rates must be finite, nonnegative numbers";
  const validatedRates = {};
  for (const key of RATE_KEYS) {
    validatedRates[key] = readNonnegativeNumber(rates, key, errorMessage);
  }

  const stopFeeDescriptor = readOptionalDataProperty(rates, "stopFeePerStop", errorMessage);
  const stopFeePerStop = stopFeeDescriptor === undefined
    ? null
    : stopFeeDescriptor.value;
  if (
    stopFeePerStop !== null &&
    (!Number.isFinite(stopFeePerStop) || stopFeePerStop < 0)
  ) {
    throw new Error("Stop fee must be null or a finite, nonnegative number");
  }
  validatedRates.stopFeePerStop = stopFeePerStop;

  return validatedRates;
}

function ensureFiniteAmount(amount) {
  if (!Number.isFinite(amount)) {
    throw new Error("Fare total exceeds the supported calculation range");
  }
  return amount;
}

function roundFareToCents(amount) {
  const amountInCents = ensureFiniteAmount(amount * 100);
  const maxSupportedCents = 1 / (2 * Number.EPSILON);
  if (amountInCents > maxSupportedCents) {
    throw new Error("Fare total exceeds the supported calculation range");
  }
  const roundingTolerance = Number.EPSILON * Math.max(1, Math.abs(amountInCents));
  const roundedCents = Math.round(amountInCents + roundingTolerance);
  if (!Number.isSafeInteger(roundedCents)) {
    throw new Error("Fare total exceeds the supported calculation range");
  }
  return roundedCents / 100;
}

/**
 * Calculate an illustrative fare breakdown from validated route distance,
 * duration, and stop count. Stop fees are incomplete unless configured. The
 * server-side calculation is authoritative; any client-side result is only a
 * preview.
 */
export function calculateFareBreakdown(trip, rates = DEFAULT_RATES) {
  const { distanceMiles, durationMinutes, stopCount } = validateTrip(trip);
  const validatedRates = validateRates(rates);

  const distanceCharge = ensureFiniteAmount(distanceMiles * validatedRates.perMile);
  const durationCharge = ensureFiniteAmount(durationMinutes * validatedRates.perMinute);
  const knownRawSubtotal = ensureFiniteAmount(
    validatedRates.baseFare + distanceCharge + durationCharge,
  );
  const knownMinimumAdjustment = Math.max(0, validatedRates.minimumFare - knownRawSubtotal);
  const knownSubtotal = roundFareToCents(
    Math.max(validatedRates.minimumFare, knownRawSubtotal) + validatedRates.bookingFee,
  );

  const stopCharge = stopCount === 0
    ? 0
    : validatedRates.stopFeePerStop === null
      ? null
      : ensureFiniteAmount(stopCount * validatedRates.stopFeePerStop);
  const bookable = stopCharge !== null;

  let minimumAdjustment = knownMinimumAdjustment;
  let total = null;
  if (bookable) {
    const rawSubtotal = ensureFiniteAmount(knownRawSubtotal + stopCharge);
    minimumAdjustment = Math.max(0, validatedRates.minimumFare - rawSubtotal);
    const subtotal = Math.max(validatedRates.minimumFare, rawSubtotal);
    const unroundedTotal = ensureFiniteAmount(subtotal + validatedRates.bookingFee);
    total = roundFareToCents(unroundedTotal);
  }

  return {
    baseFare: validatedRates.baseFare,
    distanceCharge,
    durationCharge,
    minimumAdjustment,
    bookingFee: validatedRates.bookingFee,
    stopCount,
    stopCharge,
    knownSubtotal,
    bookable,
    total,
  };
}

export function calculateFare(trip, rates = DEFAULT_RATES) {
  const breakdown = calculateFareBreakdown(trip, rates);
  if (!breakdown.bookable) {
    throw new Error("Fare cannot be finalized until stop pricing is configured");
  }
  return breakdown.total;
}

const MAX_DRIVER_PAY_CENTS = 100_000_000;

// Standard US online card rate used to estimate the Stripe processing fee on
// the upfront card charge. Actual fees can differ by card type and region.
export const DRIVER_OFFER_FEE_POLICY = Object.freeze({
  stripePercent: 2.9,
  stripeFixedCents: 30,
});

function driverPayCents(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_DRIVER_PAY_CENTS) {
    throw new Error(`Driver offer ${label} must be a safe, nonnegative number of cents`);
  }
  return value;
}

function driverPayMetric(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Driver offer ${label} must be a finite, nonnegative number`);
  }
  return value;
}

function roundedPayInteger(value) {
  if (!Number.isFinite(value)) {
    throw new Error("Driver offer pay exceeds the supported calculation range");
  }
  const cents = Math.round(value);
  if (!Number.isSafeInteger(cents) || cents > MAX_DRIVER_PAY_CENTS) {
    throw new Error("Driver offer pay exceeds the supported calculation range");
  }
  return cents;
}

function driverPayForLeg(payCents, distanceMiles, durationMinutes) {
  return {
    distanceMiles,
    durationMinutes,
    payCents,
    payPerMileCents: distanceMiles > 0 ? roundedPayInteger(payCents / distanceMiles) : null,
    payPerHourCents: durationMinutes > 0 ? roundedPayInteger((payCents * 60) / durationMinutes) : null,
  };
}

function driverStripeFeeCents(fareCents) {
  if (fareCents === 0) return 0;
  const fee = Math.round((fareCents * DRIVER_OFFER_FEE_POLICY.stripePercent) / 100) +
    DRIVER_OFFER_FEE_POLICY.stripeFixedCents;
  if (!Number.isSafeInteger(fee) || fee < 0) {
    throw new Error("Driver offer Stripe fee exceeds the supported calculation range");
  }
  return Math.min(fareCents, fee);
}

/**
 * Estimate driver take-home pay and pay rates for an offered ride. The upfront
 * passenger fare covers the trip. The saved booking fee and the estimated
 * Stripe processing fee on that card charge are deducted from the trip pay.
 * The pickup distance fee is not part of the upfront card charge today, so it
 * is added in full only when the passenger approves it.
 */
export function calculateDriverOfferPay(input) {
  if (!isRecord(input)) {
    throw new Error("Driver offer details must be provided as an object");
  }
  const fareCents = driverPayCents(input.fareTotalCents, "fare");
  const bookingFeeCents = driverPayCents(input.bookingFeeCents ?? 0, "booking fee");
  const pickupFeeCents = driverPayCents(input.pickupFeeCents ?? 0, "pickup fee");
  if (typeof input.pickupFeeApproved !== "boolean") {
    throw new Error("Driver offer pickup fee approval must be true or false");
  }
  const pickupDistanceMiles = driverPayMetric(input.pickupDistanceMiles, "pickup distance");
  const pickupDurationMinutes = driverPayMetric(input.pickupDurationMinutes, "pickup duration");
  const tripDistanceMiles = driverPayMetric(input.tripDistanceMiles, "trip distance");
  const tripDurationMinutes = driverPayMetric(input.tripDurationMinutes, "trip duration");
  const stripeFeeCents = driverStripeFeeCents(fareCents);
  const feesCents = bookingFeeCents + stripeFeeCents;
  if (!Number.isSafeInteger(feesCents) || feesCents > MAX_DRIVER_PAY_CENTS) {
    throw new Error("Driver offer fees exceed the supported calculation range");
  }
  const tripPayCents = Math.max(0, fareCents - feesCents);
  const totalPayCents = tripPayCents + pickupFeeCents;
  if (!Number.isSafeInteger(totalPayCents) || totalPayCents > MAX_DRIVER_PAY_CENTS) {
    throw new Error("Driver offer pay exceeds the supported calculation range");
  }
  const totalDistanceMiles = Math.round((pickupDistanceMiles + tripDistanceMiles) * 1000) / 1000;
  const totalDurationMinutes = Math.round((pickupDurationMinutes + tripDurationMinutes) * 1000) / 1000;
  return {
    fareCents,
    bookingFeeCents,
    stripeFeeCents,
    feesCents,
    pickupFeeCents,
    pickupFeeApproved: input.pickupFeeApproved,
    pickup: driverPayForLeg(pickupFeeCents, pickupDistanceMiles, pickupDurationMinutes),
    trip: driverPayForLeg(tripPayCents, tripDistanceMiles, tripDurationMinutes),
    total: driverPayForLeg(totalPayCents, totalDistanceMiles, totalDurationMinutes),
  };
}
