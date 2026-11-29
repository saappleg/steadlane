# Invite pilot readiness

## Current production state

Production app: https://steadlane.sapplegater.workers.dev. It uses the production Supabase project and serves the current passenger/driver app. Geoapify address autocomplete and a guest Cincinnati route quote were verified against the live Worker. The fare output is provisional.

Ride requests, driver lifecycle actions, and payments are disabled. Cloudflare has the production `GEOAPIFY_API_KEY` secret, but `SUPABASE_SECRET_KEY` is not configured on the Worker. Supabase dashboard redirect/SMTP settings and the production database migration state are unverified. Signed-in booking and driver flows have not been tested against production. Do not invite customers to book rides yet.

## Required setup and verification

1. Add `SUPABASE_SECRET_KEY` as a secret on the production Cloudflare Worker `steadlane`. A key stored in Supabase is not automatically available to the Worker.
2. In the production Supabase project's Auth settings, allow the production Worker's email confirmation and recovery URLs; set the Site URL to `https://steadlane.sapplegater.workers.dev`. Configure and verify custom SMTP delivery, keeping email confirmation enabled.
3. Review the existing production database. Verify the recurring-idempotency migration `20261117090155_fix_recurring_booking_idempotency_window.sql`, the overlap guard `20261128190000_prevent_driver_overlapping_bookings.sql`, and ride lifecycle migration `20261129000100_ride_lifecycle.sql`. Apply only migrations that are missing. The overlap migration aborts when assigned rides overlap; resolve those rows first.
4. Using synthetic accounts, test sign-up and confirmation, sign-in, recovery, sign-out, passenger quote persistence, booking creation/retry/cancellation/history, driver availability, competing acceptance, scheduling conflicts, lifecycle transitions, and passenger status refresh.
5. Keep payments off until merchant setup, test-mode authorization/capture/refund flows, webhook signatures, reconciliation, and customer payment/cancellation policies are verified. The current Stripe integration remains test-only.
6. Before real rides, confirm insurance and vehicle rental terms explicitly cover independent paid passenger transport outside Uber and Lyft; verify permits and operating rules for the service area; approve pricing, taxes, accessibility, cancellation/refund terms, support, and customer/driver conduct policies.

Do not set `BOOKING_ENABLED=true` or `RIDE_LIFECYCLE_ENABLED=true` until the technical checks pass. Do not enable production payments until the payment and business gates pass. The production page is online, but the service is not open for customer rides.
