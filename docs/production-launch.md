# Production launch gates

Steadlane is a development preview. It is not ready to accept real passengers or payments. The Worker returns `503` for every API route unless `BOOKING_ENABLED=true`; keep that value unset in preview and production until every gate below is satisfied and the owner approves launch.

## Foundation implemented

- Worker API paths are separated from the static asset handler. Wrangler serves only `public/`, never the repository root.
- Quote prices are recalculated by the Worker from a route provider response; browser-supplied distance and fare values are not accepted by the API.
- API requests have an 8 KiB body limit, exact same-origin check, HTTPS-only configured routing URL, redirect rejection, response bounds, and generic client errors.
- D1 stores quote snapshots and unique quote consumption. Hashed idempotency keys make safe retries return the first result; reusing a key for a different payload returns `409`.
- D1 enforces per-IP, per-minute request limits (10 quote attempts and 5 booking attempts) and stores only a hash of the edge-provided IP address.
- Booking requests remain `requested`; this API never reports driver acceptance.

These controls do not replace identity or ownership checks. The booking endpoint currently accepts a name and contact value without a verified account. Do not set `BOOKING_ENABLED=true` until customer and driver authentication, authorization, privacy controls, and operational workflows are implemented and verified.

## Required before staging booking tests

1. Create isolated preview and production D1 databases. Replace the local placeholder binding in `wrangler.jsonc`; add environment-specific IDs and secrets through Cloudflare, never source control.
2. Implement a routing adapter with a verified provider, canonical geocoding, service-area checks, configured timeouts, and validated provider response. `ROUTING_URL` must be a trusted HTTPS endpoint and `ROUTING_TOKEN` a Cloudflare secret. Compare Mapbox and alternatives for current commercial terms, route quality, and projected volume before selecting a provider.
3. Integrate verified customer and driver identity. Scope reads and writes by authenticated subject, add driver assignment authorization, and prevent customer contact or trip data from being exposed to other users.
4. Add booking availability and a transactional assignment state machine, including scheduled rides and driver conflict prevention. Requested is not accepted; confirmation must follow a successful assignment.
5. Add migrations for users/roles, drivers, vehicles, availability, service areas, stops, ride events, payments, notifications, ratings, expenses, audit events, and business settings as those features are implemented.
6. Add abuse controls appropriate to public traffic (including Turnstile or equivalent), operational monitoring, alerting, retention cleanup, account deletion/export, and recovery procedures. Current D1 limits are a basic per-IP safeguard, not bot protection.
7. Run local Worker/D1 integration tests for migrations, rate limits, origin rejection, body limits, provider errors, duplicate requests, quote expiry, and concurrent quote consumption. Then run equivalent staging tests.

## Required before real customer launch

- Owner-approved pricing, cancellation, refund, tax, waiting, toll, airport, and accessibility policies.
- Verified merchant account and test-mode authorization/capture/refund/webhook flows; no raw card data in Steadlane.
- Verified permits and commercial insurance for independent paid passenger service in each operating jurisdiction, including the vehicle rental agreement.
- Published, reviewed terms, privacy, cancellation/refund, accessibility, conduct, service area, and support information.
- Customer and driver applications, notifications, receipts, support and incident handling tested on supported devices.
- Backup/restore and rollback procedure exercised; security, accessibility, and end-to-end review completed.
- Explicit owner approval after a controlled pilot. Production bookings and payments remain off until then.

## Known limitations

- Authentication, customer verification and account controls are not implemented.
- Routing has no selected or verified provider adapter; configuring arbitrary endpoint variables is not sufficient for launch.
- Bookings have no customer read/cancel API, driver dashboard, assignment, schedule conflict checks, or status state machine.
- Payment, notifications, location tracking, admin tools, PWA install support, and legal policy pages are not implemented.
- Pricing rates are illustrative defaults and have not been approved for commercial use.
- No database backup, retention, monitoring, or production rollback is configured.
