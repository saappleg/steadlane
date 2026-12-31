const PAYPAL_TIMEOUT_MS = 12_000;
const PAYPAL_API_HOSTS = new Set(["api-m.paypal.com", "api-m.sandbox.paypal.com"]);
const PAYPAL_APPROVAL_HOSTS = new Set([
  "paypal.com", "www.paypal.com", "sandbox.paypal.com", "www.sandbox.paypal.com",
  "venmo.com", "www.venmo.com",
]);
const PAYPAL_CERT_HOSTS = new Set([
  "api.paypal.com", "api-m.paypal.com", "api.sandbox.paypal.com", "api-m.sandbox.paypal.com",
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validPayPalId(value) {
  return typeof value === "string" && /^[A-Za-z0-9-]{6,40}$/.test(value);
}

function validUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function paypalBase(env) {
  const configured = typeof env?.PAYPAL_API_BASE === "string" ? env.PAYPAL_API_BASE.trim().replace(/\/+$/, "") : "";
  const base = configured || (env?.STRIPE_MODE === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
  let url;
  try { url = new URL(base); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password ||
    !PAYPAL_API_HOSTS.has(url.hostname) || !["", "/"].includes(url.pathname)) return null;
  return url.origin;
}

export function paypalConfigured(env) {
  const clientId = typeof env?.PAYPAL_CLIENT_ID === "string" ? env.PAYPAL_CLIENT_ID.trim() : "";
  const clientSecret = typeof env?.PAYPAL_CLIENT_SECRET === "string" ? env.PAYPAL_CLIENT_SECRET.trim() : "";
  return /^[A-Za-z0-9_-]{10,120}$/.test(clientId) &&
    /^[A-Za-z0-9_-]{10,200}$/.test(clientSecret) &&
    paypalBase(env) !== null;
}

export function venmoConfigured(env) {
  return paypalConfigured(env) && env?.PAYPAL_VENMO_ENABLED === "true";
}

// Direct transfers require the owner to verify receipt in Venmo.
export function venmoRecipient(env) {
  const recipient = typeof env?.VENMO_RECIPIENT === "string" ? env.VENMO_RECIPIENT.trim().replace(/^@/, "") : "";
  return /^[A-Za-z0-9][A-Za-z0-9_-]{3,28}[A-Za-z0-9]$/.test(recipient) ? recipient : null;
}

export function cashAppDetails(env) {
  let cashtag = typeof env?.CASH_APP_CASHTAG === "string" ? env.CASH_APP_CASHTAG.trim() : "";
  if (cashtag && !cashtag.startsWith("$")) cashtag = "$" + cashtag;
  if (!/^\$[A-Za-z][A-Za-z0-9_-]{1,20}$/.test(cashtag)) cashtag = null;
  let paymentLink = typeof env?.CASH_APP_PAYMENT_LINK === "string" ? env.CASH_APP_PAYMENT_LINK.trim() : "";
  if (paymentLink) {
    try {
      const url = new URL(paymentLink);
      if (url.protocol !== "https:" || url.username || url.password || paymentLink.length > 500) paymentLink = "";
    } catch {
      paymentLink = "";
    }
  }
  if (!cashtag && !paymentLink) return null;
  return { cashtag, paymentLink: paymentLink || null };
}

export function cashAppConfigured(env) {
  return cashAppDetails(env) !== null;
}

// Zelle transfers are confirmed by an owner after checking the receiving account.
export function zelleRecipient(env) {
  const recipient = typeof env?.ZELLE_RECIPIENT === "string" ? env.ZELLE_RECIPIENT.trim() : "";
  if (recipient.length > 254) return null;
  return /^(?:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\+?1?[2-9]\d{9})$/.test(recipient) ? recipient : null;
}

async function paypalAccessToken(env) {
  if (!paypalConfigured(env)) throw new Error("PayPal is not configured.");
  const base = paypalBase(env);
  let response;
  try {
    response = await fetch(`${base}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${env.PAYPAL_CLIENT_ID.trim()}:${env.PAYPAL_CLIENT_SECRET.trim()}`)}`,
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(PAYPAL_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new Error("PayPal could not be reached.");
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("PayPal returned an invalid response.");
  }
  if (
    !response.ok || !isPlainObject(payload) ||
    typeof payload.access_token !== "string" ||
    payload.access_token.length < 10 || payload.access_token.length > 4096
  ) {
    const error = new Error("PayPal authentication failed.");
    error.paypalDetail = `HTTP ${response.status}`;
    throw error;
  }
  return payload.access_token;
}

async function paypalRequest(env, path, { method = "GET", body, idempotencyKey } = {}) {
  const base = paypalBase(env);
  if (!base) throw new Error("PayPal is not configured.");
  if (typeof path !== "string" || !/^\/v[12]\/[A-Za-z0-9_./-]+$/.test(path) || path.includes("..")) {
    throw new Error("PayPal request path is invalid.");
  }
  const token = await paypalAccessToken(env);
  const headers = new Headers({
    authorization: `Bearer ${token}`,
    accept: "application/json",
    prefer: "return=representation",
  });
  if (body !== undefined) headers.set("content-type", "application/json");
  if (idempotencyKey) headers.set("PayPal-Request-Id", idempotencyKey);
  let response;
  try {
    response = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(PAYPAL_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new Error("PayPal could not be reached.");
  }
  if (response.status === 204) return null;
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok || (payload !== null && !isPlainObject(payload))) {
    const name = typeof payload?.name === "string" ? payload.name.slice(0, 80) : "";
    const message = typeof payload?.message === "string"
      ? payload.message.replace(/\s+/g, " ").trim().slice(0, 160)
      : "";
    const error = new Error("PayPal could not complete the payment request.");
    error.paypalDetail = [`HTTP ${response.status}`, name, message].filter(Boolean).join(" ");
    throw error;
  }
  return payload;
}

function validatePayPalUrls(returnUrl, cancelUrl) {
  const urls = [returnUrl, cancelUrl].map((value) => {
    let url;
    try { url = new URL(value); } catch { throw new Error("PayPal return addresses are invalid."); }
    const local = ["localhost", "127.0.0.1"].includes(url.hostname) && url.protocol === "http:";
    if ((url.protocol !== "https:" && !local) || url.username || url.password || value.length > 500) {
      throw new Error("PayPal return addresses are invalid.");
    }
    return url;
  });
  if (urls[0].origin !== urls[1].origin) throw new Error("PayPal return addresses are invalid.");
  return { returnUrl: urls[0].href, cancelUrl: urls[1].href };
}

function paypalApprovalUrl(order) {
  const links = Array.isArray(order?.links) ? order.links : [];
  const link = links.find((item) => isPlainObject(item) &&
    ["payer-action", "approve"].includes(item.rel) && typeof item.href === "string");
  if (!link) return null;
  let url;
  try { url = new URL(link.href); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || !PAYPAL_APPROVAL_HOSTS.has(url.hostname.toLowerCase())) {
    return null;
  }
  return url.href;
}

function extractPayPalAuthorization(order) {
  const units = Array.isArray(order?.purchase_units) ? order.purchase_units : [];
  for (const unit of units) {
    const authorizations = unit?.payments?.authorizations;
    if (!Array.isArray(authorizations) || authorizations.length === 0) continue;
    const authorization = authorizations[0];
    if (isPlainObject(authorization) && validPayPalId(authorization.id) &&
      ["CREATED", "PENDING", "CAPTURED"].includes(authorization.status)) {
      return authorization.id;
    }
  }
  return null;
}

function extractPayPalCapture(order) {
  const units = Array.isArray(order?.purchase_units) ? order.purchase_units : [];
  for (const unit of units) {
    const captures = unit?.payments?.captures;
    if (!Array.isArray(captures) || captures.length === 0) continue;
    const capture = captures[0];
    if (isPlainObject(capture) && validPayPalId(capture.id) &&
      ["COMPLETED", "PENDING"].includes(capture.status)) {
      return capture.id;
    }
  }
  return null;
}

/** Create a PayPal or Venmo Orders v2 order that pays the platform owner directly. */
export async function createPayPalOrder(env, { provider, purpose, referenceId, amountCents, returnUrl, cancelUrl, description }) {
  if (!["paypal", "venmo"].includes(provider) || !["ride", "wallet_topup"].includes(purpose)) {
    throw new Error("PayPal order details are invalid.");
  }
  if (!validUuid(referenceId) || !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 500_000) {
    throw new Error("PayPal order details are invalid.");
  }
  if (provider === "venmo" ? !venmoConfigured(env) : !paypalConfigured(env)) {
    throw new Error("PayPal is not configured.");
  }
  const urls = validatePayPalUrls(returnUrl, cancelUrl);
  const label = typeof description === "string" && description.trim()
    ? description.trim().slice(0, 127)
    : "Steadlane payment";
  const body = {
    intent: purpose === "ride" ? "AUTHORIZE" : "CAPTURE",
    purchase_units: [{
      reference_id: referenceId,
      custom_id: referenceId,
      description: label,
      amount: { currency_code: "USD", value: (amountCents / 100).toFixed(2) },
    }],
    payment_source: {
      [provider]: {
        experience_context: {
          return_url: urls.returnUrl,
          cancel_url: urls.cancelUrl,
          user_action: "PAY_NOW",
          shipping_preference: "NO_SHIPPING",
        },
      },
    },
  };
  const order = await paypalRequest(env, "/v2/checkout/orders", {
    method: "POST",
    body,
    idempotencyKey: `steadlane-${purpose}-${referenceId}`,
  });
  if (!isPlainObject(order) || !validPayPalId(order.id) ||
    !["CREATED", "SAVED", "PAYER_ACTION_REQUIRED", "APPROVED", "COMPLETED"].includes(order.status)) {
    throw new Error("PayPal returned an invalid order.");
  }
  const approvalUrl = paypalApprovalUrl(order);
  if (!approvalUrl) throw new Error("PayPal did not return an approval link.");
  return { orderId: order.id, status: order.status, approvalUrl };
}

export async function getPayPalOrder(env, orderId) {
  if (!validPayPalId(orderId)) throw new Error("PayPal order ID is invalid.");
  const order = await paypalRequest(env, `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
  if (!isPlainObject(order) || order.id !== orderId ||
    !["CREATED", "SAVED", "PAYER_ACTION_REQUIRED", "APPROVED", "COMPLETED", "VOIDED"].includes(order.status)) {
    throw new Error("PayPal returned an invalid order.");
  }
  return {
    orderId: order.id,
    status: order.status,
    authorizationId: extractPayPalAuthorization(order),
    captureId: extractPayPalCapture(order),
  };
}

export async function authorizePayPalOrder(env, orderId) {
  if (!validPayPalId(orderId)) throw new Error("PayPal order ID is invalid.");
  const order = await paypalRequest(env, `/v2/checkout/orders/${encodeURIComponent(orderId)}/authorize`, {
    method: "POST",
    body: {},
    idempotencyKey: `steadlane-authorize-${orderId}`,
  });
  if (!isPlainObject(order) || order.id !== orderId || order.status !== "COMPLETED") {
    throw new Error("PayPal did not confirm the authorization.");
  }
  const authorizationId = extractPayPalAuthorization(order);
  if (!authorizationId) throw new Error("PayPal did not return an authorization.");
  return { orderId, authorizationId, status: order.status };
}

export async function capturePayPalOrder(env, orderId) {
  if (!validPayPalId(orderId)) throw new Error("PayPal order ID is invalid.");
  const order = await paypalRequest(env, `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: "POST",
    body: {},
    idempotencyKey: `steadlane-capture-order-${orderId}`,
  });
  if (!isPlainObject(order) || order.id !== orderId || order.status !== "COMPLETED") {
    throw new Error("PayPal did not confirm the capture.");
  }
  const captureId = extractPayPalCapture(order);
  if (!captureId) throw new Error("PayPal did not return a capture.");
  return { orderId, captureId, status: order.status };
}

export async function capturePayPalAuthorization(env, { authorizationId, amountCents, finalCapture = true }) {
  if (!validPayPalId(authorizationId) || !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 500_000) {
    throw new Error("PayPal capture details are invalid.");
  }
  const capture = await paypalRequest(env, `/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/capture`, {
    method: "POST",
    body: {
      amount: { currency_code: "USD", value: (amountCents / 100).toFixed(2) },
      final_capture: finalCapture !== false,
    },
    idempotencyKey: `steadlane-auth-capture-${authorizationId}-${amountCents}`,
  });
  if (!isPlainObject(capture) || !validPayPalId(capture.id) || !["COMPLETED", "PENDING"].includes(capture.status)) {
    throw new Error("PayPal did not confirm the capture.");
  }
  if (isPlainObject(capture.amount)) {
    const value = Number(capture.amount.value);
    if (capture.amount.currency_code !== "USD" || !Number.isFinite(value) ||
      Math.round(value * 100) !== amountCents) {
      throw new Error("PayPal returned an unexpected capture amount.");
    }
  }
  return { captureId: capture.id, status: capture.status };
}

export async function voidPayPalAuthorization(env, authorizationId) {
  if (!validPayPalId(authorizationId)) throw new Error("PayPal authorization ID is invalid.");
  const result = await paypalRequest(env, `/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/void`, {
    method: "POST",
    body: {},
    idempotencyKey: `steadlane-void-${authorizationId}`,
  });
  if (result !== null && (!isPlainObject(result) || (result.status && result.status !== "VOIDED"))) {
    throw new Error("PayPal did not confirm the authorization release.");
  }
  return { voided: true };
}

/** Verify a PayPal webhook through the REST verification endpoint. */
export async function verifyPayPalWebhook(env, headers, rawBody) {
  if (!paypalConfigured(env)) throw new Error("PayPal is not configured.");
  const webhookId = typeof env.PAYPAL_WEBHOOK_ID === "string" ? env.PAYPAL_WEBHOOK_ID.trim() : "";
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(webhookId)) throw new Error("PayPal webhook is not configured.");
  if (typeof rawBody !== "string" || rawBody.length > 1_000_000) throw new Error("PayPal webhook is invalid.");
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    throw new Error("PayPal webhook is invalid.");
  }
  if (!isPlainObject(event) || typeof event.id !== "string" || event.id.length < 4 || event.id.length > 160 ||
    typeof event.event_type !== "string" || event.event_type.length < 2 || event.event_type.length > 80 ||
    !isPlainObject(event.resource)) {
    throw new Error("PayPal webhook is invalid.");
  }
  const requestHeaders = headers instanceof Headers ? headers : new Headers(headers);
  const transmissionId = requestHeaders.get("paypal-transmission-id") || "";
  const transmissionTime = requestHeaders.get("paypal-transmission-time") || "";
  const authAlgo = requestHeaders.get("paypal-auth-algo") || "";
  const transmissionSig = requestHeaders.get("paypal-transmission-sig") || "";
  const certUrl = requestHeaders.get("paypal-cert-url") || "";
  let cert;
  try {
    cert = new URL(certUrl);
  } catch {
    throw new Error("PayPal webhook certificate is invalid.");
  }
  if (!transmissionId || !transmissionTime || !authAlgo || !transmissionSig ||
    cert.protocol !== "https:" || cert.username || cert.password ||
    !PAYPAL_CERT_HOSTS.has(cert.hostname.toLowerCase()) ||
    !cert.pathname.startsWith("/v1/notifications/certs/") || certUrl.length > 500) {
    throw new Error("PayPal webhook headers are invalid.");
  }
  const result = await paypalRequest(env, "/v1/notifications/verify-webhook-signature", {
    method: "POST",
    body: {
      auth_algo: authAlgo,
      cert_url: certUrl,
      transmission_id: transmissionId,
      transmission_sig: transmissionSig,
      transmission_time: transmissionTime,
      webhook_id: webhookId,
      webhook_event: event,
    },
  });
  if (!isPlainObject(result) || result.verification_status !== "SUCCESS") {
    throw new Error("PayPal webhook could not be verified.");
  }
  return event;
}
