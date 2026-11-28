import { calculateFare } from '../public/src/pricing.js';

const MAX_BODY_BYTES = 8 * 1024;
const MAX_QUOTE_AGE_MS = 10 * 60 * 1000;
const MAX_PICKUP_HORIZON_MS = 90 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

function validText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

function isValidIdempotencyKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9._~-]{8,128}$/.test(value);
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function parsePickupTime(value, now) {
  if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed <= now || parsed > now + MAX_PICKUP_HORIZON_MS) return null;
  return parsed;
}

async function readJson(request) {
  const contentLength = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) return { error: json({ error: 'Request too large' }, 413) };
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return { error: json({ error: 'JSON required' }, 415) };
  }

  const reader = request.body?.getReader();
  if (!reader) return { error: json({ error: 'Invalid JSON' }, 400) };
  const chunks = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > MAX_BODY_BYTES) {
      await reader.cancel();
      return { error: json({ error: 'Request too large' }, 413) };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let raw;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { error: json({ error: 'Invalid JSON' }, 400) };
  }
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: json({ error: 'Invalid request' }, 400) };
    return { body };
  } catch {
    return { error: json({ error: 'Invalid JSON' }, 400) };
  }
}

async function rateLimit(request, env, endpoint, now) {
  // Cloudflare overwrites this header at the edge. Hash it before storage so
  // raw network addresses are not retained in the database.
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = await sha256(`${endpoint}:${clientIp}`);
  const limit = endpoint === 'quote' ? 10 : 5;
  const windowStart = Math.floor(now / 60_000) * 60_000;
  await env.DB.prepare(`
    INSERT INTO rate_limits (key_hash, window_start, request_count)
    VALUES (?, ?, 1)
    ON CONFLICT(key_hash) DO UPDATE SET
      request_count = CASE WHEN rate_limits.window_start = excluded.window_start
        THEN rate_limits.request_count + 1 ELSE 1 END,
      window_start = excluded.window_start
  `).bind(key, windowStart).run();
  const row = await env.DB.prepare('SELECT request_count FROM rate_limits WHERE key_hash = ?').bind(key).first();
  return row?.request_count <= limit;
}

function validateRoute(route) {
  return route && Number.isFinite(route.distanceMiles) && route.distanceMiles > 0 && route.distanceMiles <= 300
    && Number.isFinite(route.durationMinutes) && route.durationMinutes > 0 && route.durationMinutes <= 720;
}

async function requestRoute(env, pickup, destination) {
  let endpoint;
  try {
    endpoint = new URL(env.ROUTING_URL);
  } catch {
    throw new Error('Routing is not configured');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || !env.ROUTING_TOKEN) {
    throw new Error('Routing is not configured');
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: `Bearer ${env.ROUTING_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pickup, destination }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Routing provider failed');
  const declaredLength = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(declaredLength) && declaredLength > 4096) throw new Error('Routing provider response is too large');
  const responseText = await response.text();
  if (encoder.encode(responseText).byteLength > 4096) throw new Error('Routing provider response is too large');
  let route;
  try {
    route = JSON.parse(responseText);
  } catch {
    throw new Error('Routing provider response is invalid');
  }
  if (!validateRoute(route)) throw new Error('Routing provider returned an invalid route');
  return route;
}

async function createQuote(request, env, body, now) {
  const pickupTime = parsePickupTime(body.pickupTime, now);
  if (!validText(body.pickup, 200) || !validText(body.destination, 200)
    || body.pickup.trim().toLocaleLowerCase() === body.destination.trim().toLocaleLowerCase()
    || !Number.isInteger(body.passengers) || body.passengers < 1 || body.passengers > 4 || pickupTime === null) {
    return json({ error: 'Invalid trip' }, 400);
  }

  const idempotencyKey = request.headers.get('Idempotency-Key');
  if (!isValidIdempotencyKey(idempotencyKey)) return json({ error: 'A valid Idempotency-Key is required' }, 400);
  const requestHash = await sha256(JSON.stringify({
    pickup: body.pickup.trim(), destination: body.destination.trim(), pickupTime,
    passengers: body.passengers,
  }));
  const idempotencyHash = await sha256(idempotencyKey);
  const prior = await env.DB.prepare('SELECT id, expires_at, distance_miles, duration_minutes, fare_cents, request_hash FROM quotes WHERE idempotency_hash = ?')
    .bind(idempotencyHash).first();
  if (prior) {
    if (prior.request_hash !== requestHash) return json({ error: 'Idempotency key was already used for a different request' }, 409);
    return json({ id: prior.id, expiresAt: prior.expires_at, fareCents: prior.fare_cents,
      distanceMiles: prior.distance_miles, durationMinutes: prior.duration_minutes }, 200);
  }

  let route;
  try {
    route = await requestRoute(env, body.pickup.trim(), body.destination.trim());
  } catch {
    return json({ error: 'Routing is temporarily unavailable' }, 503);
  }

  const id = crypto.randomUUID();
  const expiresAt = now + MAX_QUOTE_AGE_MS;
  const fareCents = Math.round(calculateFare(route) * 100);
  const insert = await env.DB.prepare(`
    INSERT OR IGNORE INTO quotes
      (id, pickup, destination, pickup_time, passengers, distance_miles, duration_minutes,
       fare_cents, expires_at, idempotency_hash, request_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, body.pickup.trim(), body.destination.trim(), new Date(pickupTime).toISOString(),
    body.passengers, route.distanceMiles, route.durationMinutes, fareCents, expiresAt,
    idempotencyHash, requestHash).run();

  if (insert.meta.changes !== 1) {
    const winner = await env.DB.prepare('SELECT id, expires_at, distance_miles, duration_minutes, fare_cents, request_hash FROM quotes WHERE idempotency_hash = ?')
      .bind(idempotencyHash).first();
    if (!winner || winner.request_hash !== requestHash) return json({ error: 'Could not create quote' }, 503);
    return json({ id: winner.id, expiresAt: winner.expires_at, fareCents: winner.fare_cents,
      distanceMiles: winner.distance_miles, durationMinutes: winner.duration_minutes }, 200);
  }
  return json({ id, expiresAt, fareCents, distanceMiles: route.distanceMiles, durationMinutes: route.durationMinutes }, 201);
}

async function createBooking(request, env, body, now) {
  const idempotencyKey = request.headers.get('Idempotency-Key');
  if (!validText(body.quoteId, 36) || !validText(body.name, 100) || !validText(body.contact, 150)) {
    return json({ error: 'Invalid booking' }, 400);
  }
  if (!isValidIdempotencyKey(idempotencyKey)) return json({ error: 'A valid Idempotency-Key is required' }, 400);

  const idempotencyHash = await sha256(idempotencyKey);
  const requestHash = await sha256(JSON.stringify({ quoteId: body.quoteId, name: body.name.trim(), contact: body.contact.trim() }));
  const prior = await env.DB.prepare('SELECT id, status, request_hash FROM bookings WHERE idempotency_hash = ?')
    .bind(idempotencyHash).first();
  if (prior) {
    if (prior.request_hash !== requestHash) return json({ error: 'Idempotency key was already used for a different request' }, 409);
    return json({ id: prior.id, status: prior.status }, 200);
  }

  const id = crypto.randomUUID();
  const result = await env.DB.prepare(`
    INSERT OR IGNORE INTO bookings (id, quote_id, customer_name, contact, status, created_at, idempotency_hash, request_hash)
    SELECT ?, q.id, ?, ?, 'requested', ?, ?, ? FROM quotes q
    WHERE q.id = ? AND q.expires_at > ? AND q.pickup_time > ?
  `).bind(id, body.name.trim(), body.contact.trim(), now, idempotencyHash, requestHash,
    body.quoteId, now, new Date(now).toISOString()).run();
  if (result.meta.changes === 1) return json({ id, status: 'requested' }, 201);

  const winner = await env.DB.prepare('SELECT id, status, request_hash FROM bookings WHERE idempotency_hash = ?')
    .bind(idempotencyHash).first();
  if (winner) {
    if (winner.request_hash !== requestHash) return json({ error: 'Idempotency key was already used for a different request' }, 409);
    return json({ id: winner.id, status: winner.status }, 200);
  }
  return json({ error: 'Quote expired or already used' }, 409);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    // This remains a hard launch gate. Authentication, customer ownership,
    // notifications and a verified routing provider must be added before use.
    if (env.BOOKING_ENABLED !== 'true') return json({ error: 'Booking service not enabled' }, 503);
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'Invalid origin' }, 403);
    if (url.pathname !== '/api/quote' && url.pathname !== '/api/bookings') return json({ error: 'Not found' }, 404);

    const { error, body } = await readJson(request);
    if (error) return error;
    const now = Date.now();
    try {
      const endpoint = url.pathname === '/api/quote' ? 'quote' : 'booking';
      if (!(await rateLimit(request, env, endpoint, now))) return json({ error: 'Too many requests' }, 429);
      if (endpoint === 'quote') return await createQuote(request, env, body, now);
      return await createBooking(request, env, body, now);
    } catch {
      return json({ error: 'Service temporarily unavailable' }, 503);
    }
  },
};
