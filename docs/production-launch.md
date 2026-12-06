# Production launch gates

Steadlane is an invite-oriented beta, not an approved commercial transportation service. The production site is deployed, but ride requests, lifecycle actions, and payments remain disabled until the technical and owner gates below are verified.

## Existing beta capabilities

- Passenger email/password sign-up, sign-in, recovery, profile, and ride history.
- Geoapify address search, canonical location checks, route estimates, map tiles, and server-calculated provisional fares.
- Single and weekly recurring ride requests with idempotency.
- Invite-only driver role, weekly availability, and accept/decline decisions.
- Driver ride-status transitions and the required Supabase migration are deployed; production integration flows still need testing.
- Optional hosted Stripe test Checkout with signature-verified webhooks.
- Service-worker app shell; authenticated API responses are not cached.

## Code and staging gates

- The production Worker has `SUPABASE_SECRET_KEY`; Supabase Site URL and allowed Worker redirects are configured. Custom SMTP delivery remains unconfigured.
- The recurring-idempotency, driver-overlap, and ride-lifecycle migrations were applied and verified in production. The overlap migration serializes assignments and rejects overlapping trip windows; preflight found no conflicts.
- Test a competing acceptance race for the same driver, expired quotes, duplicate requests, schedule conflicts, customer isolation, role boundaries, and webhook retry behavior against staging.
- Verify mobile install/update, keyboard and safe-area behavior, offline recovery, accessibility, and no sensitive data in caches or logs.
- Add monitoring, alerts, backups, restore and rollback exercises, retention cleanup, account export/deletion, support, and incident procedures.

## Owner and regulatory gates

- Verify the vehicle rental agreement and commercial insurance explicitly allow independent paid passenger transport outside Uber and Lyft.
- Confirm applicable licensing, permits, taxes, and operating requirements for Ohio and any Kentucky/Indiana service areas.
- Approve fare rates and all customer-facing fees, cancellation/refund rules, accessibility commitments, and driver/customer conduct policies.
- Publish reviewed terms, privacy, cancellation/refund, accessibility, service-area, and contact pages.
- Stripe account charge capability is active, but test API and webhook secrets are not on the Worker and no webhook destination exists. Verify test authorization/capture/refund flows, signed webhooks, reconciliation, and support before enabling payment features. Do not enable live Stripe keys until those checks pass.
- Conduct controlled pilot rides and obtain explicit owner approval before real customer service.

## Known product gaps

- Driver acceptance must remain disabled until the overlap migration is applied and verified in the production Supabase database.
- Live driver tracking, secure trip sharing, and automated post-acceptance cancellation/refund remain incomplete. The ride lifecycle API exists in source but still requires its database migration and live integration tests.
- Driver profitability, vehicle/expense accounting, administrator operations, web push, and full notification delivery are incomplete.
- Fare rates are provisional; stops are unbookable while stop pricing is unset.
- Stripe is test-only and disabled in the production Worker. Production payments are not authorized.
- The D1 scaffold is not the active beta database; Supabase is currently the booking and auth system.
