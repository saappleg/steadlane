const STRIPE_API_ORIGIN = "https://api.stripe.com";
const STRIPE_CHECKOUT_HOST = "checkout.stripe.com";
const STRIPE_CONNECT_HOSTS = new Set(["connect.stripe.com", "account.stripe.com"]);
const WEBHOOK_TOLERANCE_SECONDS = 300;
const STRIPE_REQUEST_TIMEOUT_MS = 15_000;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function liveRides(env) {
  return env.STRIPE_MODE === "live";
}

export function validStripeKey(env, key, kind) {
  if (![undefined, "test", "live"].includes(env.STRIPE_MODE) || typeof key !== "string") return false;
  return key.trim().startsWith(kind + (liveRides(env) ? "_live_" : "_test_")) &&
    /^(sk|pk)_(test|live)_[A-Za-z0-9_]{20,}$/.test(key.trim());
}

function requireStripeSecret(env) {
  const secretKey = typeof env.STRIPE_SECRET_KEY === "string" ? env.STRIPE_SECRET_KEY.trim() : "";
  if (!validStripeKey(env, secretKey, "sk")) {
    throw new Error(liveRides(env) ? "Stripe live credentials are not configured." : "Stripe test credentials are not configured.");
  }
  return secretKey;
}

function optionalTaxSettings(env) {
  const enabled = env.STRIPE_AUTOMATIC_TAX_ENABLED;
  if (enabled === undefined || enabled === null || enabled === "" || enabled === "false") {
    return null;
  }
  if (enabled !== "true") throw new Error("Stripe Tax configuration is invalid.");

  const confirmed = env.STRIPE_TAX_REGISTRATION_CONFIRMED === "true" &&
    env.STRIPE_TAX_TREATMENT_CONFIRMED === "true";
  const taxCode = typeof env.STRIPE_TAX_CODE === "string" ? env.STRIPE_TAX_CODE.trim() : "";
  const taxBehavior = env.STRIPE_TAX_BEHAVIOR;
  if (
    !confirmed ||
    !/^txcd_[A-Za-z0-9]+$/.test(taxCode) ||
    !["exclusive", "inclusive"].includes(taxBehavior)
  ) {
    throw new Error("Stripe Tax requires confirmed registration, service treatment, a tax code, and tax behavior.");
  }
  return { taxCode, taxBehavior };
}

async function stripeRequest(env, path, { method = "GET", body, idempotencyKey, expandCharge = false } = {}) {
  const secretKey = requireStripeSecret(env);
  if (liveRides(env) && !/^\/v1\/(payment_intents(?:\/pi_[A-Za-z0-9]+(?:\/(capture|cancel|increment_authorization))?)?|refunds)$/.test(path)) {
    throw new Error("Only ride payments are enabled for solo service.");
  }
  const url = new URL(path, STRIPE_API_ORIGIN);
  if (expandCharge) url.searchParams.set("expand[]", "latest_charge");
  const headers = new Headers({
    authorization: `Bearer ${secretKey}`,
    accept: "application/json",
  });
  if (body) headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
  if (idempotencyKey) headers.set("idempotency-key", idempotencyKey);

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body?.toString(),
      signal: AbortSignal.timeout(STRIPE_REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new Error("Stripe could not be reached.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Stripe returned an invalid response.");
  }
  if (!response.ok || !isPlainObject(payload)) {
    const err = isPlainObject(payload?.error) ? payload.error : null;
    const rawMsg = typeof err?.message === "string"
      ? err.message.replace(/\b(?:sk|rk|pk|whsec)_[A-Za-z0-9_]+\b/g, "[redacted]").replace(/\s+/g, " ").trim().slice(0, 160)
      : null;
    const parts = [
      `HTTP ${response.status}`,
      typeof err?.type === "string" ? err.type : null,
      typeof err?.code === "string" ? err.code : null,
      typeof err?.param === "string" ? `param=${err.param}` : null,
      rawMsg,
    ].filter(Boolean);
    const error = new Error("Stripe could not complete the payment request.");
    error.stripeCode = err?.code;
    error.optionRejected = response.status === 400 && err?.type === "invalid_request_error" && String(err?.param).includes("request_incremental_authorization");
    error.stripeDetail = parts.join(" ");
    throw error;
  }
  return payload;
}

function uuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validatePaymentIntent(paymentIntent, { expectedId = null, amountCents, captureMethod, live = false }) {
  if (
    !isPlainObject(paymentIntent) ||
    typeof paymentIntent.id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntent.id) ||
    (expectedId !== null && paymentIntent.id !== expectedId) ||
    typeof paymentIntent.client_secret !== "string" ||
    !paymentIntent.client_secret.startsWith(`${paymentIntent.id}_secret_`) ||
    paymentIntent.livemode !== live ||
    paymentIntent.currency !== "usd" ||
    paymentIntent.amount !== amountCents ||
    paymentIntent.capture_method !== captureMethod
  ) {
    throw new Error(live ? "Stripe returned a payment outside the expected live authorization." : "Stripe returned a payment outside the expected test authorization.");
  }
  return paymentIntent;
}

function validateStripeTestPublishableKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  if (!/^pk_test_[A-Za-z0-9_]{20,}$/.test(key)) {
    throw new Error("Stripe test publishable key is not configured.");
  }
  return key;
}

/** Create a card-only manual authorization for an in-app ride payment sheet. */
export async function createStripeRidePaymentIntent(env, { paymentAttemptId, bookingId, amountCents, receiptEmail = null, adjustable = false }) {
  if (!uuid(paymentAttemptId) || !uuid(bookingId) || !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 500_000) {
    throw new Error("Ride payment details are invalid.");
  }
  const body = new URLSearchParams({
    amount: String(amountCents),
    currency: "usd",
    "automatic_payment_methods[enabled]": "true",
    "automatic_payment_methods[allow_redirects]": "never",
    capture_method: "manual",
    "metadata[steadlane_payment_attempt_id]": paymentAttemptId,
    "metadata[steadlane_booking_id]": bookingId,
    "metadata[payment_attempt_id]": paymentAttemptId,
    "metadata[booking_id]": bookingId,
  });
  if (adjustable) {
    body.delete("automatic_payment_methods[enabled]");
    body.delete("automatic_payment_methods[allow_redirects]");
    body.set("payment_method_types[]", "card");
    body.set("payment_method_options[card][request_incremental_authorization]", "if_available");
    body.set("metadata[steadlane_adjustable]", "v1");
  }
  const safeEmail = typeof receiptEmail === "string" ? receiptEmail.trim() : "";
  if (safeEmail && safeEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
    body.set("receipt_email", safeEmail);
  }
  const create = suffix => stripeRequest(env, "/v1/payment_intents", {
    method: "POST", body, idempotencyKey: `steadlane-ride-${paymentAttemptId}${suffix}`,
  });
  let result;
  try {
    result = await create("");
  } catch (error) {
    if (!adjustable || !error.optionRejected) throw error;
    body.delete("payment_method_options[card][request_incremental_authorization]");
    body.delete("metadata[steadlane_adjustable]");
    result = await create("-standard");
  }
  const paymentIntent = validatePaymentIntent(result, { amountCents, live: liveRides(env), captureMethod: "manual" });
  return {
    paymentIntentId: paymentIntent.id,
    clientSecret: paymentIntent.client_secret,
    amountCents,
    currency: "usd",
  };
}

/** Retrieve an existing manual authorization for PaymentSheet reuse. */
export async function retrieveStripeRidePaymentIntent(env, paymentIntentId, amountCents) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) || !Number.isSafeInteger(amountCents)) {
    throw new Error("Ride payment details are invalid.");
  }
  const paymentIntent = await stripeRequest(env, `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`);
  const validated = validatePaymentIntent(paymentIntent, {
    expectedId: paymentIntentId,
    amountCents,
    live: liveRides(env), captureMethod: "manual",
  });
  if (!["requires_payment_method", "requires_confirmation", "requires_action", "requires_capture"].includes(validated.status)) {
    throw new Error("The saved ride payment is no longer available for confirmation.");
  }
  return {
    paymentIntentId: validated.id,
    ...(validated.metadata?.steadlane_adjustable === "v1" ? { adjustable: true } : {}),
    clientSecret: validated.client_secret,
    amountCents,
    currency: "usd",
  };
}

/** Create a card-only automatically captured post-ride tip intent. */
export async function createStripeTipPaymentIntent(env, { tipId, paymentAttemptId, bookingId, amountCents, receiptEmail = null }) {
  if (!uuid(tipId) || !uuid(paymentAttemptId) || !uuid(bookingId) || !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 10_000) {
    throw new Error("Tip payment details are invalid.");
  }
  const body = new URLSearchParams({
    amount: String(amountCents),
    currency: "usd",
    "automatic_payment_methods[enabled]": "true",
    "automatic_payment_methods[allow_redirects]": "never",
    capture_method: "automatic",
    "metadata[steadlane_tip_id]": tipId,
    "metadata[steadlane_tip_attempt_id]": paymentAttemptId,
    "metadata[steadlane_booking_id]": bookingId,
  });
  const safeEmail = typeof receiptEmail === "string" ? receiptEmail.trim() : "";
  if (safeEmail && safeEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
    body.set("receipt_email", safeEmail);
  }
  const paymentIntent = validatePaymentIntent(await stripeRequest(env, "/v1/payment_intents", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-tip-${paymentAttemptId}`,
  }), { amountCents, live: liveRides(env), captureMethod: "automatic" });
  return {
    paymentIntentId: paymentIntent.id,
    clientSecret: paymentIntent.client_secret,
    amountCents,
    currency: "usd",
  };
}

export async function retrieveStripeTipPaymentIntent(env, paymentIntentId, amountCents) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) || !Number.isSafeInteger(amountCents)) {
    throw new Error("Tip payment details are invalid.");
  }
  const paymentIntent = await stripeRequest(env, `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`);
  const validated = validatePaymentIntent(paymentIntent, {
    expectedId: paymentIntentId,
    amountCents,
    live: liveRides(env),
    captureMethod: "automatic",
  });
  if (!["requires_payment_method", "requires_confirmation", "requires_action", "processing", "succeeded"].includes(validated.status)) {
    throw new Error("The saved tip payment is no longer available for confirmation.");
  }
  return {
    paymentIntentId: validated.id,
    clientSecret: validated.client_secret,
    amountCents,
    currency: "usd",
  };
}

/** Create a Connect transfer idempotently after Stripe confirms the tip charge. */
export async function createStripeTipTransfer(env, { paymentAttemptId, bookingId, connectedAccountId, amountCents }) {
  if (
    !uuid(paymentAttemptId) || !uuid(bookingId) ||
    typeof connectedAccountId !== "string" || !/^acct_[A-Za-z0-9]+$/.test(connectedAccountId) ||
    !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 10_000
  ) throw new Error("Tip transfer details are invalid.");
  const body = new URLSearchParams({
    amount: String(amountCents),
    currency: "usd",
    destination: connectedAccountId,
    transfer_group: `steadlane-${bookingId}`,
    "metadata[steadlane_tip_attempt_id]": paymentAttemptId,
    "metadata[steadlane_booking_id]": bookingId,
  });
  const transfer = await stripeRequest(env, "/v1/transfers", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-tip-transfer-${paymentAttemptId}`,
  });
  if (
    !isPlainObject(transfer) || typeof transfer.id !== "string" || !/^tr_[A-Za-z0-9]+$/.test(transfer.id) ||
    transfer.livemode !== false || transfer.amount !== amountCents || transfer.currency !== "usd" ||
    transfer.destination !== connectedAccountId
  ) throw new Error("Stripe did not confirm the full test-mode driver tip transfer.");
  return { transferId: transfer.id, amountCents, currency: "usd" };
}

export async function createStripeConnectAccount(env, { driverId, email }) {
  if (!uuid(driverId) || typeof email !== "string" || email.length < 3 || email.length > 320) {
    throw new Error("Driver Connect account details are invalid.");
  }
  const body = new URLSearchParams({
    type: "express",
    country: "US",
    email,
    business_type: "individual",
    "capabilities[transfers][requested]": "true",
    "metadata[steadlane_driver_id]": driverId,
  });
  const account = await stripeRequest(env, "/v1/accounts", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-connect-${driverId}`,
  });
  if (!isPlainObject(account) || typeof account.id !== "string" || !/^acct_[A-Za-z0-9]+$/.test(account.id) || account.livemode !== false) {
    throw new Error("Stripe did not return a test-mode Connect account.");
  }
  return {
    accountId: account.id,
    detailsSubmitted: account.details_submitted === true,
    payoutsEnabled: account.payouts_enabled === true,
    transfersActive: account.capabilities?.transfers === "active",
  };
}

export async function createStripeConnectOnboardingLink(env, { accountId, refreshUrl, returnUrl }) {
  if (typeof accountId !== "string" || !/^acct_[A-Za-z0-9]+$/.test(accountId)) throw new Error("Stripe Connect account ID is invalid.");
  const urls = [refreshUrl, returnUrl].map((value) => {
    let url;
    try { url = new URL(value); } catch { throw new Error("Stripe Connect return addresses are invalid."); }
    if (!new Set(["https:", "http:"]).has(url.protocol) || url.username || url.password ||
      (url.protocol === "http:" && !["localhost", "127.0.0.1"].includes(url.hostname))) {
      throw new Error("Stripe Connect return addresses are invalid.");
    }
    return url.href;
  });
  const body = new URLSearchParams({
    account: accountId,
    type: "account_onboarding",
    refresh_url: urls[0],
    return_url: urls[1],
  });
  const link = await stripeRequest(env, "/v1/account_links", { method: "POST", body });
  let url;
  try { url = new URL(link.url); } catch { throw new Error("Stripe returned an invalid Connect onboarding URL."); }
  if (url.protocol !== "https:" || !STRIPE_CONNECT_HOSTS.has(url.hostname) || url.username || url.password || !Number.isInteger(link.expires_at)) {
    throw new Error("Stripe returned an invalid Connect onboarding URL.");
  }
  return { url: url.href, expiresAt: new Date(link.expires_at * 1000).toISOString() };
}

export async function retrieveStripeConnectAccount(env, accountId) {
  if (typeof accountId !== "string" || !/^acct_[A-Za-z0-9]+$/.test(accountId)) throw new Error("Stripe Connect account ID is invalid.");
  const account = await stripeRequest(env, `/v1/accounts/${encodeURIComponent(accountId)}`);
  if (!isPlainObject(account) || account.id !== accountId || account.livemode !== false) {
    throw new Error("Stripe returned an account outside the expected test environment.");
  }
  return {
    accountId,
    detailsSubmitted: account.details_submitted === true,
    payoutsEnabled: account.payouts_enabled === true,
    transfersActive: account.capabilities?.transfers === "active",
  };
}

function validateCheckoutInput(input) {
  if (!isPlainObject(input)) throw new Error("Checkout details are invalid.");
  const { paymentAttemptId, bookingId, amountCents, currency, pickupAt, successUrl, cancelUrl } = input;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(paymentAttemptId) || !uuidPattern.test(bookingId)) {
    throw new Error("Checkout identifiers are invalid.");
  }
  const normalizedCurrency = typeof currency === "string" ? currency.toLowerCase() : "";
  if (!Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 500_000 || normalizedCurrency !== "usd") {
    throw new Error("The stored fare is not payable.");
  }
  if (typeof pickupAt !== "string" || !Number.isFinite(Date.parse(pickupAt))) {
    throw new Error("The scheduled pickup time is invalid.");
  }

  let success;
  let cancel;
  try {
    success = new URL(successUrl);
    cancel = new URL(cancelUrl);
  } catch {
    throw new Error("Checkout return addresses are invalid.");
  }
  const allowedProtocol = (url) => url.protocol === "https:" ||
    ((url.hostname === "localhost" || url.hostname === "127.0.0.1") && url.protocol === "http:");
  if (
    success.origin !== cancel.origin ||
    !allowedProtocol(success) ||
    !allowedProtocol(cancel) ||
    success.username || success.password || cancel.username || cancel.password
  ) {
    throw new Error("Checkout return addresses are invalid.");
  }
  return { paymentAttemptId, bookingId, amountCents, currency: normalizedCurrency, pickupAt, successUrl: success.href, cancelUrl: cancel.href };
}

function validateCheckoutSession(session, expectedId = null) {
  if (
    !isPlainObject(session) ||
    typeof session.id !== "string" ||
    !/^cs_test_[A-Za-z0-9]+$/.test(session.id) ||
    (expectedId !== null && session.id !== expectedId) ||
    session.livemode !== false
  ) {
    throw new Error("Stripe returned a session outside the configured test environment.");
  }
  if (session.url !== null && session.url !== undefined) {
    let parsedUrl;
    try {
      parsedUrl = new URL(session.url);
    } catch {
      throw new Error("Stripe returned an invalid Checkout address.");
    }
    if (
      parsedUrl.protocol !== "https:" ||
      parsedUrl.hostname !== STRIPE_CHECKOUT_HOST ||
      parsedUrl.port ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.pathname !== `/c/pay/${session.id}`
    ) {
      throw new Error("Stripe returned an invalid Checkout address.");
    }
  }
  return session;
}

/** Create a card-only test Checkout Session using the persisted ride fare. */
export async function createStripeCheckoutSession(env, input) {
  const details = validateCheckoutInput(input);
  const tax = optionalTaxSettings(env);
  const body = new URLSearchParams({
    mode: "payment",
    "success_url": details.successUrl,
    "cancel_url": details.cancelUrl,
    "client_reference_id": details.bookingId,
    "payment_method_types[0]": "card",
    "submit_type": "book",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": details.currency,
    "line_items[0][price_data][unit_amount]": String(details.amountCents),
    "line_items[0][price_data][product_data][name]": "Steadlane scheduled ride",
    "line_items[0][price_data][product_data][description]": `Scheduled pickup ${new Date(details.pickupAt).toISOString()}`,
    "metadata[steadlane_booking_id]": details.bookingId,
    "metadata[steadlane_payment_attempt_id]": details.paymentAttemptId,
    "metadata[booking_id]": details.bookingId,
    "metadata[payment_attempt_id]": details.paymentAttemptId,
    "payment_intent_data[metadata][steadlane_booking_id]": details.bookingId,
    "payment_intent_data[metadata][steadlane_payment_attempt_id]": details.paymentAttemptId,
    "payment_intent_data[metadata][booking_id]": details.bookingId,
    "payment_intent_data[metadata][payment_attempt_id]": details.paymentAttemptId,
    "payment_intent_data[capture_method]": "manual",
  });
  if (tax) {
    body.set("automatic_tax[enabled]", "true");
    body.set("billing_address_collection", "required");
    body.set("line_items[0][price_data][tax_behavior]", tax.taxBehavior);
    body.set("line_items[0][price_data][product_data][tax_code]", tax.taxCode);
  }

  const session = validateCheckoutSession(await stripeRequest(env, "/v1/checkout/sessions", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-${details.paymentAttemptId}`,
  }));
  if (
    !["open", "complete", "expired"].includes(session.status) ||
    !Number.isInteger(session.expires_at) ||
    session.expires_at <= 0 ||
    (session.status === "open" && typeof session.url !== "string")
  ) {
    throw new Error("Stripe returned an incomplete Checkout Session.");
  }
  return session;
}

/** Retrieve an existing test-mode Checkout Session to confirm it is still open before reuse. */
export async function retrieveStripeCheckoutSession(env, sessionId) {
  if (typeof sessionId !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
    throw new Error("Checkout session ID is invalid.");
  }
  return validateCheckoutSession(
    await stripeRequest(env, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`),
    sessionId,
  );
}

/** Expire an unrecorded test Checkout Session when its database write fails. */
export async function expireStripeCheckoutSession(env, sessionId) {
  if (typeof sessionId !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
    throw new Error("Checkout session ID is invalid.");
  }
  const session = validateCheckoutSession(await stripeRequest(
    env,
    `/v1/checkout/sessions/${encodeURIComponent(sessionId)}/expire`,
    { method: "POST", body: new URLSearchParams() },
  ), sessionId);
  if (session.status !== "expired") throw new Error("Stripe has not confirmed the Checkout expiration.");
  return session;
}

function validateManualPaymentIntent(paymentIntent, expectedId, amountCents, live) {
  if (
    !isPlainObject(paymentIntent) ||
    paymentIntent.id !== expectedId ||
    !/^pi_[A-Za-z0-9]+$/.test(paymentIntent.id) ||
    paymentIntent.livemode !== live ||
    paymentIntent.capture_method !== "manual" ||
    paymentIntent.currency !== "usd" ||
    (amountCents !== null && paymentIntent.amount !== amountCents)
  ) {
    throw new Error(live ? "Stripe returned a payment outside the expected live authorization." : "Stripe returned a payment outside the expected test authorization.");
  }
  return paymentIntent;
}

/** Retrieve and validate the manual authorization before capture or release. */
export async function retrieveStripePaymentIntent(env, paymentIntentId, expandCharge = false) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
    throw new Error("Payment intent ID is invalid.");
  }
  return validateManualPaymentIntent(
    await stripeRequest(env, `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`, { expandCharge }),
    paymentIntentId, null, liveRides(env),
  );
}

/** Capture only the exact, server-stored amount for a verified manual authorization. */
export async function captureStripePaymentIntent(env, { paymentAttemptId, paymentIntentId, amountCents }) {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (
    !uuidPattern.test(paymentAttemptId) ||
    typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) ||
    !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 500_000
  ) {
    throw new Error("Payment capture details are invalid.");
  }

  const current = await retrieveStripePaymentIntent(env, paymentIntentId);
  validateManualPaymentIntent(current, paymentIntentId, amountCents, liveRides(env));
  if (current.status === "succeeded" && current.amount_received === amountCents) return current;
  if (current.status !== "requires_capture" || current.amount_capturable !== amountCents) {
    throw new Error("The card authorization is not ready for the stored fare amount.");
  }

  const captured = validateManualPaymentIntent(await stripeRequest(
    env,
    `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`,
    {
      method: "POST",
      body: new URLSearchParams({ amount_to_capture: String(amountCents) }),
      idempotencyKey: `steadlane-capture-${paymentAttemptId}`,
    },
  ), paymentIntentId, amountCents, liveRides(env));
  if (captured.status !== "succeeded" || captured.amount_received !== amountCents) {
    throw new Error("Stripe did not confirm the full ride charge.");
  }
  return captured;
}

/** Release a card hold only while Stripe still reports it capturable. */
export async function cancelStripePaymentIntent(env, paymentIntentId) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
    throw new Error("Payment intent ID is invalid.");
  }
  const current = await retrieveStripePaymentIntent(env, paymentIntentId);
  if (current.status === "canceled") return current;
  if (!["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"].includes(current.status)) {
    throw new Error("The card authorization is no longer open for release.");
  }
  const cancelled = validateManualPaymentIntent(await stripeRequest(
    env,
    `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`,
    { method: "POST", body: new URLSearchParams() },
  ), paymentIntentId, null, liveRides(env));
  if (cancelled.status !== "canceled") throw new Error("Stripe did not confirm the authorization release.");
  return cancelled;
}

function signatureParts(signatureHeader) {
  if (typeof signatureHeader !== "string" || signatureHeader.length > 4096) return null;
  const parts = new Map();
  for (const item of signatureHeader.split(",")) {
    const separator = item.indexOf("=");
    if (separator <= 0) continue;
    const key = item.slice(0, separator).trim();
    const value = item.slice(separator + 1).trim();
    if (!value) continue;
    if (key === "v1") {
      const signatures = parts.get("v1") || [];
      signatures.push(value);
      parts.set("v1", signatures);
    } else if (key === "t" && !parts.has("t")) {
      parts.set("t", value);
    }
  }
  const timestampText = parts.get("t");
  const signatures = parts.get("v1");
  if (!/^\d{1,12}$/.test(timestampText || "") || !signatures?.length) return null;
  return { timestamp: Number(timestampText), signatures };
}

function hexToBytes(value) {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/** Verify Stripe's timestamped v1 signature over the exact raw request body. */
export async function verifyStripeWebhook(rawBody, signatureHeader, webhookSecret, nowMs = Date.now(), live = false) {
  if (
    typeof rawBody !== "string" ||
    typeof webhookSecret !== "string" ||
    !/^whsec_[A-Za-z0-9_]{20,}$/.test(webhookSecret) ||
    !Number.isFinite(nowMs)
  ) return null;
  const parsedHeader = signatureParts(signatureHeader);
  if (!parsedHeader || Math.abs(Math.floor(nowMs / 1000) - parsedHeader.timestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    return null;
  }

  let key;
  try {
    key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(webhookSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
  } catch {
    return null;
  }

  const signedPayload = new TextEncoder().encode(`${parsedHeader.timestamp}.${rawBody}`);
  let valid = false;
  for (const signature of parsedHeader.signatures) {
    const supplied = hexToBytes(signature);
    if (!supplied) continue;
    try {
      valid = await crypto.subtle.verify("HMAC", key, supplied, signedPayload);
    } catch {
      valid = false;
    }
    if (valid) break;
  }
  if (!valid) return null;

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (
    !isPlainObject(event) ||
    typeof event.id !== "string" ||
    !/^evt_[A-Za-z0-9]+$/.test(event.id) ||
    typeof event.type !== "string" ||
    event.livemode !== live ||
    !isPlainObject(event.data) ||
    !isPlainObject(event.data.object)
  ) return null;
  return event;
}

export async function refundCancelledRide(env, { bookingId, paymentIntentId, refundCents }) {
  if (!uuid(bookingId) || typeof paymentIntentId !== "string" || !/^pi_[a-zA-Z0-9]+$/.test(paymentIntentId) ||
      !Number.isSafeInteger(refundCents) || refundCents < 1 || refundCents > 500_000) {
    throw new Error("Invalid ride refund.");
  }
  const refund = await stripeRequest(env, "/v1/refunds", {
    method: "POST",
    idempotencyKey: `steadlane-cancel-${bookingId}`,
    body: new URLSearchParams({ payment_intent: paymentIntentId, amount: String(refundCents) }),
  });
  if (!/^re_[A-Za-z0-9]+$/.test(refund.id) || refund.payment_intent !== paymentIntentId ||
      refund.amount !== refundCents || refund.currency !== "usd" ||
      !["pending", "succeeded"].includes(refund.status)) throw new Error("Unconfirmed ride refund.");
  return refund.id;
}

// One automatic-capture intent for the separate, rider-confirmed completion balance.
export async function extraTimeIntent(env, bookingId, amountCents, existingId) {
  if (!uuid(bookingId) || !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 99999999 ||
      (existingId !== null && !/^pi_[A-Za-z0-9]+$/.test(existingId))) throw new Error("Invalid extra time balance.");
  const result = existingId
    ? await stripeRequest(env, "/v1/payment_intents/" + existingId)
    : await stripeRequest(env, "/v1/payment_intents", {
        method: "POST",
        idempotencyKey: "steadlane-extra-time-v1-" + bookingId,
        body: new URLSearchParams({
          amount: String(amountCents), currency: "usd", capture_method: "automatic",
          "payment_method_types[]": "card",
          "metadata[steadlane_extra_time]": bookingId,
          description: "Steadlane extra travel time",
        }),
      });
  const intent = validatePaymentIntent(result, {
    expectedId: existingId, amountCents, live: liveRides(env), captureMethod: "automatic",
  });
  if (intent.metadata?.steadlane_extra_time !== bookingId) throw new Error("Incorrect ride.");
  return intent;
}

export async function adjustableDeadline(env, id, booking, attempt, amount) {
  const pi = await retrieveStripePaymentIntent(env, id, true);
  const card = pi.latest_charge?.payment_method_details?.card;
  if (pi.metadata?.steadlane_adjustable !== "v1" || pi.metadata.steadlane_booking_id !== booking ||
      pi.metadata.steadlane_payment_attempt_id !== attempt || pi.status !== "requires_capture" ||
      pi.amount !== amount || pi.amount_capturable !== amount ||
      card?.incremental_authorization?.status !== "available" || !Number.isSafeInteger(card.capture_before)) return null;
  return new Date(card.capture_before * 1000).toISOString();
}

// The settled amount comes exclusively from the locked terminal booking.
// A timeout is ambiguous. Re-read Stripe on retry before making another write.
export async function settleAuthorization(env, { booking, attempt, intent, base, target, completed }) {
  if (!uuid(booking) || !uuid(attempt) || !Number.isSafeInteger(base) || base < 1 || base > 500000 ||
      !Number.isSafeInteger(target) || target < 0 || (completed ? target < base : target > base)) {
    throw new Error("Invalid settlement amounts");
  }
  const verify = pi => {
    validateManualPaymentIntent(pi, intent, null, liveRides(env));
    if (pi.metadata?.steadlane_adjustable !== "v1" || pi.metadata.steadlane_booking_id !== booking ||
        pi.metadata.steadlane_payment_attempt_id !== attempt || ![base, target].includes(pi.amount)) {
      throw new Error("Authorization mismatch");
    }
    return pi;
  };
  let pi = verify(await retrieveStripePaymentIntent(env, intent));
  const send = async (action, params) => verify(await stripeRequest(env, "/v1/payment_intents/" + intent + "/" + action, {
    method: "POST", body: new URLSearchParams(params), idempotencyKey: "steadlane-final-" + action + "-" + attempt,
  }));
  if (pi.status === "requires_capture") {
    if (pi.amount_capturable !== pi.amount) throw new Error("Unexpected partial authorization");
    if (!target) pi = await send("cancel", {});
    else {
      if (target > base && target <= 500000 && pi.amount === base) {
        try {
          pi = await send("increment_authorization", { amount: String(target) });
          if (pi.status !== "requires_capture" || pi.amount !== target || pi.amount_capturable !== target) {
            throw new Error("Increase not confirmed");
          }
        } catch (error) {
          if (error.stripeCode !== "card_declined") throw error;
        }
      }
      pi = await send("capture", { amount_to_capture: String(Math.min(target, pi.amount)) });
    }
  }
  if (!["succeeded", "canceled"].includes(pi.status)) throw new Error("Settlement pending");
  return pi;
}
