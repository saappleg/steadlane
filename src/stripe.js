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

async function stripeRequest(env, path, { method = "GET", body, idempotencyKey } = {}) {
  const secretKey = requireStripeSecret(env);
  const allowedLivePath = /^\/v1\/(payment_intents(?:\/pi_[A-Za-z0-9]+(?:\/(capture|cancel))?)?|refunds|customers(?:\/cus_[A-Za-z0-9]+)?|setup_intents(?:\/seti_[A-Za-z0-9]+)?|payment_methods\/pm_[A-Za-z0-9]+(?:\/attach)?)$/.test(path) ||
    /^\/v1\/payment_intents\/pi_[A-Za-z0-9]+\?expand\[\]=latest_charge\.balance_transaction$/.test(path);
  if (liveRides(env) && !allowedLivePath) {
    throw new Error("Only ride payments are enabled for solo service.");
  }
  const url = new URL(path, STRIPE_API_ORIGIN);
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

/** Add rider evidence fields that help Stripe Radar and dispute deflection match a payment. */
function appendRiderEvidence(body, { accountId = null, receiptEmail = null, riderIp = null }) {
  const safeEmail = typeof receiptEmail === "string" ? receiptEmail.trim() : "";
  const validEmail = safeEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail);
  if (validEmail) {
    body.set("receipt_email", safeEmail);
    body.set("metadata[steadlane_rider_email]", safeEmail);
  }
  const safeIp = typeof riderIp === "string" ? riderIp.trim() : "";
  if (safeIp && /^[0-9A-Fa-f:.]{2,64}$/.test(safeIp)) {
    body.set("metadata[steadlane_rider_ip]", safeIp);
  }
  if (uuid(accountId)) body.set("metadata[steadlane_user_id]", accountId);
  return validEmail;
}

/** Create a card-only manual authorization for an in-app ride payment sheet. */
export async function createStripeRidePaymentIntent(env, {
  paymentAttemptId, bookingId, amountCents, receiptEmail = null,
  accountId = null, riderIp = null, description = null, pickupAt = null, savedCard = null,
}) {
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
    statement_descriptor_suffix: "RIDE",
  });
  if (savedCard) {
    if (!/^cus_[A-Za-z0-9]+$/.test(savedCard.customerId) || !/^pm_[A-Za-z0-9]+$/.test(savedCard.paymentMethodId)) {
      throw new Error("Saved card details are invalid.");
    }
    body.delete("automatic_payment_methods[enabled]");
    body.delete("automatic_payment_methods[allow_redirects]");
    body.set("payment_method_types[0]", "card");
    body.set("customer", savedCard.customerId);
    body.set("payment_method", savedCard.paymentMethodId);
  }
  const safeDescription = typeof description === "string" ? description.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (safeDescription) body.set("description", safeDescription);
  if (typeof pickupAt === "string" && Number.isFinite(Date.parse(pickupAt))) {
    body.set("metadata[steadlane_pickup_at]", new Date(pickupAt).toISOString());
  }
  appendRiderEvidence(body, { accountId, receiptEmail, riderIp });
  const paymentIntent = validatePaymentIntent(await stripeRequest(env, "/v1/payment_intents", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-ride-${paymentAttemptId}`,
  }), { amountCents, live: liveRides(env), captureMethod: "manual" });
  if (savedCard && (paymentIntent.customer !== savedCard.customerId ||
    paymentIntent.payment_method !== savedCard.paymentMethodId ||
    !["requires_confirmation"].includes(paymentIntent.status))) {
    throw new Error("Stripe did not confirm the selected saved card.");
  }
  return {
    ...(savedCard ? { status: paymentIntent.status, savedPaymentMethodSelected: true } : {}),
    paymentIntentId: paymentIntent.id,
    clientSecret: paymentIntent.client_secret,
    amountCents,
    currency: "usd",
  };
}

/** Retrieve an existing manual authorization for PaymentSheet reuse. */
export async function retrieveStripeRidePaymentIntent(env, paymentIntentId, amountCents, savedCard = null) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) || !Number.isSafeInteger(amountCents)) {
    throw new Error("Ride payment details are invalid.");
  }
  const paymentIntent = await stripeRequest(env, `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`);
  const validated = validatePaymentIntent(paymentIntent, {
    expectedId: paymentIntentId,
    amountCents,
    live: liveRides(env), captureMethod: "manual",
  });
  if (savedCard && (validated.customer !== savedCard.customerId ||
    validated.payment_method !== savedCard.paymentMethodId ||
    !["requires_confirmation", "requires_action", "requires_capture"].includes(validated.status))) {
    throw new Error("The existing authorization does not match the selected card.");
  }
  if (!["requires_payment_method", "requires_confirmation", "requires_action", "requires_capture"].includes(validated.status)) {
    throw new Error("The saved ride payment is no longer available for confirmation.");
  }
  return {
    ...(savedCard ? { status: validated.status, savedPaymentMethodSelected: true } : {}),
    paymentIntentId: validated.id,
    clientSecret: validated.client_secret,
    amountCents,
    currency: "usd",
  };
}

/** Confirm only after the intent is recorded in the booking ledger. */
export async function confirmSavedStripeRidePayment(env, { paymentIntentId, amountCents, savedCard }) {
  if (!/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) ||
    !/^cus_[A-Za-z0-9]+$/.test(savedCard?.customerId) ||
    !/^pm_[A-Za-z0-9]+$/.test(savedCard?.paymentMethodId) ||
    !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 500000) {
    throw new Error("Saved ride payment details are invalid.");
  }
  const intent = validatePaymentIntent(await stripeRequest(env, `/v1/payment_intents/${paymentIntentId}/confirm`, {
    method: "POST", body: new URLSearchParams({ use_stripe_sdk: "true" }),
    idempotencyKey: `steadlane-confirm-${paymentIntentId}`,
  }), { expectedId: paymentIntentId, amountCents, live: liveRides(env), captureMethod: "manual" });
  if (intent.customer !== savedCard.customerId || intent.payment_method !== savedCard.paymentMethodId ||
    !["requires_action", "requires_capture"].includes(intent.status)) {
    throw new Error("Stripe did not confirm the selected saved card.");
  }
  return { paymentIntentId: intent.id, clientSecret: intent.client_secret, amountCents, currency: "usd",
    status: intent.status, savedPaymentMethodSelected: true };
}

/** Create a card-only automatically captured post-ride tip intent. */
export async function createStripeTipPaymentIntent(env, {
  tipId, paymentAttemptId, bookingId, amountCents, receiptEmail = null, accountId = null, riderIp = null,
}) {
  if (!uuid(tipId) || !uuid(paymentAttemptId) || !uuid(bookingId) || !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 10_000) {
    throw new Error("Tip payment details are invalid.");
  }
  const body = new URLSearchParams({
    amount: String(amountCents),
    currency: "usd",
    "automatic_payment_methods[enabled]": "true",
    "automatic_payment_methods[allow_redirects]": "never",
    capture_method: "automatic",
    description: "Steadlane driver tip",
    "metadata[steadlane_tip_id]": tipId,
    "metadata[steadlane_tip_attempt_id]": paymentAttemptId,
    "metadata[steadlane_booking_id]": bookingId,
  });
  appendRiderEvidence(body, { accountId, receiptEmail, riderIp });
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
export async function retrieveStripePaymentIntent(env, paymentIntentId) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId)) {
    throw new Error("Payment intent ID is invalid.");
  }
  return validateManualPaymentIntent(
    await stripeRequest(env, `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`),
    paymentIntentId, null, liveRides(env),
  );
}

/** Read the actual Stripe processing fee for a captured ride charge. */
export async function retrieveStripePaymentIntentFee(env, { paymentIntentId, amountCents }) {
  if (
    typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) ||
    !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 500_000
  ) {
    throw new Error("Payment fee details are invalid.");
  }
  const live = liveRides(env);
  const paymentIntent = await stripeRequest(
    env,
    `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge.balance_transaction`,
  );
  if (
    !isPlainObject(paymentIntent) ||
    paymentIntent.id !== paymentIntentId ||
    paymentIntent.livemode !== live ||
    paymentIntent.currency !== "usd" ||
    paymentIntent.capture_method !== "manual" ||
    paymentIntent.status !== "succeeded" ||
    paymentIntent.amount !== amountCents ||
    paymentIntent.amount_received !== amountCents
  ) {
    throw new Error("Stripe returned a payment outside the expected captured ride charge.");
  }
  const charge = paymentIntent.latest_charge;
  if (
    !isPlainObject(charge) ||
    typeof charge.id !== "string" || !/^ch_[A-Za-z0-9]+$/.test(charge.id) ||
    charge.livemode !== live ||
    charge.currency !== "usd" ||
    charge.payment_intent !== paymentIntentId ||
    charge.amount !== amountCents ||
    charge.amount_captured !== amountCents ||
    charge.captured !== true ||
    charge.paid !== true ||
    charge.status !== "succeeded"
  ) {
    throw new Error("Stripe returned an unexpected ride charge.");
  }
  const balance = charge.balance_transaction;
  if (
    !isPlainObject(balance) ||
    balance.currency !== "usd" ||
    !Number.isSafeInteger(balance.fee) ||
    balance.fee < 0 ||
    balance.fee > amountCents
  ) {
    throw new Error("Stripe did not return a valid processing fee.");
  }
  return { chargeId: charge.id, stripeFeeCents: balance.fee };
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

/** Create a Stripe customer that owns saved backup cards for one rider. */
export async function createStripeCustomer(env, { userId, email = null }) {
  if (!uuid(userId)) throw new Error("Customer details are invalid.");
  const body = new URLSearchParams({
    "metadata[steadlane_user_id]": userId,
    description: "Steadlane rider backup payment profile",
  });
  const safeEmail = typeof email === "string" ? email.trim() : "";
  if (safeEmail && safeEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
    body.set("email", safeEmail);
  }
  const customer = await stripeRequest(env, "/v1/customers", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-customer-${userId}`,
  });
  if (
    !isPlainObject(customer) || typeof customer.id !== "string" || !/^cus_[A-Za-z0-9]+$/.test(customer.id) ||
    customer.livemode !== liveRides(env) || customer.metadata?.steadlane_user_id !== userId
  ) throw new Error("Stripe returned an invalid customer.");
  return { customerId: customer.id };
}

/** Create an off-session SetupIntent that saves one verified backup card. */
export async function createStripeBackupSetupIntent(env, { customerId, userId }) {
  if (typeof customerId !== "string" || !/^cus_[A-Za-z0-9]+$/.test(customerId) || !uuid(userId)) {
    throw new Error("Backup card setup details are invalid.");
  }
  const body = new URLSearchParams({
    customer: customerId,
    usage: "off_session",
    "payment_method_types[0]": "card",
    "metadata[steadlane_user_id]": userId,
    "metadata[steadlane_purpose]": "cash_backup",
  });
  const setupIntent = await stripeRequest(env, "/v1/setup_intents", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-setup-intent-${userId}-${Date.now()}`,
  });
  if (
    !isPlainObject(setupIntent) || typeof setupIntent.id !== "string" || !/^seti_[A-Za-z0-9]+$/.test(setupIntent.id) ||
    setupIntent.livemode !== liveRides(env) || setupIntent.customer !== customerId ||
    typeof setupIntent.client_secret !== "string" || !setupIntent.client_secret.startsWith(`${setupIntent.id}_secret_`) ||
    !["requires_payment_method", "requires_confirmation", "requires_action"].includes(setupIntent.status)
  ) throw new Error("Stripe returned an invalid backup card setup.");
  return {
    setupIntentId: setupIntent.id,
    clientSecret: setupIntent.client_secret,
    status: setupIntent.status,
    customerId,
  };
}

/** Read a SetupIntent to verify that the saved card setup succeeded. */
export async function retrieveStripeSetupIntent(env, setupIntentId) {
  if (typeof setupIntentId !== "string" || !/^seti_[A-Za-z0-9]+$/.test(setupIntentId)) {
    throw new Error("Backup card setup ID is invalid.");
  }
  const setupIntent = await stripeRequest(env, `/v1/setup_intents/${encodeURIComponent(setupIntentId)}`);
  if (
    !isPlainObject(setupIntent) || setupIntent.id !== setupIntentId || setupIntent.livemode !== liveRides(env) ||
    !["requires_payment_method", "requires_confirmation", "requires_action", "processing", "canceled", "succeeded"].includes(setupIntent.status) ||
    !(setupIntent.customer === null || setupIntent.customer === undefined || (typeof setupIntent.customer === "string" && /^cus_[A-Za-z0-9]+$/.test(setupIntent.customer))) ||
    !(setupIntent.payment_method === null || setupIntent.payment_method === undefined || (typeof setupIntent.payment_method === "string" && /^pm_[A-Za-z0-9]+$/.test(setupIntent.payment_method)))
  ) throw new Error("Stripe returned an invalid backup card setup status.");
  return {
    setupIntentId: setupIntent.id,
    customerId: setupIntent.customer || null,
    paymentMethodId: setupIntent.payment_method || null,
    status: setupIntent.status,
  };
}

/** Read card display details for a verified Stripe PaymentMethod. */
export async function retrieveStripePaymentMethod(env, paymentMethodId) {
  if (typeof paymentMethodId !== "string" || !/^pm_[A-Za-z0-9]+$/.test(paymentMethodId)) {
    throw new Error("Payment method ID is invalid.");
  }
  const method = await stripeRequest(env, `/v1/payment_methods/${encodeURIComponent(paymentMethodId)}`);
  if (!isPlainObject(method) || method.id !== paymentMethodId || method.livemode !== liveRides(env) || method.type !== "card" || !isPlainObject(method.card)) {
    throw new Error("Stripe returned an invalid card payment method.");
  }
  const card = method.card;
  const brand = typeof card.brand === "string" ? card.brand.toLowerCase() : "";
  const funding = ["credit", "debit", "prepaid", "unknown"].includes(card.funding) ? card.funding : "unknown";
  if (!/^[a-z0-9_]{2,32}$/.test(brand) || typeof card.last4 !== "string" || !/^[0-9]{4}$/.test(card.last4) ||
    !Number.isInteger(card.exp_month) || card.exp_month < 1 || card.exp_month > 12 ||
    !Number.isInteger(card.exp_year) || card.exp_year < 2024 || card.exp_year > 2100) {
    throw new Error("Stripe returned invalid card details.");
  }
  return {
    paymentMethodId,
    brand,
    last4: card.last4,
    expMonth: card.exp_month,
    expYear: card.exp_year,
    funding,
  };
}

/** Create an automatically captured PaymentIntent for a wallet top-up. */
export async function createStripeWalletTopupIntent(env, { topupId, userId, amountCents, receiptEmail = null }) {
  if (!uuid(topupId) || !uuid(userId) || ![2500, 5000, 10000].includes(amountCents)) {
    throw new Error("Wallet top-up details are invalid.");
  }
  const body = new URLSearchParams({
    amount: String(amountCents),
    currency: "usd",
    "automatic_payment_methods[enabled]": "true",
    "automatic_payment_methods[allow_redirects]": "never",
    capture_method: "automatic",
    description: "Steadlane Wallet top-up",
    "metadata[steadlane_wallet_topup_id]": topupId,
    "metadata[steadlane_user_id]": userId,
  });
  appendRiderEvidence(body, { accountId: userId, receiptEmail });
  const paymentIntent = validatePaymentIntent(await stripeRequest(env, "/v1/payment_intents", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-wallet-topup-${topupId}`,
  }), { amountCents, live: liveRides(env), captureMethod: "automatic" });
  if (paymentIntent.metadata?.steadlane_wallet_topup_id !== topupId) {
    throw new Error("Stripe returned an unexpected wallet top-up.");
  }
  return {
    paymentIntentId: paymentIntent.id,
    clientSecret: paymentIntent.client_secret,
    amountCents,
    currency: "usd",
  };
}

/** Read and validate a wallet top-up PaymentIntent after the browser confirms it. */
export async function retrieveStripeWalletTopupIntent(env, paymentIntentId, amountCents) {
  if (typeof paymentIntentId !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntentId) ||
    ![2500, 5000, 10000].includes(amountCents)) {
    throw new Error("Wallet top-up intent details are invalid.");
  }
  const intent = await stripeRequest(env, `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`);
  if (!isPlainObject(intent) || intent.id !== paymentIntentId || intent.livemode !== liveRides(env) ||
    intent.currency !== "usd" || intent.capture_method !== "automatic" || intent.amount !== amountCents) {
    throw new Error("Stripe returned an unexpected wallet top-up.");
  }
  return {
    paymentIntentId,
    status: typeof intent.status === "string" ? intent.status : "unknown",
    amountReceived: Number.isSafeInteger(intent.amount_received) ? intent.amount_received : 0,
  };
}

/** Charge a saved backup card off-session for a late cash cancellation fee. */
export async function chargeStripeBackupPaymentMethod(env, { chargeId, customerId, paymentMethodId, amountCents, bookingId }) {
  if (!uuid(chargeId) || !uuid(bookingId) ||
    typeof customerId !== "string" || !/^cus_[A-Za-z0-9]+$/.test(customerId) ||
    typeof paymentMethodId !== "string" || !/^pm_[A-Za-z0-9]+$/.test(paymentMethodId) ||
    !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 250_000) {
    throw new Error("Backup card charge details are invalid.");
  }
  const body = new URLSearchParams({
    amount: String(amountCents),
    currency: "usd",
    customer: customerId,
    payment_method: paymentMethodId,
    off_session: "true",
    confirm: "true",
    capture_method: "automatic",
    "payment_method_types[0]": "card",
    description: "Steadlane late cancellation fee",
    "metadata[steadlane_cancellation_charge_id]": chargeId,
    "metadata[steadlane_booking_id]": bookingId,
  });
  const paymentIntent = await stripeRequest(env, "/v1/payment_intents", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-cancel-charge-${chargeId}-${amountCents}`,
  });
  if (
    !isPlainObject(paymentIntent) || typeof paymentIntent.id !== "string" || !/^pi_[A-Za-z0-9]+$/.test(paymentIntent.id) ||
    paymentIntent.livemode !== liveRides(env) || paymentIntent.currency !== "usd" ||
    paymentIntent.amount !== amountCents || paymentIntent.capture_method !== "automatic" ||
    !["succeeded", "processing"].includes(paymentIntent.status)
  ) throw new Error("Stripe did not confirm the backup card charge.");
  return { paymentIntentId: paymentIntent.id, status: paymentIntent.status };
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
