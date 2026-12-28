# Steadlane

Steadlane is a passenger ride-request service hosted as a Cloudflare Worker with static assets and an Android app. Supabase Auth and Postgres store accounts and booking data. Google Maps Platform provides address search, place details, driving routes, and static maps. Geoapify provides reverse geocoding, legacy place lookup, and map tiles. Stripe handles card payments and driver payouts.

This is a live beta. Fare rates from `/api/rates` are still marked provisional. One-time card rides, ride lifecycle, driver tracking, driver profiles, ratings, tips, push notices, and Stripe live payments are open in production. Weekly bookings and in-app support stay closed. The web app and Android include preset in-ride quick messages and a saved English/Spanish language option. Spanish is live. Quick messages stay off until their migration is applied and `RIDE_MESSAGES_ENABLED` is turned on. Read the section below before any change.

## Production state (December 28, 2026)

`GET https://steadlane.now/api/config` is the source of truth for public switches. A read-only check on December 27, 2026 returned (re-check live after each deploy):

- **Open:** ride requests (`bookingRequestsEnabled`), Stripe payments (`stripePaymentsEnabled`), ride lifecycle (`rideLifecycleEnabled`), driver tracking (`driverTrackingEnabled`), driver earnings (`driverEarningsEnabled`), driver profiles (`driverProfilesEnabled`), route estimates (`driverRouteEstimatesEnabled`), driver feedback (`driverFeedbackEnabled`), and tips (`driverTipsEnabled`).
- **Live payments:** `stripeTestMode: false`. Stripe uses live keys in production. Do not mix test and live keys or ledgers.
- **Closed:** support tickets (`supportTicketsEnabled`), support assistant (`supportAssistantEnabled`), weekly bookings (`weeklyBookingsEnabled`), and in-ride quick messages (`rideMessagesEnabled` is `false` in the live config and `RIDE_MESSAGES_ENABLED` is `"false"` in the checked-in top-level vars; the migration is still pending and the messages endpoint returns `503 ride_messages_not_enabled`). Tip settlement (`STRIPE_TIP_SETTLEMENT_ENABLED`) is still off in the checked-in top-level Worker vars. Confirm dashboard secrets before changing it.
- **Rates:** `/api/rates` returned `provisional: true`, base $3, $1.20 per mile, $0.12 per minute, $5 minimum, $1 booking fee, $2 per stop, and $0.30 per minute of stop wait.
- **Driver offers:** Driver queue cards, offer dialogs on web and Android, and new-offer notifications show estimated take-home pay after fees, estimated take-home per hour over the pickup drive plus the trip, and take-home per mile for the pickup leg, the trip, and the total. Each offer shows its fee breakdown. The booking fee from the live pricing schedule and an estimated Stripe fee (2.9% + $0.30 on the upfront card charge) come off the passenger fare before take-home pay is shown. The pickup distance fee ($0.25 per mile) is not part of the upfront card charge today, so it is added in full and counts only if the passenger approves it. The passenger fare is still shown separately as "Passenger fare" for reference. Road-based rates need a one-time location fix and a road route estimate; the take-home amount after fees appears before that estimate. New ride pushes carry the take-home estimate after fees and the pickup label, and tapping the push opens the driver queue. The `ride_requested` push fires when Stripe confirms the card hold, because card rides enter the driver queue only after that confirmation.
- **Android release:** Version `0.1.0-beta.30` (`versionCode` 30) shows take-home pay after fees and richer offer notifications. `ANDROID_LATEST_TAG` in Worker vars is the fallback tag for `/api/app/android/latest` and `/download/android` when both GitHub release lookups fail. Keep it equal to the newest published APK tag.
- **Config in this repo:** the top-level `vars` in `wrangler.jsonc` hold the live settings above, including `STRIPE_MODE: "live"` and the public Supabase URL and publishable key. They also carry the closed `RIDE_MESSAGES_ENABLED: "false"` gate for the pending quick-message feature. The `previews` block stays test-mode with gates off. Secrets are set in Cloudflare, not in this repo.
- **Deploys:** a push or merge to GitHub `main` auto-deploys production through Cloudflare Worker Builds. That path does not run tests. The GitHub Test workflow runs `npm run check`. No deploy applies Supabase migrations.

Re-check `/api/config`, the Cloudflare dashboard, and the Supabase migration ledger before any change. The production database state was not re-audited for this note. The local migration directory has 26 files through `20261227000100_booking_quick_messages.sql`; do not replay migrations or assume the hosted ledger matches. The quick-message migration is pending and was not applied to production.

Operators should use [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md) for checks, intake stop, rollback, secrets, and alerts.

## Driver offer take-home decision data · December 28, 2026

- `src/pricing.js` adds `calculateDriverOfferPay`. The Worker returns it as `offer` from `POST /api/driver/route-estimate` and as `offerBase` on driver booking rows: passenger fare, booking fee, estimated Stripe fee, total fees, pickup fee and approval state, and per-leg take-home pay, pay per mile, and pay per hour for the pickup drive, the passenger trip, and the total. The pickup fee uses the saved pickup rate and route distance and is marked as estimated until approval.
- The take-home model deducts the saved booking fee rate from the live pricing schedule ($1 in the current provisional schedule) and an estimated Stripe fee (2.9% + $0.30 on the upfront card charge). Actual Stripe fees can differ by card type. The pickup fee is not in the upfront card charge today, so no card fee is deducted from it. There is no Steadlane commission or platform fee in the current schema.
- Web and Android driver cards, dialogs, and notifications show estimated take-home pay, take-home per hour, take-home per-mile pickup and trip rates, the fee breakdown, and the pickup fee note. Before a road estimate exists, they show the take-home amount after fees from `offerBase`. The web app posts a browser notification for new offers when ride alerts are on. Android posts a high-importance offer notification and updates it with pay rates after the route estimate returns.
- Background `ride_requested` pushes (web push and FCM) show the take-home estimate after fees. They read the current booking fee from `get_pricing_schedule` and fall back to the sample $1 fee if that read fails.
- `POST /api/driver/route-estimate` and driver booking rows read the offered or assigned booking with the driver's own token. No migration is needed. The Worker does not read `fare_booking_fee_cents` directly because authenticated column grants do not include it; it uses the live pricing schedule booking fee instead.
- The Android update lookup treats only `404` and `410` on the APK check as missing and falls back to `ANDROID_LATEST_TAG` if the release feed and GitHub API both fail. The web CSP allows Cloudflare Web Analytics (`static.cloudflareinsights.com` and `cloudflareinsights.com`).

## Historical release notes

Dated sections from December 6–20 below are kept as history. Some statements in them are no longer true, such as closed production gates, pending migrations, and old fare values. Use the December 27 state above and live checks instead.

## Solo web release · December 20, 2026 (historical)

The production database includes the two November migrations and a combined December 19 migration through route compatibility. Do not replay the migrations in that batch. Use the ledger and inspect effective privileges before applying outstanding migrations. Older audit entries below describe their original dates.

Historical note: this paragraph described launch steps before production opened. Production now runs with live gates (see the December 27 state above). Preview configurations still keep gates off and use Stripe test mode. Keep preview deployments isolated; test credentials and simulated events cannot process paid rides. Confirm the payment mode in both the Worker and Android client before a release.

- Run `npm run check` for the unit suite and two in-memory database runs. The second simulates live webhook events with no network access. For the private December 19 backup in the sibling recovery folder use `node scripts/rehearse.mjs --restore`. It reconstructs Auth ID placeholders only. Never commit recovery data.
- Stripe must deliver payment_intent.amount_capturable_updated, payment_intent.succeeded, payment_intent.payment_failed, payment_intent.canceled and charge.refunded to https://steadlane.now/api/stripe/webhook. Store the matching signing secret, secret key and publishable key in the Worker environment. Do not paste credentials into source or logs.
- For paid web rides, STRIPE_MODE must be live, with matching keys. The launch requires SOLO_LAUNCH_APPROVED, BOOKING_ENABLED, RIDE_LIFECYCLE_ENABLED, STRIPE_REFUNDS_ENABLED and STRIPE_PAYMENTS_ENABLED. Keep tips and weekly scheduling off. Confirm public.solo_payment_ready() returns true for the service role before opening intake. The private mode row must point at the one verified driver. Do not switch an existing payment ledger between environments.
- To stop intake, close BOOKING_ENABLED first. Preserve refunds, outstanding authorizations, lifecycle processing and webhooks. Reconcile existing rides before any rollback.

## Current fare estimate

The Worker calculates estimates using `src/pricing.js`. Public `GET /api/rates` returns the database schedule and falls back to the documented sample only when that RPC is absent. A read-only check on December 27, 2026 returned:

- $3 base fare
- $1.20 per mile
- $0.12 per driving minute
- $0.30 per minute waiting at a stop (disclosed in terms; not automatically metered in upfront quotes)
- $5 minimum subtotal
- $1 booking fee
- $2 per stop

The response still marks these rates `provisional: true`. Treat them as beta prices, not final customer policy. With these values, a 10-mile, 20-minute ride without stops is $18.40 after the booking fee.

## Ohio, Kentucky, and Indiana beta area

The trip planner restricts route estimates to Ohio, Kentucky, and Indiana. Search covers street addresses and named Geoapify places, including airports. For place-like queries, common point-of-interest terms trigger a structured Geoapify `name` search using `type=amenity`; other queries use it when autocomplete has no valid clear address result. A trailing `in <location>` phrase is removed from the name query only when it ends in OH, KY, IN, or a full state name. Both result sets are filtered to the United States and service area. Before requesting a route or fare, the Worker checks each selected place against Geoapify's canonical state and country details. This software filter does not grant operating authority in any state.

## Account model

- Anyone can create a passenger account with email and password.
- Email confirmation stays enabled. Set the Supabase Auth Site URL and redirect allowlist to the deployed Steadlane origin. Add the local Wrangler origin when testing locally.
- Supabase Auth custom SMTP is configured with Resend for `no-reply@steadlane.now`. Keep email confirmation enabled; disabling it would let a user register an address they do not control. Verify delivery to the intended mailbox before inviting an external passenger or driver. See [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and [email/password auth](https://supabase.com/docs/guides/auth/passwords).
- New profiles always start with the `passenger` role. Signup metadata can set the passenger's name and phone, but cannot set a role.
- Invite drivers through Supabase Auth after checking email delivery. Once the account email is confirmed, a database-provisioned owner can search for it under **Account → Account access** on the website/PWA or Android app and choose **Passenger only** or **Driver + passenger**. Direct driver grants require the owner to attest that license, insurance, and background checks were completed off-app. If a pending or declined request exists, a direct grant approves it in the same database transaction and adds the decision to the applicant's history. New accounts remain passenger-only by default.
- Passenger accounts can also submit a driver-access request from their existing profile. The owner can review its status; approval needs a confirmed email and the same off-app checks attestation. No license, insurance, or background documents are collected.
- The `driver` role enables both customer and driver modes. It grants Steadlane application access and records an owner attestation; it does not perform screening or establish legal authorization to provide rides. The schema has an attestation audit record, not a verified driver-eligibility status.
- Account and application decisions use owner-only database functions and cannot be granted by ordinary passenger or driver accounts. The account-role/audit migration `20261208000100_steadlane_admin_account_roles.sql` depends on live rides; the application migration `20261209233406_driver_access_applications.sql` depends on both. Earlier notes called these unapplied. The hosted ledger was not re-read on December 27, 2026; verify it and the owner permission before relying on the flow.

## Supabase project setup

> Dated setup notes in this section may say migrations are pending, gates are off, or old providers are in use. Treat those lines as historical. Check the live migration ledger, `/api/config`, and the December 27 production state above before planning a change.

Public address search, route estimates, fare rates, and map tiles work without Supabase configuration or passenger sign-in. The checked-in Preview values in `wrangler.jsonc` point to the Supabase project supplied for this beta; confirm it is intended for Preview/test data before applying migrations or entering ride details. The checked-in top-level production values are placeholders, while Cloudflare's live Production settings are separate. On 2026-12-06 the public production `/api/config` endpoint returned configured public Supabase settings; that does not verify its secrets, Auth settings, or database migration state. To enable accounts, configure the Supabase project URL and publishable key, then:

1. Replace the two clearly marked public placeholders in `wrangler.jsonc`: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The URL and publishable key are returned by `/api/config`; the publishable key is intended to be public and is protected by Postgres grants and row-level security.
2. In Supabase Auth, enable email signups and email confirmations. Configure Site URL and the deployed and local redirect URLs. Resend custom SMTP is configured for `no-reply@steadlane.now`; verify each flow's delivery before using it with external addresses.
3. Apply `supabase/migrations/20261115000100_steadlane_bookings.sql` once as the project database owner. The migration is the source-controlled schema definition. For a one-time setup, paste the full file into the Supabase SQL Editor and run it. If the repository is initialized with the Supabase CLI, link it to the project and use `supabase db push` to apply the tracked migration.
4. Confirm that the migration created the Auth signup trigger and the `profiles`, `ride_quotes`, `driver_weekly_availability`, `booking_series`, `bookings`, `booking_contacts`, and `driver_responses` tables. Every public table enables RLS. The migration explicitly grants only the Data API permissions each role needs; new public tables are not automatically exposed by current Supabase defaults.
5. Review `supabase/migrations/20261115000200_steadlane_stripe_payments.sql` before applying it to the intended test project. It adds the payment method, authorization/capture, driver receipt, and signed webhook processing paths. The local checkout does not establish whether this migration is applied to any hosted project; verify the live migration history and schema before applying it.

Historical setup note: the new `supabase/migrations/20261207084744_steadlane_live_rides.sql` was pending and unapplied at the time of writing. It adds closed-by-default database feature gates, lifecycle/tracking/support/earnings data paths, directory visibility, ordered favorites, candidate dispatch, and a provisional database rate schedule. Inspect the target project's migration history and existing data before applying it; the migration deliberately stops if pending ride requests remain. `pricing_admin` defaults to `false`; a project database owner must explicitly provision the verified owner account after applying the migration.

The follow-on `supabase/migrations/20261208000100_steadlane_admin_account_roles.sql` depends on the live-rides migration. It adds owner-checked account search and role updates, requires an owner attestation for direct driver grants, removes the old two-argument role RPC, and creates the private access audit table. It has not been applied to Production.

`supabase/migrations/20261209233406_driver_access_applications.sql` depends on both preceding migrations. It adds profile-only driver-access applications, owner review, the confirmed-email requirement, and applicant status/history RPCs. It has not been applied to Production. Confirm the migration history and review all pending SQL before applying. These source changes do not enable any Worker or database feature switch or change any account role.

The three Dec 10 migrations are also pending: `20261210023500_steadlane_driver_profiles_feedback.sql` adds the opt-in driver directory profile, private assigned-ride identity/photo access, and one-to-five-star feedback with driver-only comments; `20261210023501_steadlane_native_payment_tips.sql` adds embedded/native card PaymentIntents, test-only Connect tips after ride completion, and database enforcement of card-only rides and the weekly gate; `20261210023502_steadlane_support_conversations.sql` adds persistent rider conversations and an owner review/reply queue. They depend on the earlier live-rides/account migrations and must be reviewed and applied in timestamp order. The source tests do not verify these migrations against the hosted Supabase project.

The signup trigger copies only validated `full_name` and `phone` metadata into a profile. It always writes role `passenger`. Profile updates are limited to the name and phone columns.

## Cloudflare configuration

`wrangler.jsonc` points the Worker at `src/worker.js`, binds the root static asset directory as `ASSETS`, and runs the Worker first for `/api/*`. `.assetsignore` is an allowlist so tests, migrations, README, workflows, docs, Wrangler config, and the Worker implementation are not public assets. It includes the browser app modules, PWA files, and Steadlane icon. The service worker bypasses `/api/*`; API data is never cached for offline use.

Top-level `vars` are production public settings. `previews.vars` keeps test-mode Stripe and all feature gates off. Never put a secret in either block; set secrets in Cloudflare for the target Worker. Confirm `/api/config` after any change.

Cloudflare Rate Limit bindings enforce approximate per-IP limits: 30 address searches per minute, 8 route estimates per minute, 120 map requests per minute, 5 support requests per minute, and 30 client-event batches per minute. Cloudflare documents that these counters are approximate and per location, so a short burst may exceed the limit. The edge limiter counts requests, not provider calls. Production and Preview use separate namespace IDs. All namespace IDs must be unique within the Cloudflare account; verify IDs before deploying. See [Cloudflare Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

Address search uses Google Maps Platform (Places Autocomplete, Text Search, Place Details, Routes, and Static Maps). Geoapify still handles reverse geocoding, legacy place IDs, named-place fallback, and map tile proxy. The Worker sends provider keys only from the server. Successful address lookups may be cached best-effort for 12 hours. A soft daily budget on address lookups uses `ADDRESS_DAILY_LIMIT` (default 5000; set `0` to disable the counter). This counter is approximate and does not replace a Cloudflare or provider budget alert. See [Google Maps Platform](https://developers.google.com/maps) and [Geoapify](https://apidocs.geoapify.com/).

Set service credentials as Cloudflare Worker secrets; do not commit them, paste them into source, or send them in chat:

- `SUPABASE_SECRET_KEY` — Supabase `sb_secret_...` key for server-only RPCs, trip-share lookup, account export, owner operations, and redirects. Rotate it like any admin credential.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` — live-mode keys in production and test-mode keys in Preview. `STRIPE_MODE` must match. Never mix environments or ledgers.
- `GOOGLE_MAPS_API_KEY` — server key for Places, Routes, and Static Maps with billing and API restrictions.
- `GEOAPIFY_API_KEY` — reverse geocoding, fallback lookup, and map tiles.
- `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — web push signing. `VAPID_PUBLIC_KEY` is a public variable.
- `FCM_SERVICE_ACCOUNT_JSON` — Android push through Firebase Cloud Messaging.
- `RESEND_API_KEY` — Resend sending key for support alerts and optional email receipts. `RECEIPT_FROM_EMAIL` sets the receipt sender; the default is `Steadlane <no-reply@steadlane.now>`.
- `SUPPORT_ALERT_TO` — owner inbox for support escalations and alerts when Resend is used.
- `ALERT_WEBHOOK_URL` — optional HTTPS webhook for operational alerts (failed scheduled jobs, server errors, client error events).
- `TRIP_SHARE_SECRET` — optional key for trip-share link signatures. If unset, the Worker derives a key from `SUPABASE_SECRET_KEY`; changing either source invalidates existing links.
- `ANDROID_LATEST_TAG` — public Worker var (not a secret) with the fallback Android release tag, for example `v0.1.0-beta.30`. The Worker uses it only when the GitHub release feed and API both fail.

Feature switches are independent Worker variables plus database gates: booking, payments, refunds, lifecycle, tracking, earnings, support tickets, driver profiles, route estimates, feedback, tips, tip settlement, weekly bookings, support AI, and in-ride quick messages (`RIDE_MESSAGES_ENABLED`). The December 27 production state is listed at the top. Keep `STRIPE_TIP_SETTLEMENT_ENABLED` off until tip transfers are reviewed. Weekly requests, in-app support, and quick messages remain closed. Quick messages also need the pending `20261227000100_booking_quick_messages.sql` migration before the switch is turned on. The web and Android apps offer a saved language setting (English default, Spanish option) for menus and ride screens.

Card authorization is requested for a one-time ride, and the saved fare is captured after acceptance. Stripe can expire an uncaptured authorization; the passenger must then retry authorization. The driver queue shows a card ride only after Stripe confirms the matching authorization. Cancellation of a pending card ride releases its open hold. Refunds after capture require manual Stripe Dashboard handling. If Stripe reports a successful charge for an old or no-longer-current attempt, the ride is marked for reconciliation and another payment is blocked until reviewed. The 5-minute scheduled Worker job retries pending card releases, refunds, and queued tip transfers; failures should trigger `ALERT_WEBHOOK_URL` when it is set.

The payment migrations inspect existing ride and payment state and can stop if unsafe active requests exist. Never reset or truncate production data to force a migration through. Check the migration ledger, current data, grants, and backup first.

Only in-app card checkout is permitted. Legacy arrival-payment records and hosted Checkout routes return `410`. Weekly requests default to closed. Each weekly pickup needs its own authorization. Tips appear only after a completed ride. Settlement code sends the full tip through Stripe Connect, with Steadlane covering processing fees and no platform tip fee. Keep the settlement gate off until review. A $100 code-level ceiling is an engineering safety limit, not a customer tip policy.

Stripe Tax is not enabled for this beta. Setting `STRIPE_AUTOMATIC_TAX_ENABLED=true` keeps Checkout unavailable until tax handling is reviewed. Confirm tax registration and product tax behavior with a tax professional before enabling it.

`STOP_FEE_CENTS` is an optional positive integer Worker variable for legacy pricing fallback. The live database rate schedule now returns `stopFeePerStop: 2`. Do not set an unknown fee to zero; an unknown fee is incomplete pricing, not free service.

## Deployment paths

Cloudflare Worker Builds are connected to this GitHub repository on the `main` production branch. The dashboard command is `npx wrangler deploy`, with no separate build command. A push or merge to `main` deploys production automatically. That path does not run `npm test`; check the GitHub Test workflow result before merging. The workflow runs `npm ci` and `npm run check` on pushes and pull requests.

Cloudflare preview branch builds and public Preview URLs are enabled with test settings and gates off. Use staging data only. Preview secrets are set separately from production.

No deploy path applies Supabase migrations or creates external resources. Use [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md) before any release.

For local preview, use a Wrangler version that supports the checked-in `previews` block and a git-ignored `.dev.vars` file. The project has no local Wrangler dependency or build script; run the Wrangler CLI from the repository root. The hosted `/api/config` endpoint never returns a secret.

## API used by the browser app

The main API endpoints are listed here. They are live on `main`. Quick-message routes stay closed until the switch and migration are enabled. See [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md) for checks.

`src/booking-api.js` supplies `createBookingApi(authClient)` and can be created before Supabase is configured. Public address and route estimate requests do not require a Supabase account. If a route estimate includes a valid passenger or driver access token, the Worker validates it and saves a short-lived quote only when its fare is complete and `BOOKING_ENABLED` is exactly `true`. Guest estimates never insert quote rows and cannot be used to request rides. Authenticated booking requests send the current Supabase access token in an Authorization header; the Worker validates it with Supabase Auth and then uses the caller's JWT and publishable key for user-scoped profile, booking, contact, availability, lifecycle, tracking, earnings, support, and RPC operations. API requests are same-origin only.

| Request | Purpose |
| --- | --- |
| `GET /api/config` | Public Supabase URL and publishable key plus fail-closed booking, lifecycle, tracking, earnings, support, driver profile, route estimate, feedback, tip, weekly, and test-payment booleans |
| `GET /api/rates` | Current provisional database fare schedule, falling back to the documented sample if the rates RPC is not installed |
| `PATCH /api/admin/rates` | Change future provisional quotes for a database-provisioned `pricing_admin` account |
| `GET /api/admin/accounts` | Search accounts by name or email as a database-provisioned owner; results include role and email-confirmation status |
| `PATCH /api/admin/accounts/{id}/role` | Set a confirmed account to passenger-only or driver-plus-passenger access; driver grants require `{ role: "driver", checksAttested: true }`; active assigned rides block driver demotion |
| `GET, POST /api/driver-access-application` | Read the signed-in passenger's own request and decision history, or submit a profile-only request with an empty `{}` body |
| `GET /api/admin/driver-access-applications?status=pending&search=&afterSubmittedAt=&afterId=` | Owner-only, 25-row paginated application list; status may be `pending`, `approved`, `declined`, or `all` |
| `PATCH /api/admin/driver-access-applications/{id}` | Owner-only decision: `{ decision: "approved", checksAttested: true }` or `{ decision: "declined" }`; approval requires confirmed email |
| `GET /api/me` | Current profile, Auth email, and the database-derived `pricingAdmin` flag |
| `PATCH /api/me` | Update the signed-in account name and phone; role is not writable through self-service |
| `GET /api/customer/drivers?pickupAt=ISO` | List opted-in drivers with hometown, languages, vehicle make/model/color, driving story, public aggregate rating, favorite order, and pickup-time availability; private plate and photo are excluded |
| `GET, PUT /api/customer/favorites` | Read or replace the caller's ordered list of up to 20 unique listed drivers; PUT body is `{ driverIds }` |
| `GET, PATCH /api/driver/directory-profile` | Read or update the driver's opt-in profile: hometown, languages, vehicle make/model/color, license plate, driving story, and profile photo |
| `POST /api/driver/directory-profile/photo-upload-url`, `POST /api/driver/directory-profile/photo`, `DELETE /api/driver/directory-profile/photo` | Request and finalize a private driver photo upload, or remove the photo |
| `GET /api/address?q=...` | Public, rate-limited street-address and named-place suggestions with Google Maps Platform or Geoapify place IDs; cached best-effort and guarded by a soft daily budget |
| `POST /api/route-quote` | Public, rate-limited route estimate; passenger and driver accounts can save a ten-minute quote only if priced completely and booking is enabled |
| `GET /api/bookings` | Customer ride history or a driver's open queue and assigned rides, including recurring series IDs, as allowed by RLS |
| `POST /api/bookings` | Create a customer ride request from a quote ID, idempotency key, and payment method, optionally with `requestedDriverId`; payment choice and dispatch snapshot commit atomically |
| `POST /api/bookings/{id}/payment-intent` | Create a server-priced card PaymentIntent for a pending ride; browser clients use the embedded Stripe form and Android uses Stripe PaymentSheet |
| `POST /api/bookings/{id}/checkout-session` | Disabled legacy endpoint; returns `410 native_checkout_required` |
| `POST /api/bookings/{id}/lifecycle` | Advance an assigned driver's ride through en route, arrived, in progress, and completed; Worker and database gates must both be enabled |
| `GET /api/bookings/{id}/driver-profile` | Return assigned driver's vehicle, license plate, and private photo access to the passenger on that ride |
| `POST /api/bookings/{id}/rating` | Submit one 1–5-star rating and an optional driver-only comment after the completed ride |
| `GET /api/driver/feedback` | Read comments left for the signed-in driver; comments are not public |
| `PUT /api/bookings/{id}/location` | Save the assigned driver's latest location point while tracking is enabled |
| `DELETE /api/bookings/{id}/location` | Clear the assigned driver's latest location point |
| `GET /api/bookings/{id}/tracking` | Return participant-authorized ride status, activity, fresh location, and route ETA |
| `GET, POST /api/bookings/{id}/messages` | Passenger owner or assigned driver on an active ride: read the latest 50 preset quick messages or send one (`{ templateKey, clientMessageId }`); gated by `RIDE_MESSAGES_ENABLED`, presets only, six messages per sender per minute, idempotent by client message ID |
| `GET /api/bookings/{id}/safety` | Passenger owner or assigned driver only: return a 4-digit boarding code and a signed trip-share link that expires after 12 hours; route labels are encrypted in the token |
| `GET /api/trip-share/{token}` | Public HTML page for a valid, unexpired share token: limited ride status, pickup and destination labels, driver display details, and pickup time; no passenger contact details or live coordinates |
| `POST /api/bookings/{id}/receipt` | Owner-only email receipt for a completed ride through Resend when `RESEND_API_KEY` and the account email exist; returns `503 email_not_configured` otherwise; no Stripe state change |
| `GET /api/account/export` | Signed-in user's own profile, email, and booking records as a JSON download |
| `POST /api/client-events` | Rate-limited first-party error and funnel event batches for Worker logs; messages are shortened and redacted for links, emails, and long tokens; optional throttled alert webhook for error events (event name and page only) |
| `GET /api/admin/operations` | Owner-only operations summary: active and pending rides plus payment, extra-time, and tip review queues |
| `POST /api/admin/operations/retry` | Owner-only retry of queued card hold releases, tip transfers, or queued refunds; does not start a new refund from an arbitrary ride (use the Stripe Dashboard) |
| `GET /api/address/reverse?lat=...&lon=...` | Reverse geocode coordinates inside the service area into a place for "Use my location" |
| `GET /api/driver/earnings` | Return provisional gross fare records and, when test tips are enabled, separate confirmed transfers to the driver's connected Stripe account |
| `POST /api/driver/route-estimate` | Signed-in driver only: road distance, ETA, and map geometry from a one-time origin to the pickup of an eligible pending or en-route ride, plus `offer` take-home math (passenger fare, booking fee, estimated Stripe fee, total fees, estimated pickup fee and approval state, take-home per hour over pickup drive plus trip, and take-home per mile for pickup, trip, and total); the origin is not stored |
| `GET, POST /api/support` | Read or create the signed-in user's account-level support tickets |
| `GET, POST /api/bookings/{id}/support` | Read or create the signed-in user's support tickets for an owned or assigned ride |
| `POST /api/support/assistant` | Send a signed-in rider's message to gated first-line AI support; safety/escalation is persisted to the owner queue |
| `GET /api/support/conversations/{id}` | Continue the signed-in rider's own support conversation |
| `GET /api/admin/support/conversations` | Read the paginated support queue as a database-provisioned owner |
| `GET /api/admin/tip-reconciliations` | Read up to 50 tip attempts requiring manual review as a database-provisioned owner; this does not change Stripe state |
| `GET /api/bookings/{id}/tip` | Read the signed-in passenger's optional tip status for a completed ride |
| `POST /api/bookings/{id}/tip-payment-intent` | Create a separate test-mode optional tip for a completed ride |
| `GET /api/driver/connect-account`, `POST /api/driver/connect-onboarding` | Read or start test-mode Stripe Connect onboarding for driver tip transfers |
| `POST /api/stripe/webhook` | Verify signed Stripe authorization, capture, cancellation, refund, and test tip events; this endpoint uses Stripe's signature instead of a passenger session |
| `POST /api/bookings/{id}/cancel` | Cancel an owned pending ride request from Customer mode |
| `POST /api/driver-response` | Accept or decline a request as an invited driver |
| `GET /api/driver/availability` | Read the driver's weekly schedule |
| `PUT /api/driver/availability` | Replace the driver's weekly schedule atomically |
| `POST /api/recurring-bookings` | Save a card-only schedule when enabled, otherwise returns `503` |
| `POST /api/recurring-bookings/{id}/cancel` | Cancel a previously created series; no new weekly series can be created while the gate is closed |
| `GET /api/map/{z}/{x}/{y}.png` | Same-origin Geoapify raster map tile proxy |

The quote request accepts `{ pickup: { placeId }, stops: [{ placeId }], destination: { placeId }, pickupAt, passengerCount }`; `stops` is optional and limited to three ordered intermediate stops. The Worker resolves canonical labels and coordinates from Geoapify, verifies that each selected point is in Ohio, Kentucky, or Indiana, requests the complete driving route, and prices it on the server. Multi-leg GeoJSON is flattened to a LineString for the map and saved with canonical stop snapshots. The fare response contains `stopCount`, `stopCharge`, `knownSubtotal`, `bookable`, and nullable `total`. Without a configured stop fee, a stopped route returns its known subtotal with `stopCharge: null`, `bookable: false`, and `total: null`; it cannot be booked. The browser cannot create or change quote rows.

Driver availability accepts one window per ISO weekday (Monday 1 through Sunday 7), using local `HH:mm` times in `America/New_York`. Windows cannot cross midnight. Queue visibility and both driver response decisions are checked against the saved availability window for that pickup. Recurring schedules use the same weekday numbering and timezone; their inclusive local date range is limited to 90 calendar days. Missing or repeated daylight-saving times are rejected. Each occurrence is created as an individual request and can be accepted separately. Cancelling the series cancels its pending occurrences; already accepted rides remain assigned.

Booking creation uses `create_booking_with_dispatch`, which atomically locks and consumes the owned quote, snapshots its route and fare, saves the payment choice and contact snapshot, and records the ordered requested-driver/favorites/fallback candidate list. Recurring creation uses the matching wrapper to do the same for each occurrence. Passenger and driver profiles can use Customer mode; the database ties each quote and ride to `auth.uid()` and checks ownership on later changes. Retrying with the same idempotency key returns the existing booking and dispatch snapshot. A second key cannot book the same quote. Only the next currently eligible candidate can read a queue row; candidate order is requested driver, ordered favorites, then the remaining directory-listed drivers. Acceptance rechecks the saved schedule and active ride overlap using the booking's stored duration. A decline advances the candidate and adds customer-visible dispatch activity. If no listed drivers remain, the pending request is atomically cancelled with the reason `No directory-listed drivers are available for this pickup time.` A card hold release is persisted for retry; retry processing runs during later authenticated booking activity and is not scheduled independently. If Stripe reports an already-succeeded intent, the ride is marked for reconciliation instead of treating the charge as a released hold. `cancel_booking` permits only the owner to cancel a pending request; an assigned ride cannot be cancelled through this endpoint.

RLS exposes passenger bookings to their owner, only the current offered request to its driver, and assigned rides to their assigned driver. The public directory returns only opted-in display names and driver IDs. Unassigned drivers do not receive passenger contact details, other driver names, or live locations. Driver tracking names use the same opt-in directory display name or `null`. Passenger contact is stored separately and becomes readable to a driver only after assignment. Route labels, coordinates, ordered stops, route geometry, pickup time, passenger count, and fare are stored with the quote and each booking. Pickup, stop, and destination points must be in Ohio, Kentucky, or Indiana.

When the payment migration is applied and Preview test secrets are set, a passenger can open Checkout for a pending single card ride. Checkout amount and currency come from the stored server fare snapshot; Stripe places a manual hold. A signed webhook must confirm the full matching authorization before the ride appears in the driver queue. Acceptance triggers capture of that exact amount, and a signed, deduplicated success event marks the ride paid; a browser redirect alone never marks a payment authorized or paid. A failed or expired hold stays out of the driver queue until the passenger retries or selects an arrival method. Weekly ride occurrences use the selected arrival method separately. For arrival methods, the assigned driver records receipt; only Stripe Dashboard activity confirms Tap to Pay itself. Pending ride cancellation releases an uncaptured card hold; post-capture refunds remain manual in the Stripe Dashboard. Payment attempts are stored in the non-exposed `private` schema, while booking payment method and status are visible only through the existing owner/assigned-driver booking policies.

### Safety, receipts, privacy, and operations endpoints

- `GET /api/bookings/{id}/safety` lets the passenger owner or assigned driver read a 4-digit boarding code and a signed share link. The boarding code is a pickup check aid, not identity verification. Sharing is optional. The link expires after 12 hours. The token is signed and its route labels are encrypted, so the URL does not show the addresses in readable form. The public `GET /api/trip-share/{token}` page shows limited ride status, pickup and destination labels, driver display details, and pickup time. It never shows passenger contact details or live coordinates.
- `POST /api/bookings/{id}/receipt` sends an email receipt for a completed ride only when `RESEND_API_KEY` and the passenger email exist. Without email setup it returns `503 email_not_configured`, and the web and Android apps keep print or share fallbacks. The endpoint does not change Stripe state.
- `GET /api/account/export` returns the signed-in user's own profile, email, and booking records as JSON. Account deletion is a request to `support@steadlane.now` with identity verification; it is not automatic.
- `POST /api/client-events` accepts small first-party error and funnel events for Worker logs. It rejects oversized or malformed batches, strips to allowed fields, and must not receive addresses, names, or tokens. Optional `ALERT_WEBHOOK_URL` sends operational alerts. The new `EVENT_RATE_LIMITER` binding allows about 30 batches per minute per IP.
- `GET /api/admin/operations` and `POST /api/admin/operations/retry` are owner-only. They show active and pending rides plus payment, failed extra-time, and tip review rows, and retry queued card hold releases, tip transfers, or queued refunds. The refund job submits refunds already queued in the database; the endpoint does not start an ad hoc refund. Use the Stripe Dashboard for a new refund.
- Address lookups with the same query may be cached best-effort for 12 hours. `ADDRESS_DAILY_LIMIT` sets a soft daily counter (default 5000; `0` disables). The counter is approximate and does not replace provider budget alerts.
- `GET, POST /api/bookings/{id}/messages` stores preset in-ride messages in the private `booking_quick_messages` table. Only the ride's passenger and assigned driver can read or send messages, and only while the ride is assigned, en route, arrived, or in progress for sending. Messages contain an allowlisted template key, sender role, and timestamp; free text is not accepted. Sending is capped at six messages per sender per minute and is idempotent by `clientMessageId`. The UI hides quick messages while `rideMessagesEnabled` is false. Apply `supabase/migrations/20261227000100_booking_quick_messages.sql` before enabling the switch.
- The web app and Android app have an English-default language selector with Spanish UI copy. The choice is saved in local storage on the web (`steadlane.locale.v1`) or app-private preferences on Android. Static and legal pages translate too; API values, addresses, and server-provided error text are not translated. Legal text says the English version controls if a translation differs.
- Saved places and quick pickup times are local-only client features. Driver statements can be exported as CSV in the web app and shared from Android. Error and funnel reporting is first-party only.

## Build and validation

Run the repository checks with:

```sh
npm test
npm run check
```

`npm test` runs the Node test files. `npm run check` adds two in-memory PGlite database runs, including simulated Stripe webhook events with no network access. The GitHub Test workflow runs `npm run check`. The package defines no build or bundling step; the Cloudflare Worker Builds path deploys `main` without running tests. Android checks use Gradle in the `android/` folder. Counts from old runs are in the dated notes below and do not describe the current branch.

## Historical readiness records

The sections from December 6 through 20 below are historical snapshots. They are kept for traceability. Statements about closed gates, missing legal pages, pending migrations, unavailable providers, and test counts may be out of date. Use the December 27 production state at the top, live checks, and [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md).

## Readiness record — 2026-12-06

This record separates local source checks from live settings. No production deployment, database migration, DNS change, email send, Stripe transaction, or Proxmox configuration change was made during this review.

### Verified

- The MacBook sync branch `codex/steadlane-macbook-sync` is based on `main` at `5b9e319`, the same commit as `origin/main`. It preserves substantial pre-existing local work. At the start of the Dec 6 reconciliation, `freebuff/83a0a14c40b0ad5dd5750efa` was six commits ahead at `063d00a` and differed from the complete local working tree in 37 paths. The local Worker and payment migration contain different edits, so the branches were not merged or replaced. GitHub PR #2 remains a draft on the older working-beta branch; PR #3 is the D1 implementation.
- After the local Worker fixes, `npm test` passes 82 tests. There is no `build` script; Wrangler 4.171.0 completes a local deploy dry run. Wrangler 4.36.0 completes a dry run but warns that it does not recognize the current `previews` block.
- The public Production `/api/config` endpoint returns HTTP 200 and reports `bookingRequestsEnabled: false`, `rideLifecycleEnabled: false`, and `stripePaymentsEnabled: false`. `/api/rates` reports provisional USD rates with `stopFeePerStop: null`. The page, manifest, and service worker return HTTP 200. This does not verify signed-in flows, database migrations, provider secrets, or dashboard settings.
- The local Worker now defaults `BOOKING_ENABLED` off. It gates new single and recurring rides, driver decisions, and arrival-payment receipt writes; public route estimates remain available and do not save passenger quote rows while the gate is off. Driver payment receipt routing is covered by a synthetic Worker test.
- Place-like searches combine autocomplete with Geoapify's structured `name`/`type=amenity` query. A live local search for “CVG airport in Cincinnati/Hebron KY” returned Cincinnati/Northern Kentucky International Airport as the first suggestion. A live local route estimate from CVG to Cincinnati Union Terminal returned HTTP 200, a provisional fare, and `bookingEligible: false` with the booking switch off. When routing rejects an area center as unreachable, one bounded retry uses only a same-label, same-source result whose ID matches the selected or canonical place and whose coordinates remain in-area; a synthetic regression covers provider ID aliases, decoys, and the stored route coordinates. This was verified on the local Worker only; Production has not been deployed.
- The browser now also reads `bookingRequestsEnabled` from `/api/config` and hides request/sign-in-to-request actions while that server gate is off. The Worker remains authoritative. The local route map stores its normalized route in the render closure, preserves the loading/error status nodes, and ignores stale tile failures after a rerender. Driver availability remains read-only until the saved schedule loads; a failed read offers a retry and cannot enable an accidental empty save.

### Product and data gates

- Fare values remain sample estimates and are not approved customer pricing. The stop fee is unset, so multi-stop rides cannot be booked. No owner/admin console exists; driver promotion is a privileged Supabase SQL action.
- No Lyft or Uber quote feed is used to set Steadlane fares. Uber's estimate endpoint requires approval, and its published API terms prohibit using Uber data to build competitive products, combine its data with competitors' data, or drive pricing algorithms unless expressly permitted in writing. Lyft's public Business materials describe dynamic upfront prices in its Concierge request flow and require an API client connected to an approved program; I found no public standalone quote feed. Revisit only with written vendor permission and confirmed data-use terms. See [Uber price estimates](https://developer.uber.com/docs/riders/references/api/v1.2/estimates-price-get), [Uber API terms](https://developer.uber.com/docs/riders/terms-of-use), [Lyft Concierge pricing](https://help.lyft.com/business/hc/en-us/articles/360018623194-Concierge-ride-fare-and-cancellation-policy), and [Lyft API client access](https://help.lyft.com/business/hc/en-us/articles/8587470351891-Managing-your-API-client-and-program-connections).
- The local migration directory contains only the initial booking and payment migrations. The later recurring-idempotency, driver-overlap, and ride-lifecycle migrations exist on the separate GitHub branch. Source review found the recurring-idempotency and driver-overlap migrations structurally compatible with the initial booking schema, but no live migration history or database schema was checked; the lifecycle migration also has no matching local Worker/UI integration. The local Stripe migration is a major rewrite under the same version as GitHub's older payment migration. Do not assume any hosted migration state or port/replay payment or lifecycle SQL without checking the live history and reconciling contracts.
- The local PWA now uses a new `steadlane-shell-v3` cache and a versioned app module URL (`?v=9`). Verify update behavior on installed mobile clients before relying on offline access.
- Source review found semantic landmarks, keyboard handling, focus styles, and responsive/dark-mode rules. No browser-based mobile, screen-reader, or visual regression check was run. Retention/deletion rules, production RLS state, monitoring/alerts, backups, and a restore exercise remain unverified.

### Email and infrastructure gates

- Nominet RDAP reports `steadlane.now` registered through 2027-12-01 with Namecheap and Cloudflare nameservers. Current apex MX points to Namecheap forwarding and the SPF record authorizes that forwarding service. No DMARC TXT record or sender subdomain records were found; common DKIM selectors checked were absent. No SPF/DKIM/DMARC alignment test has been run with Gmail or Outlook.
- The MacBook's current network has a residential Spectrum PTR. IP stability is not established. IPv4 TCP checks to an external MX on port 25 and authenticated submission on port 587 timed out from the MacBook network; SMTP reachability from the mail VM itself is untested.
- Proxmox VM 108 `steadlane-mail` is running on `vmbr0`; its VM-level Firewall option reports `No` although the virtual NIC has a firewall flag, no VM firewall rules are configured, and the guest agent is not running. Network isolation and public forwarding were not verified. Do not route public SMTP traffic to this VM until isolation, IP/PTR, and connectivity gates pass.
- Supabase custom SMTP settings, Stripe test keys/webhook, authenticated Production flows, and actual Gmail/Outlook delivery were not verified. Keep email confirmation enabled and do not invite external users until custom SMTP delivery passes Gmail/Outlook alignment checks. Self-hosted delivery is not ready on the observed residential network.

## Readiness update — 2026-12-07

This update supersedes the Dec 6 readiness record only where it reports newer live observations. No production deployment, database migration, DNS change, email send, Stripe transaction, or Proxmox configuration change was made.

### Verified

- The named-place search and bounded route retry are committed as `5f54c2e` on `codex/steadlane-macbook-sync`; the local branch head matches `origin/codex/steadlane-macbook-sync`, and the working tree was clean before this documentation update. The post-change test run passed 82 tests, and Wrangler 4.171.0 passed a deploy dry run. `npm run build` remains unavailable because `package.json` defines no `build` script.
- The ignored local `.dev.vars` file contains `GEOAPIFY_API_KEY` (presence checked without displaying its value). `git check-ignore .dev.vars` confirms the file is ignored. The local Worker returns HTTP 200 from `/api/config`; booking and Stripe remain disabled. The live CVG search and route checks are recorded above.
- Production `/api/config` and `/api/rates` returned HTTP 200 when queried with a browser-like user agent. The config reports booking, ride lifecycle, and Stripe payments disabled. Rates remain provisional with `stopFeePerStop: null`. A Python default user agent received HTTP 403 on a probe; the cause was not established, so this is not evidence of a browser-flow outage.
- Cloudflare's Production Worker secret-name listing contains `GEOAPIFY_API_KEY` and `SUPABASE_SECRET_KEY`; `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are absent. No secret values were read. Test-mode Stripe flows therefore remain unconfigured and were not exercised live.
- Supabase CLI 2.117.0 can list two account projects, including the project matching the checked-in Preview URL. This checkout has no `supabase/config.toml`; `supabase migration list` reported that no project ref was linked. Its local-version output was not treated as remote migration history. No database migration was applied, and hosted schema/history remain unverified.

### Email and local infrastructure update

- Nominet RDAP reports the domain expiration as 2027-12-01 and Cloudflare nameservers. Apex MX currently points to Namecheap forwarding, and apex SPF authorizes that forwarding service. No `_dmarc` TXT record or common DKIM selector records were found. Gmail/Outlook SPF, DKIM, and DMARC alignment remains untested.
- Two independent egress checks agreed on the public IPv4 address at one observation; that does not establish a stable or static address. The PTR identifies Spectrum residential service, does not match `steadlane.now`, and did not forward-confirm to the observed address.
- On Dec 7, TCP connections from the MacBook to an external MX on port 25 and to submission on port 587 succeeded. This verifies TCP reachability only: authenticated SMTP, TLS submission, delivery from the mail VM, and Gmail/Outlook delivery were not tested. This supersedes the Dec 6 port-timeout observation.
- The local Proxmox browser showed VM 108 `steadlane-mail` running with its guest agent not running and 2 GiB assigned. Its console is at Debian Installer disk partitioning with the 34.4 GB disk selected; the installer warns that proceeding will erase the selected disk. This does not verify that Stalwart is installed. No console input was sent. Do not write disk changes until the owner confirms the disk is disposable. Stalwart documents default limits totaling about 2.4 GiB on a 2 GiB host; review memory headroom and tune limits or allocate more before production. Network isolation, firewall rules, and public forwarding remain unverified; no VM or network settings were changed. See [Stalwart memory requirements](https://stalw.art/docs/install/requirements/).
- The owner wants self-hosted outbound transactional email. A LAN DHCP reservation only keeps the VM's private address stable; it does not make the ISP's public address static or change its PTR. The observed PTR is Spectrum residential, and static public IP/PTR control is unverified. Stalwart direct-to-MX delivery needs a static public IP with matching forward-confirmed reverse DNS and outbound TCP 25. Outbound-only mail does not require inbound TCP 25 or a new MX record, but Supabase Auth must be able to reach the server's authenticated SMTP submission listener on 587/STARTTLS or 465/implicit TLS. No router port forwarding has been configured. See [Stalwart system requirements](https://stalw.art/docs/install/requirements/) and [Spectrum static versus dynamic IPs](https://www.spectrum.com/business/enterprise/support/faq/internet/difference-between-static-and-dynamic-ip).
- Cloudflare email host records must be DNS-only; its standard HTTP proxy does not proxy SMTP. Caddy or Cloudflare Access may protect an HTTP admin UI, but they are not configured and do not replace the public SMTP submission path Supabase needs. Keep Supabase custom SMTP unset until the OS install is confirmed safe, the VM is hardened, ISP public-IP/PTR and port-25 egress gates pass, SMTP AUTH/TLS and strict anti-relay/rate limits are verified, and SPF/DKIM/DMARC plus Gmail/Outlook delivery alignment pass. Keep monitoring and off-host backup checks open as well. See [Cloudflare email DNS guidance](https://developers.cloudflare.com/dns/proxy-status/use-cases/) and [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

## Application and email review update — 2026-12-07

### Verified

- Supabase Auth custom SMTP is configured with a restricted Resend sending key for `steadlane.now`. All 13 Auth templates (signup confirmation, invite, magic link, email change, recovery, reauthentication, and account/security notifications) were saved in HTML form and showed successful dashboard saves. Security notification switches remain off. The dashboard preview was inspected; an earlier invite email arrived before this template redesign.
- A synthetic signed-out local browser flow found CVG by name, selected Cincinnati/Northern Kentucky International Airport, resolved Cincinnati Union Terminal, and returned a 14.2 mi, 20 min route with a provisional $35.52 estimate. Booking remained closed. The trip form was cleared after the check.
- Responsive visual checks at 375, 768, 1280, and 1920 CSS pixels showed no horizontal overflow. Light and dark layouts were inspected. Keyboard focus was visible, and address suggestions could be selected with the keyboard. Desktop and mobile Lighthouse audits each reported 100 for accessibility, best practices, SEO, and agentic browsing; performance was not measured.
- At the time of this earlier review, the checkout had no Android application, Gradle project, or Gradle executable. Android SDK platform 36 and platform tools were installed, but no Android device was attached and no native build had been produced. The later “Dispatch and rates implementation” update below records the native app and APK work that followed.

### Open findings and limits

- The app review scored 18/24 (Outpatient). The estimate-first signed-out planner is clear and the keyboard/responsive behavior held in the checked viewports. The main UI defect is that configuration failures can leave sign-in disabled without an explanation visible in the active view; the signup confirmation copy can also report mail setup as unconfigured after a successful SMTP setup.
- A source/security review found that Worker booking feature flags do not prevent a signed-in client with the current database grants from invoking the booking RPCs directly. Hosted grants and migration state were not queried. Treat this as a launch blocker; keep booking, lifecycle, and payment switches disabled until database-level authorization is fixed and verified against the hosted schema.
- The current schema and app do not implement an in-progress/completed ride lifecycle, live driver location/ETA, a driver earnings ledger, or passenger/driver support activity. Driver income must not be inferred from fare or payment receipts without an approved fee/refund/payout model.
- The new HTML templates were previewed in Supabase, but post-redesign Gmail and Outlook delivery plus SPF/DKIM/DMARC alignment were not tested. A delivered invite from before the redesign does not verify those new templates. No new email was sent during this review.
- Visual checks did not include 200% zoom or a screen-reader session. No performance profile, installed-PWA upgrade test, production signed-in flow, database migration, backup restore, or monitoring alert exercise was run.
- The owner chose Resend for Auth email after the earlier self-hosted mail investigation. The Proxmox mail VM findings above are historical and do not block the configured Resend route; do not describe self-hosted mail as the active delivery path.

## Dispatch and rates implementation — 2026-12-07

### Verified locally

- The Worker now exposes opted-in driver directory and ordered-favorites APIs, a driver directory-profile API, database-derived `pricingAdmin` in `/api/me`, and an owner rate update endpoint. Public `GET /api/rates` reads the database schedule when installed and falls back to the documented sample only when that RPC is absent. New quote rows save the database rate version; existing quote and booking fare snapshots are unchanged.
- Single and recurring ride creation use atomic database wrappers that save payment choice and the candidate snapshot with the booking transaction. Recurring requests may include the same optional `requestedDriverId`; each occurrence gets its own availability and fallback decision. Candidate order is requested driver, ordered favorites, then other listed drivers. RLS exposes only the current offer to its driver. Driver names in passenger or assigned-ride responses use opted-in directory display names only.
- Declines advance to the next candidate and add passenger-visible dispatch activity. A current offer stays visible to its driver after a card hold expires so the driver can decline; acceptance still requires a fresh hold. No remaining candidate cancels the pending request with a specific reason. Pending card release work is stored durably and retried during later authenticated booking history, cancellation, or final-decline activity. There is no scheduled retry worker; a release remains queued until a later request can process it. A Stripe intent already marked succeeded moves the ride to reconciliation review.
- Latest verification on 2026-12-07: `npm test` passed all 107 repository tests; `node --check` passed for `src/app.js`, `src/worker.js`, `src/booking-api.js`, `tests/worker.test.js`, and `tests/booking-api.test.js`; `git -c core.whitespace=cr-at-eol diff --check` passed, preserving the standard Windows Gradle wrapper line endings. Wrangler 4.171.0 deploy dry runs passed for the checked-in Production config and a temporary config derived from Preview settings. `npm run build` is unavailable because `package.json` defines no build script. Android debug and signed release APK builds passed; the APK signature and package metadata were verified. GitHub prerelease `v0.1.0-beta.1` contains the signed APK and SHA-256 sidecar, targeted at commit `33218b4`. No Android device was attached for runtime testing.
- The checked-in Worker switches remain `false` for booking, Stripe payments, lifecycle, tracking, earnings, and support in both default and Preview settings. Database feature rows default to false.

### Latest local UI and search checks

- The local Worker returned six suggestions for `q=CVG`, with Cincinnati/Northern Kentucky International Airport first and other nearby results retained. The airport alias is local source only; Production was not deployed. A current read-only Production query still returns three nearby places for `CVG` without the airport; the local alias must be deployed before it reaches the live site.
- The local browser was checked at 375, 768, 1280, and 1920 px with no horizontal overflow. Light and dark views were inspected, and keyboard ArrowDown/Enter selected a CVG result. A 320 px viewport could not be reached with the available browser tool (it remained at 375 px). Local `.dev.vars` now includes the existing Preview `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`; `/api/config` returns 200 and the sign-in screen is enabled. No signed-in flow was run.
- Latest mobile Lighthouse snapshot: Accessibility 100, Best Practices 100, SEO 100, and agentic browsing 100, with no failed audits. No 200% zoom or screen-reader session was run.
- Android uses Material 3 Compose and native navigation. Live-tracking and navigation surfaces use tinted translucent fills with solid fallbacks; dialog windows use Android's cross-window blur API. Same-window backdrop blur is not yet present, and the result has not been visually inspected on a device.
- The design review is recorded at `.unslop-anything/visits/2026-12-07-1842-steadlane.md`; true same-window Android blur remains an open dependency choice.

### Not verified

- `supabase/migrations/20261207084744_steadlane_live_rides.sql` has not been applied or executed against local or hosted Postgres. Its SQL, grants, RLS policies, private tables, `pg_cron` cleanup job, candidate dispatch, and durable release queue have not been exercised against a database. The stale-card decline regression is a source-level check only, not a PostgreSQL execution. The migration intentionally fails if pending bookings exist. Resolve that preflight and review the target migration history before applying it.
- `pricing_admin` is a DB-only field and defaults false. A project database owner must provision the intended account after migration; no production pricing or customer policy has been approved. All rate values remain provisional and only affect new quotes.
- No signed-in production/Preview flow, Stripe test authorization, release recovery against Stripe, post-redesign email delivery, or customer/driver booking flow was run. Do not enable any Worker or database feature gate until migration, access, operational, and product launch checks pass.
- Driver-list `available` is an instant-at-pickup signal because the endpoint receives `pickupAt`; dispatch is authoritative and rechecks the candidate against the saved route duration and active ride overlap before offering or accepting.
- Current local name-only check found `GEOAPIFY_API_KEY`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` in ignored `.dev.vars`; `SUPABASE_SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `RESEND_API_KEY` were absent there. Secret values were not read. This does not verify Cloudflare or Supabase dashboard credentials. Production and Preview feature switches remain disabled; no migration or deployment was run.
- Signed-in layouts, 200% zoom, screen-reader behavior, Android runtime appearance, and smaller-than-375 px browser widths remain unverified.

## Readiness update — 2026-12-08

This update records the launch-hardening release pushed to `codex/steadlane-macbook-sync` and deployed to the existing Production Worker at commit `920254d`. No database migration, account change, rate change, or feature-gate activation was made.

### Verified source and validation

- `npm test` passed all 123 tests. `node --check` passed for the Worker and changed test files; `git diff --check` passed.
- Wrangler 4.171.0 passed `deploy --dry-run` against both the Production and Preview configurations. `package.json` has no `npm run build` script; Wrangler's dry run compiled the Worker and asset bundle.
- Local Worker smoke checks confirmed the app shell, `/api/config`, `/robots.txt`, `/sitemap.xml`, branded 404, and the 1200×630 social image. All six feature switches were false. The CVG alias returns Cincinnati/Northern Kentucky International Airport first.
- At 390 px, the passenger planner and branded 404 had no horizontal overflow. A local Lighthouse run reported 100 Performance and Best Practices with no console errors.
- The existing Android release `v0.1.0-beta.2` remains aligned with the Android source; no Android files changed in this batch. Android runtime on a physical device remains untested.

### Production deployment verified

- The Worker was deployed with Wrangler `--keep-vars`, preserving existing dashboard variables and secrets. The top-level public Supabase configuration now matches the verified Production configuration. No secret values were read or printed.
- HTTPS root returned 200; HTTP returned 308 to HTTPS. HSTS, CSP, Referrer Policy, Permissions Policy, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff` are present on the checked response.
- `/robots.txt` and `/sitemap.xml` return 200; the sitemap lists only the public root. Unknown paths return a branded 404. Open Graph and Twitter metadata point to the PNG share image, which returns 200. The SVG favicon returns 200.
- Production `GET /api/address?q=CVG` returned Cincinnati/Northern Kentucky International Airport first. `/src/worker.js`, `/wrangler.jsonc`, and `/.dev.vars` returned 404.
- An anonymous root response set no cookies. The app has no analytics integration and uses session storage for authentication; no cookie banner was added. Reassess consent if nonessential analytics or tracking is introduced.
- Live Lighthouse on the Production URL reported Performance 98, Accessibility 100, Best Practices 100, and SEO 100; FCP/LCP 1.86 s, TBT 16 ms, CLS 0, transfer size 91,579 bytes, and no console errors. These values are one run and can vary with network and cache state.

### Remaining launch gates

- Production `/api/config` reports booking requests, ride lifecycle, tracking, earnings, support tickets, and Stripe payments disabled. Keep them disabled until the gates below pass.
- Privacy policy and Terms are still missing. Their operator identity/contact, jurisdiction, data retention/deletion, service scope, final pricing, cancellation/refund rules, and driver eligibility wording require owner decisions. No policy text or final rate was invented.
- Supabase migrations `20261207084744_steadlane_live_rides.sql` and `20261208000100_steadlane_admin_account_roles.sql` remain unapplied. The hosted schema must be reviewed and these database-side gates/security checks verified before enabling customer bookings, driver lifecycle, or role controls. No production account has been granted `pricing_admin`.
- Cloudflare has `GEOAPIFY_API_KEY` and `SUPABASE_SECRET_KEY` by name. `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are absent, so test payments and webhooks have not been exercised. Rates remain provisional and customer/payment policies are not approved.
- Resend/Supabase Auth invitation delivery was previously observed, but post-redesign Gmail and Outlook delivery plus SPF/DKIM/DMARC alignment remain unverified. The owner must provide or use test inboxes for those end-to-end checks.
- Monitoring alerts, backup restoration, authenticated Production booking flows, owner account role changes, 200% zoom, screen-reader use, and Android runtime behavior remain unverified.
- At the time of this launch-hardening update, the MacBook branch was synchronized. `main` and its main-only deployment workflow remain separate and stale; no merge or force-push was performed. Future automated deployment from this branch still needs a reviewed workflow and GitHub deployment credentials.

### Local database security review — 2026-12-08

- Prepared local changes to column-scope authenticated booking/contact/activity reads, calculate `isOwnRequest` through the caller-checked dispatch metadata RPC, omit passenger UUIDs from driver-only lifecycle/payment/response RPCs, and serialize dispatch/driver responses with account role changes. The account-role RPC also refuses to demote a driver with an active ride or pending offer.
- These source changes are not deployed. Both migrations remain unapplied, and no production state changed. The local Supabase stack could not be inspected because Docker/Podman is unavailable; the SQL has only source-level regression coverage and must still be executed and reviewed against a disposable Postgres/Supabase database before any migration approval.
- A read-only check in the linked Supabase dashboard confirms that only `20261115000100_steadlane_bookings` and `20261115000200_steadlane_stripe_payments` are applied. RLS is enabled on `bookings` and `booking_contacts`, but `authenticated` still has table-level `SELECT` and column-level access to `passenger_id` on both. No customer rows were requested by this permission check; the prepared migration removes those direct column grants.
- `npm test` passes 124 tests, including 69 Worker tests; `node --check` and `git diff --check` pass. Wrangler 4.172.1 Production `deploy --dry-run` passes. `package.json` still has no build script.
- Wrangler's attempted `deploy --dry-run --env preview` reports that no `preview` environment exists. This repository uses the separate `previews` configuration block; creating a Preview with `wrangler preview` would publish a Preview, so no Preview was created during this check.

### Mac validation update — 2026-12-08

- The local signup, profile-update, and database phone rules now agree: 7–15 digits, at least one nonzero digit, and constrained formatting. PostgreSQL testing caught and fixed a PL/pgSQL parser error in the live-rides pricing-key guard. The final migration counts JSON object keys in a separate guarded step. These source changes are not deployed or applied to Supabase.
- `npm test` passes 128 tests. `node --check` for `src/auth.js`, `src/worker.js`, and their changed tests, plus `git diff --check`, pass. This project has no `build` script; `npm run build` therefore fails with “Missing script: build”. Wrangler 4.172.1 `deploy --dry-run --config wrangler.jsonc` exits successfully. No Worker was deployed.
- Android `./gradlew --no-daemon assembleDebug` and `./gradlew --no-daemon assembleRelease` both pass. The current local release output is `android/app/build/outputs/apk/release/app-release-unsigned.apk`; `apksigner verify` confirms it is unsigned, and all four local `STEADLANE_RELEASE_*` signing values are absent. A signed GitHub beta release already exists at `v0.1.0-beta.2` on commit `05eaaba`; its 11,785,047-byte APK matches GitHub's SHA-256 digest, reports package/version `now.steadlane.app` / `0.1.0-beta.2`, and passes `apksigner verify` with one signer. That release commit is an ancestor of the MacBook branch, and the changes since it contain no Android file changes, so it covers the current Android source. This checkout did not publish a replacement release.
- An isolated Debian 13 Proxmox container with PostgreSQL 17.12 was prepared for migration rehearsal. Its network interface is removed and its test database uses UTF8 with a C-locale fallback plus minimal Supabase Auth shims. All four repository migrations applied in order. Synthetic checks passed for phone validation and trigger behavior, valid and invalid pricing payloads, the `pg_cron` cleanup job, and all six feature flags staying false before and after rollback. This does not verify the hosted Supabase stack or production configuration. No production migration or data was touched. The separate `mail` VM and existing Debian services were left alone.
- Read-only Production HTTP checks returned 200 for `/`, `/robots.txt`, `/sitemap.xml`, and `/404.html`; `/privacy` and `/terms` returned 404. HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` were present on the root response.
- Production `/api/address?q=CVG` returned six suggestions with Cincinnati/Northern Kentucky International Airport first, confirming the airport-name alias search is working live.
- Production booking, ride lifecycle, and payment gates remain off. The reviewed Supabase catalog still needs the pending live-rides and account-role migrations; the live database has not been changed. Before enabling these features, resolve pricing-admin bootstrap, add staff handling for support tickets, and define/implement driver vetting. Signed-in production flows, Resend delivery alignment to Gmail/Outlook, and production configuration remain unverified. The user previously reported that a Supabase invitation email was delivered through Resend; that report does not verify all templates or provider alignment.

## Mac readiness update — 2026-12-09

This update records checks from the MacBook checkout at `aa87631` on `codex/steadlane-macbook-sync`. The working tree was clean before this documentation update. No Worker deployment, Supabase migration, feature-gate change, account change, Stripe payment, or rate change was made.

### Verified on this Mac

- `npm test` passed all 128 tests. `package.json` defines only the `test` script, so `npm run build` fails with `Missing script: "build"`; this checkout has no separate npm build command.
- `npx --no-install wrangler deploy --dry-run` passed with Wrangler 4.172.1 and compiled the Worker plus its static asset bundle. Android `./gradlew :app:assembleDebug` passed. These are build checks, not device testing or a production deployment.
- Production `/api/config` reports booking requests, ride lifecycle, driver tracking, earnings, support tickets, and Stripe payments disabled. `/api/rates` remains provisional. Anonymous `GET /api/bookings` returns 401. No signed-in production flow was run.
- The read-only Production audit confirmed only `20261115000100_steadlane_bookings` and `20261115000200_steadlane_stripe_payments` are applied; the live-rides and account-role migrations are pending. It found `advance_booking_ride_status(uuid,text)` is a `SECURITY DEFINER` RPC executable by `authenticated`, writes the separate `ride_status` field, and has no lifecycle-gate check. The pending live-rides migration now conditionally revokes API execution from `PUBLIC`, `anon`, `authenticated`, and `service_role` in the same transaction that creates the database gates. This source change has not been applied or verified against the hosted ACL.
- The payment gate remains card/Stripe-specific, matching `STRIPE_PAYMENTS_ENABLED` in the Worker. Manual on-arrival payment selection and receipt remain behind the booking gate, as in the existing Worker and migration tests. Changing that policy would need an owner decision before any feature activation.
- The Android driver queue and earnings screens check their server configuration gates and show closed states before requesting data when those gates are false. The Worker maps other unclassified Supabase failures to the generic “A connected service could not complete the request” response. A signed-in driver failure was not reproduced, so the reported message’s exact cause remains unverified.

### Still blocked or unverified

- The cloud read-only audit supplied on Dec 9 confirms that migrations `20261207084744_steadlane_live_rides` and `20261208000100_steadlane_admin_account_roles` are unapplied in Production. The local CLI still cannot authenticate for migration history or test the hosted ACL. No migration was applied.
- The disposable Proxmox migration container could not be rechecked in this session: its console returned an authentication error and the terminal detached. The earlier isolated rehearsal recorded above remains evidence from that prior run, not a new verification today.
- No Android emulator or device was attached. The APK built, but Android visual behavior, signed-in driver queue/earnings, dark mode, touch behavior, and large-text layouts were not exercised on-device.
- The public Production `/api/config` endpoint returned booking, lifecycle, tracking, earnings, support, and Stripe switches as false on Dec 9; the Cloudflare dashboard settings themselves were not inspected. The Supabase audit reports no database feature-flag table yet. The RPC revoke, leaked-password protection, migration ACLs, recovery/monitoring, backup restore, driver qualification, support operations, final pricing/policies, and Gmail/Outlook delivery alignment remain launch gates as recorded above.

### Web and Android visual refresh — 2026-12-09

- The route map and fare summary are more prominent on the web and Android; driver offers show fare and direct pickup distance more clearly, with saved route geometry when available. Mobile trip addresses now stack under their labels. Complete fare quotes no longer show the incomplete-fare warning or a duplicate known-subtotal row. These changes preserve provisional pricing and the disabled booking/payment controls.
- The web app shell and service-worker cache advanced to app/style v13 and shell v8. Local CVG airport-name search and a CVG-to-Cincinnati route rendered successfully at 390px; the route was 14.2 miles / 21 minutes with a provisional $35.92 estimate. No booking was submitted. Lighthouse mobile scored 100 for Accessibility, Best Practices, SEO, and Agentic Browsing (54 checks passed, 0 failed); mobile and desktop viewport checks showed no horizontal overflow.
- `npm test` passes all 128 tests; JavaScript syntax checks, 336 unique HTML IDs, cache URL consistency, and `git diff --check` pass. Wrangler `deploy --dry-run` passes. `npm run build` remains unavailable because no build script is defined. Android `test assembleDebug` passes; the Android unit-test task has no test sources, and no emulator/device was attached.
- Commits `844a262` and `c16ae5a` are pushed to `codex/steadlane-macbook-sync`. GitHub Actions run `48423861957` built the debug and signed release APKs and verified both signatures. The [Android beta.5 release](https://github.com/saappleg/steadlane/releases/tag/v0.1.0-beta.5) contains both APKs. Android beta.3 and newer use the current signing identity; beta.2 and older must be uninstalled before installing a signed release.
- Historical (December 9, 2026): this visual refresh was not deployed to the Production Worker at that time. Production feature switches were off then; see the December 27 state above. The local pending migration now conditionally revokes `advance_booking_ride_status`, but that fix is not applied or verified against the Production ACL. Hosted signed-in flows, leaked-password protection, support operations, backup restoration, driver qualification, final pricing/policies, and Gmail/Outlook email alignment also remain unverified. GitHub Actions emitted non-blocking deprecation warnings for the workflow's existing action versions.

## Driver access applications — 2026-12-09

- Passenger accounts can request driver portal access using the name and email already on their account; the request accepts no documents or free-text claims. Applicants can read only their own pending, approved, or declined status and bounded decision history. A declined request can be resubmitted.
- Only a signed-in `pricing_admin` can list or review applications. Approval requires a confirmed account email and an explicit owner attestation that the off-app driver's license, insurance, and background checks are complete. The same attestation is required for direct driver-role grants through Account access. An administrator cannot approve their own application or grant themselves driver access; another administrator must take that action. Passenger-only role changes do not require it. No documents are collected.
- Approval grants the Steadlane driver application role and records the owner attestation. It does not itself perform screening or establish legal authorization to provide rides. Directory visibility remains a separate driver opt-in and stays off by default.
- Application submissions/reviews and direct role changes write to `private.driver_access_audit_events`. The table is RLS-enabled and inaccessible to `PUBLIC`, `anon`, `authenticated`, and `service_role`; only owner-level database access can inspect it. Applicant APIs return only that applicant's own application history. A read-only owner review query is:

  ```sql
  select id, application_id, target_account_id, actor_id, event_type, source, outcome,
         checks_attested, attested_by, attested_at, created_at
  from private.driver_access_audit_events
  order by created_at desc, id desc
  limit 100;
  ```

## Owner launch decisions and remaining gates — 2026-12-09

- The owner chose in-app electronic checkout only for Ohio, Kentucky, and Indiana, and requires embedded/native checkout rather than a browser handoff. At that time the code still offered cash and other arrival methods and its Stripe Checkout opened externally. Later changes moved rides to embedded card checkout; check current source before assuming the old gaps remain.
- Keep weekly requests off at launch until each pickup has passed a Stripe test checkout and driver dispatch check. Each ride requires a separate authorization.
- Tips are planned only after a ride completes, with the full tip assigned to the driver and Steadlane covering processing fees. Stripe Connect, transfers, refunds, and reconciliation do not exist in this checkout. Tips remain disabled; a per-ride tip cap is still undecided.
- The driver profile is planned to include hometown, languages, vehicle make/model/color, a short reason-for-driving story, and a private driver photo. The plate may be shown only to the passenger assigned to that driver. Current directory profiles contain only an opt-in display name; none of these profile or photo fields are implemented.
- The owner requested 1–5-star ratings, with an aggregate rating shown publicly and written comments visible only to the driver. There is no rating or comment schema or flow yet.
- The owner chose 24/7 support hours and requested an AI support agent with direct owner escalation. Current support only lets a rider create and read their own ticket; there is no AI agent or owner review queue. Define what trip/account data an AI provider may receive and the escalation/response expectations before enabling support.
- Driver offers can show a one-shot straight-line distance to pickup; the booking already carries routed trip distance/time, but Android does not display those values yet. There is no home-base setting or reservation travel-risk alert. The active-ride location service must remain limited to the passenger on that specific ride; reservation awareness needs a separate opt-in flow.
- Private driver-photo upload is approved for implementation. No photo, license, insurance, or background documents are currently stored by the application. The separate owner attestation continues to record off-app checks; it is not automated vetting.
- Current local validation: `npm test` passes 135/135; JavaScript syntax checks and `git diff --check` pass; `npx wrangler deploy --dry-run` passes; Android `:app:testDebugUnitTest :app:assembleDebug` succeeds, with the unit-test task reporting `NO-SOURCE`. No emulator or device is attached. A local Worker check returned six CVG suggestions with Cincinnati/Northern Kentucky International Airport first, and all six feature switches were false. No SQL migration or production deployment was run.
- Latest read-only Production HTTP check: HTTP redirects with 308 to HTTPS; HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` are present. `/robots.txt`, `/sitemap.xml`, and `/404.html` returned 200. `/privacy` and `/terms` still returned 404.
- Historical (December 9, 2026): production was not ready to accept rides then. The supplied read-only Supabase audit found migrations `20261207084744` and `20261208000100` pending, and the driver-access migration `20261209233406` was also unapplied. Production privacy and terms routes returned 404 at that check. Today those routes exist; recheck the live migration ledger, grants, Auth settings, policies, support coverage, and backups before changes.

- The [Ohio driver-qualification statute](https://codes.ohio.gov/ohio-revised-code/section-4925.04), [Ohio TNC permit rule](https://codes.ohio.gov/ohio-administrative-code/rule-4901%3A2-23-03), and [Ohio insurance requirements](https://codes.ohio.gov/ohio-revised-code/section-3942.02), [Kentucky's current TNC regulation](https://apps.legislature.ky.gov/law/kar/titles/601/001/113/), and the [Indiana TNC permit overview](https://www.in.gov/dor/files/gb301.pdf) and [TNC permit application page](https://secure.in.gov/dor/tax-forms/other-forms/motor-carrier-forms-and-applications/) identify requirements that this low-data app request does not satisfy. Before paid rides are enabled, confirm Steadlane's operator permits and the applicable driver screening, license, insurance, vehicle, record-check, and operational requirements in each service jurisdiction, then implement and verify that process. The Indiana bulletin is an agency overview, not a substitute for checking current law.
- The pending live-rides migration `20261207084744`, account-role/audit migration `20261208000100`, and driver-access application migration `20261209233406` must be reviewed and applied in that order only after confirming the target migration history. None of these changes has been applied to Production. No local `psql`, Docker, or Podman is available to rehearse the new SQL; its tests are source-level checks only.
- Historical (December 9, 2026): the pre-change local baseline was 128 passing tests; after that implementation, `npm test` passed 135 tests. Production `/api/config` then reported booking, lifecycle, tracking, earnings, support, and Stripe switches off. Production `/privacy` and `/terms` returned 404 at that check. Those observations are out of date; use the December 27 state.

## Local readiness update — 2026-12-10

Historical (December 10, 2026): this entry superseded the Dec 9 planning bullets where they described driver profiles, feedback, tips, support, route estimates, or reservation monitoring as not yet implemented. At that time the branch contained those flows, the database migrations were pending, and Worker/database gates were closed. Production now runs several of these features; see the December 27 state.

- The passenger app supports an opt-in driver directory, requested-driver selection, ordered favorites, aggregate one-to-five-star ratings, and post-completion comments visible only to the driver. Driver profiles include vehicle make/model/color/plate, hometown, languages, a short driving story, and a private photo; the plate/photo are limited to the assigned passenger. Driver enrollment and direct role grants require an owner attestation for off-app license, insurance, and background checks. The app does not perform that screening.
- Drivers can see a routed pickup estimate when available alongside the passenger route and provisional gross fare. A separate optional reservation monitor stores a driver's home base encrypted on that phone and checks upcoming reservations while a foreground location service is running. It checks every five minutes or after roughly 1 km of movement, recomputes pickup time after each route response, and reports when an estimate is unavailable. It needs precise location and notification permission. It cannot detect Uber/other-app activity; traffic, force-stops, battery limits, loss of signal, and denied permissions can prevent or stale warnings. It is not a guarantee of on-time arrival.
- Embedded web card entry and Android Stripe PaymentSheet are implemented in source. Weekly requests stay closed. Tips can be offered only during or after an active/completed ride and require payment, tip-intake, and settlement gates. The settlement worker has its own test-only gate so it can drain paid tips after new tip intake or ride payments are switched off; keep settlement on until the transfer queue is drained. Payment-failed cards reuse the same Stripe PaymentIntent; only a Stripe-confirmed cancellation can start a replacement attempt. Test-mode Connect settlement has a bounded retry queue, idempotent transfers, separate driver reporting, and an owner read-only reconciliation queue. No Stripe test Connect payment/transfer/refund has been executed. At that time payment, tips, and settlement switches were off; production now has payments and tips on, with tip settlement off. The code's $100 safety ceiling is not an approved customer tip policy.
- The local app includes AI first-line support, an owner review/reply queue, and safety escalation. Its Worker switches are off, hosted AI/Resend delivery is unverified, and no human response-time promise has been set. A 24/7 submission channel is not proof of 24/7 human coverage; the app directs emergencies to 911.
- Six Supabase migrations remain to be checked against the live ledger and applied in dependency/timestamp order: `20261207084744`, `20261208000100`, `20261209233406`, `20261210023500`, `20261210023501`, and `20261210023502`. No migration was applied here. The last supplied Production audit found only the two November migrations applied, no feature-flag table, and an authenticated-callable legacy `advance_booking_ride_status` path. The local live-rides migration now closes that legacy path when lifecycle is off, but Production has not received or verified the fix. The MacBook Supabase CLI reports `LegacyProjectNotLinkedError`; the live migration ledger was not queried in this pass.
- Validation on the local checkout: `npm test` passed 159/159; Android `./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug` succeeded; Wrangler 4.172.1 `deploy --dry-run` read 3,443 assets and passed with all Worker feature switches false. A local Worker/browser smoke check passed at 390×844 light/dark and 1280×900 without horizontal overflow or console errors. The Android debug APK installed and opened in the emulator; only the signed-out guest ride-planning screen was visually checked. Focused reservation-monitor tests cover delayed route responses and unavailable estimates. No live booking, signed-in passenger/driver flow, real location-monitor lifecycle, Stripe action, or SQL migration was exercised. `npm run build` is not defined in `package.json`.
- Production's most recent read-only check reported booking, lifecycle, tracking, earnings, support, and Stripe switches false and had HSTS/security headers; `/privacy` and `/terms` returned 404. Resend DNS records are present, but provider verification and aligned Gmail/Outlook delivery are unproven. No code was deployed and no production setting was changed.

Historical status (December 10, 2026): production was **not ready to accept rides** at that time. That date is past; production gates are now open as listed in the December 27 state at the top. Re-check permits, insurance, screening, support coverage, and policies before further expansion.

## Launch preparation · December 19, 2026 (historical)

Use Node 22 or newer for the repository checks. Run `npm ci` and `npm run check`. The latter runs the Worker and client tests followed by an in-memory PostgreSQL rehearsal. The rehearsal uses PGlite with minimal Auth, Storage, migration-ledger and cron fixtures. It executes the cleanup SQL directly. Hosted scheduling, actual email delivery, database drift and recovery still require separate verification.

The support migration now reads the existing conversation and message into a single record for safe retries. The public pages link to support@steadlane.now and privacy@steadlane.now. Confirm both inboxes receive mail before launch. Closed booking previews can show provisional local rates during a pricing outage. With BOOKING_ENABLED=true, a missing or unreachable schedule blocks estimates. Check the upstream pricing RPC separately even when preview rates are visible.

### Production checklist

1. Verify the project identity and run [the read-only audit](supabase/launch-audit.sql) as the database owner. Review all result sets and count notices. Compare with a restored, isolated copy. Resolve any duplicate payment tables, unexpected grants, legacy functions and pending rides before applying migrations. Establish a tested recovery point first.
2. On the copy, apply only missing migrations in timestamp order. Verify grants, row policies, disabled flags and cron execution with real Supabase services. Test passenger, driver and owner roles independently. Repeat the audit after any approved production migration.
3. Verify sign-in, reset and delivery alignment. Exercise the complete ride, cancellation, capture, refund, tip, escalation and reconciliation paths in test mode. Verify real-time tracking stops at completion and cancellation. Keep weekly bookings closed.
4. Use separate test and paid environments. Check the Worker, database and webhook mode together. Never substitute live keys into the test deployment.
5. Approve operating coverage, driver screening, fares, tax treatment, refunds, support coverage, data retention and final policies. Verify the deployed planner, rates, privacy, terms, 404, alerts and rollback before opening customer access.

### Historical closed beta access handoff · before the December 19 migration

Production was resumed on December 19. The hosted migration ledger still has only the two November entries. An authorized temporary EXECUTE revocation for authenticated users was verified on the nine functions below. It is an access change outside the migration ledger. Include that state in any rehearsal. Compare effective privileges again after migrations, which can regrant access. Keep the legacy ride-status function disabled permanently. Restore other calls individually only once their database gates and role checks have passed. The two payment-attempt tables have distinct dependencies. Preserve both until reconciliation is complete.

- `advance_booking_ride_status(uuid,text)`
- `cancel_booking(uuid)`
- `cancel_recurring_booking_series(uuid)`
- `create_booking_from_quote(uuid,uuid)`
- `create_recurring_bookings_from_quote(uuid,uuid,smallint[],date,date,time without time zone)`
- `mark_booking_payment_received(uuid)`
- `prepare_booking_checkout(uuid)`
- `respond_to_booking(uuid,text)`
- `set_booking_payment_method(uuid[],text)`
