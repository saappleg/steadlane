# Invite-only pilot readiness

## Current state

The isolated D1 preview at https://steadlane-preview.sapplegater.workers.dev serves the passenger fare preview. Ride API routes return `503`; no customer can submit a ride through this deployment.

The more complete PR #2 beta is at https://codex-steadlane-working-beta-steadlane.sapplegater.workers.dev. Its app and public configuration endpoints respond, but this audit did not complete sign-up, authenticated quoting, booking, driver acceptance, or email delivery. Do not invite passengers or drivers to rely on it until the steps below are complete.

## Required owner setup for the existing beta

1. In the Supabase beta project, configure custom SMTP and confirm email verification and password recovery work. Keep email confirmation enabled.
2. In Cloudflare, add the Supabase server secret as `SUPABASE_SECRET_KEY` to the beta Preview Worker. Add a newly rotated `GEOAPIFY_API_KEY` there as well. Enter both in Cloudflare’s dashboard; do not send them in chat or commit them. The current `steadlane` Worker and the new D1 preview have no Worker secrets configured.
3. Add the exact beta Preview origin to Supabase Auth’s allowed redirect URLs. Verify sign-up, email confirmation, sign-in, recovery, and sign-out on that origin.
4. Review and apply the existing recurring-booking retry migration and the new driver overlap migration in the Supabase beta database. The overlap migration aborts if it finds existing overlapping assigned rides. Verify no overlap remains before enabling driver acceptance.
5. Keep Stripe payments disabled during the invite pilot. If test Checkout is later needed, configure only rotated test-mode API and webhook secrets and test signed webhooks/refunds before use.
6. Before accepting real paid passengers, confirm permits, commercial passenger insurance, vehicle rental terms, service-area requirements, approved prices, cancellation/refund policy, privacy/terms, and owner launch approval.

No authentication or payment secret should be pasted into this chat. Once setup is complete, report which steps were completed and I can run the end-to-end verification against the beta Preview. Production operations remain gated on the legal, insurance, and business checks above.
