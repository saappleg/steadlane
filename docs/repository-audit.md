# Repository and pull request audit

Reviewed 2026-11-28 against the public repository, available branches, draft PRs, and public Worker endpoints. Production setup rechecked 2026-12-01.

## Current workspace

The workspace now contains the more complete PR #2 passenger/driver beta as the active app. It uses Cloudflare Workers, Supabase Auth/Postgres, Geoapify, and disabled test-only Stripe. This stack was selected for the invite-only pilot because managed identity and database RLS plus implemented booking/scheduling flows are substantially closer to usable than the unauthenticated D1 scaffold. The D1 scaffold and its empty database are not active.

The app is deployed to both `steadlane-preview` and the production Worker `steadlane`, using the production Supabase project. Production Geoapify routing is verified. On 2026-12-01, `SUPABASE_SECRET_KEY` was added as a production Worker secret; the Supabase Site URL was set to the production Worker. The recurring-idempotency, overlap, and lifecycle migrations were applied and verified, after a preflight found zero overlapping assigned ride pairs. Custom SMTP is still off, and production sign-in/booking/driver flows remain unverified. Stripe reports charges enabled, but there is no event destination configured; test-mode Worker keys are absent. Ride requests, lifecycle transitions, and payments remain off.

## Pull requests

### PR #1 — passenger booking preview

Closed. Its passenger preview has been superseded by the later beta application.

### PR #2 — passenger and driver beta

Open draft on `codex/steadlane-working-beta`. Its description reports 86 passing tests and a public Preview. During this audit the beta Preview returned HTTP 200 for the app, `/api/config`, and `/api/rates`; rates were provisional and payments disabled. Its documentation reports missing Supabase server secret, custom SMTP setup, a pending recurring-idempotency migration, and a Geoapify key rotation.

Review finding: the original driver acceptance transaction serialized decisions only for one booking and did not stop one driver from accepting overlapping trips. The migration at `supabase/migrations/20261128190000_prevent_driver_overlapping_bookings.sql` adds a per-driver transaction lock and time-range overlap check. It was applied to production after the overlap preflight returned zero conflicts.

### PR #3 — production booking backend foundation

Open draft on `production-booking-foundation`. It adds a small D1 schema, disabled Worker endpoints, and launch notes. Its Cloudflare preview build reported failure. Its original API lacks authentication and customer ownership controls. The D1 approach is retained in commit history but is not the active invite-pilot path.

## Branches reviewed

- `main`: initial static fare preview.
- `production-booking-foundation`: small D1 scaffold from PR #3.
- `codex/steadlane-working-beta`: larger Supabase-backed beta from PR #2.
- `codex/steadlane-passenger-booking-preview`: earlier preview work now represented by later code.

The PR #2 and PR #3 branches remain open drafts upstream. Current workspace changes are committed locally; no PR was merged or pushed during this work.
