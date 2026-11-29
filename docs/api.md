# API

The Worker serves the passenger and driver application, authenticated account and booking routes, public route estimates, and payment webhook endpoints. Mutations require same-origin requests. Private calls require a validated Supabase access token and use Supabase row-level security or narrow server RPCs. Payment webhooks use Stripe signature verification instead of a user session.

## Public routes

| Method and path | Behavior |
| --- | --- |
| `GET /api/config` | Returns public Supabase configuration and booking/payment availability flags. |
| `GET /api/rates` | Returns provisional rates; stop pricing is unbookable while the stop fee is unset. |
| `GET /api/address?q=...` | Rate-limited Geoapify autocomplete restricted to the initial Ohio, Kentucky, and Indiana service area. |
| `POST /api/route-quote` | Resolves canonical place IDs, gets route metrics and calculates the fare in the Worker. Signed-in quotes are saved for booking; guest estimates are never persisted. |
| `GET /api/map/{z}/{x}/{y}.png` | Rate-limited same-origin tile proxy. |

## Account and ride routes

| Method and path | Behavior |
| --- | --- |
| `GET/PATCH /api/me` | Read profile or update passenger name and phone; clients cannot change their role. |
| `GET /api/bookings` | Return RLS-visible passenger history or the driver's eligible queue and assignments. |
| `POST /api/bookings` | Create a pending ride from an owned, unexpired server quote and idempotency key. A request is not confirmed until a driver accepts it. |
| `POST /api/bookings/{id}/cancel` | Cancel an eligible pending ride owned by the current passenger. |
| `POST /api/driver-response` | Accept or decline a pending request as an invited driver. |
| `POST /api/bookings/{id}/ride-status` | Advance an assigned ride through the driver lifecycle. The database locks the ride and validates each transition. |
| `GET/PUT /api/driver/availability` | Read or replace the driver's weekly New York-time availability windows. |
| `POST /api/recurring-bookings` | Create individual weekly ride requests within a maximum 90-day window. |
| `POST /api/recurring-bookings/{id}/cancel` | Cancel a recurring series and its remaining pending requests. |

## Test payments

`POST /api/bookings/{id}/checkout-session` is unavailable unless test payment configuration is complete. It uses the saved fare, requires an accepted booking owned by the caller, and creates a hosted test Checkout session. `POST /api/stripe/webhook` verifies the raw-body Stripe signature and deduplicates events. A browser return does not mark a ride paid. Payments, taxes, tips, refunds, and post-acceptance cancellation are not ready for production.

## Driver conflict protection

The PR #2 source branch lacked a driver-level overlap check. The follow-up migration at `supabase/migrations/20261128190000_prevent_driver_overlapping_bookings.sql` serializes assignment per driver and rejects any intersecting ride-duration windows. Apply it to the beta Supabase database before enabling driver acceptance. The migration stops if existing assigned rides overlap; those records must be resolved first.

The ride lifecycle migration at `supabase/migrations/20261129000100_ride_lifecycle.sql` records transport status and status events separately from booking assignment and payment state. Apply it before deploying the lifecycle API code. Passenger and assigned-driver access to event rows follows booking row-level security.
