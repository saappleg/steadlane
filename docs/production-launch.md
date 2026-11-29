# Production launch gates

Steadlane is an invite-oriented beta, not an approved commercial transportation service. The production site is deployed, but ride requests, lifecycle actions, and payments remain disabled until the technical and owner gates below are verified.

## Existing beta capabilities

- Passenger email/password sign-up, sign-in, recovery, profile, and ride history.
- Geoapify address search, canonical location checks, route estimates, map tiles, and server-calculated provisional fares.
- Single and weekly recurring ride requests with idempotency.
- Invite-only driver role, weekly availability, and accept/decline decisions.
- Driver ride-status transitions are implemented in the Worker and a new Supabase migration; they are not deployable until that migration is applied and integration-tested.
- Optional hosted Stripe test Checkout with signature-verified webhooks.
- Service-worker app shell; authenticated API responses are not cached.

## Code and staging gates

- Configure `SUPABASE_SECRET_KEY` on the production Worker, verify production Supabase auth redirects and custom SMTP, and confirm the production Geoapify secret works.
- Apply and verify the recurring-idempotency, driver-overlap, and ride-lifecycle migrations in the production Supabase project. The overlap migration serializes assignments and rejects overlapping trip windows.
- Test a competing acceptance race for the same driver, expired quotes, duplicate requests, schedule conflicts, customer isolation, role boundaries, and webhook retry behavior against staging.
- Verify mobile install/update, keyboard and safe-area behavior, offline recovery, accessibility, and no sensitive data in caches or logs.
- Add monitoring, alerts, backups, restore and rollback exercises, retention cleanup, account export/deletion, support, and incident procedures.

## Owner and regulatory gates

- Verify the vehicle rental agreement and commercial insurance explicitly allow independent paid passenger transport outside Uber and Lyft.
- Confirm applicable licensing, permits, taxes, and operating requirements for Ohio and any Kentucky/Indiana service areas.
- Approve fare rates and all customer-facing fees, cancellation/refund rules, accessibility commitments, and driver/customer conduct policies.
- Publish reviewed terms, privacy, cancellation/refund, accessibility, service-area, and contact pages.
- Verify payment merchant ownership, test authorization/capture/refund flows, signed webhooks, reconciliation, and support. Do not enable live Stripe keys until those checks pass.
- Conduct controlled pilot rides and obtain explicit owner approval before real customer service.

## Known product gaps

- Driver acceptance must remain disabled until the overlap migration is applied and verified in the production Supabase database.
- Live driver tracking, secure trip sharing, and automated post-acceptance cancellation/refund remain incomplete. The ride lifecycle API exists in source but still requires its database migration and live integration tests.
- Driver profitability, vehicle/expense accounting, administrator operations, web push, and full notification delivery are incomplete.
- Fare rates are provisional; stops are unbookable while stop pricing is unset.
- Stripe is test-only and disabled in the production Worker. Production payments are not authorized.
- The D1 scaffold is not the active beta database; Supabase is currently the booking and auth system.
