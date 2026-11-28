# Repository and pull request audit

Reviewed on 2026-11-28 against the public GitHub repository and available branch previews.

## Current branch and main

`main` contains a static passenger fare preview, Node pricing tests, a basic test workflow, and a manual Cloudflare deploy workflow. Before this change, the Worker/D1 booking foundation was only in PR #3. The current workspace branch adds that foundation with improved request bounds, hashed idempotency, rate limits, static asset isolation, Worker tests, and a disabled booking flag. It is deployed as a separate `steadlane-preview` Worker; the existing `steadlane` Worker was not changed.

## Pull requests

### PR #1 — passenger booking preview

Closed. Its passenger preview is already represented in `main`.

### PR #2 — passenger and driver beta

Open draft on `codex/steadlane-working-beta`. It is a separate, substantially larger implementation using Cloudflare Workers, Supabase Auth/Postgres, Geoapify, and test-only Stripe Checkout. The PR description reports prior test and Preview checks; no authenticated booking or payment was submitted in those checks.

The public Preview responded successfully during this audit: the app, `/api/config`, and `/api/rates` returned HTTP 200; rates were still marked provisional and Stripe payments were disabled. The branch documentation says external SMTP is not configured and server-side Supabase and Stripe test secrets still need setup before those flows work. It also reports an unapplied recurring-booking migration.

Review finding: the database RPC serializes decisions for one booking but does not prevent a single driver from accepting two bookings whose ride times overlap. A follow-up migration is now prepared at `supabase/migrations/20261128190000_prevent_driver_overlapping_bookings.sql`; it serializes assignments per driver and rejects intersecting ride windows. It has not been applied or exercised against the Supabase staging database. The beta also lacks full trip lifecycle, live driver tracking, automated refunds/cancellation after assignment, and production payment processing. Its Supabase architecture differs from the D1 architecture requested for this project; do not treat this draft Preview as production-ready.

### PR #3 — production booking backend foundation

Open draft on `production-booking-foundation`. It adds a small D1 schema, Worker quote/booking endpoints, and an explicit launch checklist. Its GitHub preview build reported failure. The branch correctly leaves bookings disabled by default, but its original implementation lacks authentication, abuse controls, idempotency, and a configured routing adapter. Those limitations are documented in [production launch gates](production-launch.md); the current workspace version adds basic safeguards but still must not accept real bookings.

## Branches reviewed

- `main`: current preview foundation.
- `production-booking-foundation`: PR #3 D1 backend scaffold.
- `codex/steadlane-working-beta`: PR #2 Supabase-backed beta.
- `codex/steadlane-passenger-booking-preview`: earlier PR #1 preview work, now closed.

No PR was merged, pushed, or deployed during this audit. The existing PR #2 Preview is separate from changes in this workspace.
