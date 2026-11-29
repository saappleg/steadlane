# Invite-only pilot readiness

## Current state

The current source and Preview deployment include the Supabase-backed passenger/driver beta. It has account UI, address and route flows, ride requests, scheduled recurring rides, driver availability/decisions, and a test-only Checkout path. The Preview URL is https://steadlane-preview.sapplegater.workers.dev. Public config/rates work, ride creation returns `503` because `BOOKING_ENABLED=false`, and address lookup returns `503` until the Geoapify secret is configured.

The Preview origin is new and must be added to Supabase Auth's redirect allowlist. This audit has not completed real sign-up, email verification, booking, driver acceptance, or payment flows. Do not invite external users until the setup and checks below pass.

## Required setup for an invite-only pilot

1. In Cloudflare Preview secrets, set `SUPABASE_SECRET_KEY` and a rotated `GEOAPIFY_API_KEY`. Enter values directly in Cloudflare; do not put secrets in this repository or chat.
2. In Supabase Auth, configure custom SMTP, keep email confirmation enabled, and allow the exact Preview origin for confirmation and recovery redirects.
3. Review the existing beta database before applying pending migrations. The repo notes that recurring idempotency migration `20261117090155_fix_recurring_booking_idempotency_window.sql` is pending. Apply `20261128190000_prevent_driver_overlapping_bookings.sql` too; it aborts when existing assigned rides overlap. Apply `20261129000100_ride_lifecycle.sql` before deploying its status API. Confirm all three migrations succeeded.
4. Verify sign-up, confirmation, sign-in, password recovery, sign-out, guest quote, signed-in quote persistence, booking creation, booking retry, passenger history, cancellation, driver availability, competing driver acceptance, and scheduled rides using synthetic accounts.
5. Keep Stripe payments disabled during the first invite-only pilot. If test Checkout is needed, use only test-mode credentials, signature-verified webhook delivery, and test refunds.
6. For real passenger operations, the owner must confirm applicable permits, independent commercial passenger insurance, vehicle rental terms, service area, approved pricing, cancellation/refund policies, and support procedures.

Do not paste credentials into chat. When the setup is complete, report that it is ready for end-to-end verification. Production paid rides remain off until the legal, insurance, payment, and owner-approval gates are satisfied.
