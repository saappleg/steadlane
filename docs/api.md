# API foundation

The Worker exposes no usable booking API yet. `BOOKING_ENABLED` is explicitly `false` in the preview configuration, so API paths return `503` before processing a request. The preview must not be advertised as accepting rides.

## Implemented behind the launch gate

### `POST /api/quote`

Expected JSON fields: `pickup`, `destination`, `pickupTime` (ISO 8601 with timezone), and `passengers` (1–4). The client must send an `Idempotency-Key` header. The Worker calls a configured HTTPS route service, validates its distance and duration, calculates a fare using the server rate module, and stores a ten-minute quote snapshot in D1. No provider is configured, so this route cannot currently return a quote.

### `POST /api/bookings`

Expected JSON fields: `quoteId`, `name`, and `contact`, plus an `Idempotency-Key` header. The quote can be consumed once and only before it expires. The result is always `requested`; this endpoint does not accept or assign a driver.

**Do not enable this endpoint publicly.** The schema stores personal contact information, but customer authentication and ownership checks do not exist yet. Driver authentication, availability, assignment conflict prevention, customer read/cancel endpoints, and notifications are also missing.

## Shared request controls

- Exact same-origin `Origin` requirement for mutations.
- JSON-only requests with an 8 KiB streaming request-body limit.
- Explicit routing HTTPS and redirect checks, eight-second timeout, and 4 KiB response-body limit.
- D1 per-IP/per-minute limits: 10 quote attempts and 5 booking attempts. The IP address is hashed before it is stored.
- Hashed idempotency keys; a key reused for a different request receives `409`.
- `Cache-Control: no-store` and generic error responses for API results.

These controls are an initial safeguard, not a substitute for account-level abuse prevention, Turnstile, authorization, or operational monitoring.
