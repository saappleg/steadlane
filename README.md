# Steadlane

Steadlane is a passenger ride-request beta hosted as a Cloudflare Worker with static assets. Supabase Auth and Postgres store accounts and booking data; Geoapify provides address and named-place search, place details, driving routes, and map tiles.

This is an early beta. Fare rates are provisional sample values. For a single ride, test-mode Stripe Checkout places a card authorization when the passenger books; Steadlane captures that held amount after a driver accepts. Cash, Cash App, Venmo, Zelle, Tap to Pay through the Stripe mobile app, and Other are collected on arrival and recorded by the driver. Weekly rides use an arrival method for every occurrence. Payment choices require the draft payment migration to be applied, and Stripe Checkout stays disabled until test credentials are configured in Preview. A ride is not confirmed until a driver accepts it.

## Current fare estimate

The Worker calculates the estimate using `src/pricing.js`; public `GET /api/rates` returns the current sample schedule:

- $3 base fare
- $1.80 per mile
- $0.30 per driving minute
- $8 minimum subtotal
- $1 booking fee

The passenger sees the quote as provisional. Approve the fare schedule before describing estimates as final customer prices.

`stopFeePerStop` is currently `null`; no stop fee is assumed. Estimates with intermediate stops show the known subtotal and `bookable: false`, with a null total, until a fee is explicitly configured.

## Ohio, Kentucky, and Indiana beta area

The current beta accepts pickup, intermediate stop, and destination locations in Ohio, Kentucky, and Indiana. Search covers street addresses and named Geoapify places, including amenities such as airports. For place-like queries, common point-of-interest terms trigger a structured Geoapify `name` search using `type=amenity`; other queries use it when autocomplete has no valid clear address result. A trailing `in <location>` phrase is removed from the name query only when it ends in OH, KY, IN, or a full state name. Both result sets are filtered to the United States and service area. Before requesting a route or fare, the Worker checks each selected place against Geoapify's canonical state and country details. A suggestion outside the three-state area cannot be used to request a ride.

## Account model

- Anyone can create a passenger account with email and password.
- Email confirmation stays enabled. Set the Supabase Auth Site URL and redirect allowlist to the deployed Steadlane origin. Add the local Wrangler origin when testing locally.
- Supabase Auth custom SMTP is configured with Resend for `no-reply@steadlane.now`. Keep email confirmation enabled; disabling it would let a user register an address they do not control. Verify delivery to the intended mailbox before inviting an external passenger or driver. See [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and [email/password auth](https://supabase.com/docs/guides/auth/passwords).
- New profiles always start with the `passenger` role. Signup metadata can set the passenger's name and phone, but cannot set a role.
- Invite drivers through Supabase Auth after checking email delivery. Once the account email is confirmed, a verified owner can search for the account under **Account → Account access** on the website/PWA or Android app and choose **Passenger only** or **Driver + passenger**. New accounts remain passenger-only by default.
- The `driver` role enables both customer and driver modes. Setting this role only grants Steadlane app access; it does not verify a driver's license, background check, insurance, or other qualification. The current schema has no driver-vetting status.
- The account controls use owner-only database functions and cannot be used by ordinary passenger or driver accounts. The required `supabase/migrations/20261208000100_steadlane_admin_account_roles.sql` migration depends on the live-rides migration and is prepared but unapplied. Do not rely on account controls in a hosted environment until the migration and verified owner permission have been configured there.

## Supabase project setup

Public address search, route estimates, fare rates, and map tiles work without Supabase configuration or passenger sign-in. The checked-in Preview values in `wrangler.jsonc` point to the Supabase project supplied for this beta; confirm it is intended for Preview/test data before applying migrations or entering ride details. The checked-in top-level production values are placeholders, while Cloudflare's live Production settings are separate. On 2026-12-06 the public production `/api/config` endpoint returned configured public Supabase settings; that does not verify its secrets, Auth settings, or database migration state. To enable accounts, configure the Supabase project URL and publishable key, then:

1. Replace the two clearly marked public placeholders in `wrangler.jsonc`: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. The URL and publishable key are returned by `/api/config`; the publishable key is intended to be public and is protected by Postgres grants and row-level security.
2. In Supabase Auth, enable email signups and email confirmations. Configure Site URL and the deployed and local redirect URLs. Resend custom SMTP is configured for `no-reply@steadlane.now`; verify each flow's delivery before using it with external addresses.
3. Apply `supabase/migrations/20261115000100_steadlane_bookings.sql` once as the project database owner. The migration is the source-controlled schema definition. For a one-time setup, paste the full file into the Supabase SQL Editor and run it. If the repository is initialized with the Supabase CLI, link it to the project and use `supabase db push` to apply the tracked migration.
4. Confirm that the migration created the Auth signup trigger and the `profiles`, `ride_quotes`, `driver_weekly_availability`, `booking_series`, `bookings`, `booking_contacts`, and `driver_responses` tables. Every public table enables RLS. The migration explicitly grants only the Data API permissions each role needs; new public tables are not automatically exposed by current Supabase defaults.
5. Review `supabase/migrations/20261115000200_steadlane_stripe_payments.sql` before applying it to the intended test project. It adds the payment method, authorization/capture, driver receipt, and signed webhook processing paths. The local checkout does not establish whether this migration is applied to any hosted project; verify the live migration history and schema before applying it.

The new `supabase/migrations/20261207084744_steadlane_live_rides.sql` is pending and unapplied. It adds closed-by-default database feature gates, lifecycle/tracking/support/earnings data paths, directory visibility, ordered favorites, candidate dispatch, and a provisional database rate schedule. Inspect the target project's migration history and existing data before applying it; the migration deliberately stops if pending ride requests remain. `pricing_admin` defaults to `false`; a project database owner must explicitly provision the verified owner account after applying the migration.

The follow-on `supabase/migrations/20261208000100_steadlane_admin_account_roles.sql` depends on that live-rides migration. It adds owner-checked account search and role-update RPCs, but has not been applied to local or hosted Postgres. Confirm the hosted migration history before applying either pending migration. This source change does not enable any Worker or database feature switch or change any account role.

The signup trigger copies only validated `full_name` and `phone` metadata into a profile. It always writes role `passenger`. Profile updates are limited to the name and phone columns.

## Cloudflare configuration

`wrangler.jsonc` points the Worker at `src/worker.js`, binds the root static asset directory as `ASSETS`, and runs the Worker first for `/api/*`. `.assetsignore` is an allowlist so tests, migrations, README, workflows, Wrangler config, and the Worker implementation are not public assets. It includes the browser app modules, PWA files, and Steadlane icon. The service worker bypasses `/api/*`; API data is never cached for offline use.

Cloudflare Rate Limit bindings enforce approximate per-IP limits: 30 location searches per minute, 8 route estimates per minute, and 120 map tiles per minute. Cloudflare documents that these counters are approximate and per location, so a short burst may exceed the limit. Place-like queries make one additional structured Geoapify geocoding request; each Geocoding or Autocomplete request costs one credit, so those searches use up to two credits. If routing returns Geoapify's specific no-road-edge error, the Worker can make up to five additional name searches for named route points and retry routing once. The edge limiter counts one `/api/address` request, so a client at its limit can trigger up to 60 provider requests per minute. Production and Preview use separate namespace IDs. All namespace IDs must be unique within the Cloudflare account; verify the production and Preview IDs do not collide with other bindings before deploying. Rate Limit bindings require Wrangler v4.36.0 or later. This configuration's `previews` block was dry-run validated with Wrangler v4.171.0; v4.36.0 warned that it did not recognize that block. Pin a Wrangler version that supports the checked-in Preview configuration for reproducible builds. See [Cloudflare Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [Geoapify Geocoding](https://apidocs.geoapify.com/docs/geocoding/), [Geoapify Routing errors](https://apidocs.geoapify.com/how-to/routing/handle-unreachable-waypoints), and [Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/).

Replace the public placeholders in `wrangler.jsonc` before deploying. Set the service credentials as Cloudflare Worker secrets; do not commit them or send them in chat:

- `GEOAPIFY_API_KEY` — Geoapify key with access to autocomplete, place details, routing, and map tiles.
- `SUPABASE_SECRET_KEY` — Supabase `sb_secret_...` key. The Worker uses it for server-calculated quote inserts, narrowly allowlisted Stripe session/webhook/payment-release RPCs, and server-calculated ETA writes. It is not returned by `/api/config`, is never used by browser code, and is not used for passenger/driver reads or ride changes. It remains a powerful project credential if compromised; protect and rotate it like any other server secret.
- `STRIPE_SECRET_KEY` — a rotated Stripe test-mode secret beginning `sk_test_`. The Worker rejects live-mode keys. Never place this secret in browser code, GitHub, or chat.
- `STRIPE_WEBHOOK_SECRET` — the signing secret for the Stripe test-mode webhook pointed at `/api/stripe/webhook`.

`BOOKING_ENABLED` is a separate Worker variable. Leave it unset or set it to `false`; the Worker requires the exact string `true` before it accepts new rides, recurring rides, driver decisions, or arrival-payment receipt writes. Keep it off until the booking and operational launch gates are approved. Public estimates remain available and are not stored as passenger quotes while booking is off.

Payment options require the `steadlane_stripe_payments` migration before ride requests can save a method. Keep `STRIPE_PAYMENTS_ENABLED=false` in the checked-in Wrangler settings. Set it to `true` only in the Preview Worker after reviewing and applying the migration to the intended test project and configuring all three payment secrets (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `SUPABASE_SECRET_KEY`). The app reports card payments enabled only when those test-mode credentials are present and Stripe Tax remains off. Keep payment secrets in Cloudflare Preview; do not configure production secrets for this beta. Configure a Stripe test-mode webhook for `/api/stripe/webhook` and subscribe to `checkout.session.completed`, `checkout.session.expired`, `payment_intent.amount_capturable_updated`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, and `charge.refunded`.

Card authorization is requested while booking a single ride, and the saved fare is captured after acceptance. Stripe may expire an uncaptured authorization after seven days; if that happens before acceptance, the passenger must retry the authorization or choose an arrival method. The driver queue shows a card ride only after Stripe confirms the matching manual authorization. If the accepted ride’s hold can no longer be captured, the passenger can authorize a replacement through Checkout. Cancellation of a pending card ride releases its open hold. Refunds after capture are manual in the Stripe Dashboard. If Stripe reports a successful charge for an old or no-longer-current attempt, the ride is marked for reconciliation and the app blocks another payment until reviewed.

Pause the Preview Worker for the full payment-migration run. It locks the bookings table while checking for active rides and stops if any pending or assigned rides exist. Resolve those rides through the current flow before applying the draft; it does not guess payment methods for existing requests. Cancelled historical rides are marked as cancelled for payment status.

Arrival methods are Cash, Cash App, Venmo, Zelle, Tap to Pay in the Stripe Dashboard mobile app, and Other. For those methods the driver marks the payment received; Steadlane does not verify transfers made in another app. Tap to Pay is collected as a live payment in the Stripe mobile app; the app does not support test mode or show test data, so it cannot be exercised through the test connection in this preview. The Steadlane receipt is a driver confirmation, not a Stripe transaction reconciliation.

Stripe Tax is not enabled by this beta. Setting `STRIPE_AUTOMATIC_TAX_ENABLED=true` keeps Checkout unavailable until a later tax implementation is reviewed. Before adding it, confirm where Steadlane is registered to collect tax and verify the correct product tax code, tax behavior, and location basis with a tax professional. Stripe Tax uses customer location and product tax configuration to calculate tax. See [Stripe Tax registrations](https://docs.stripe.com/tax/registrations), [automatic tax settings](https://docs.stripe.com/tax/checkout), and [tax calculation inputs](https://docs.stripe.com/tax/invoicing).

The Geoapify key is sent only from the Worker to Geoapify. Map tiles are served through `/api/map/...`; the page displays Geoapify, OpenMapTiles, and OpenStreetMap attribution as required by the [Geoapify map tile documentation](https://apidocs.geoapify.com/docs/maps/).

`STOP_FEE_CENTS` is an optional positive integer Worker variable. Leave it unset until the stop fee is approved. If configured, the Worker adds that fee for each stop before reporting a total or allowing a booking. Do not set it to zero; an unknown fee is represented as incomplete pricing, not as a free stop.

## Deployment paths

Cloudflare Worker Builds are already connected to this GitHub repository on the `main` production branch. The current dashboard command is `npx wrangler deploy`, with no separate build command. A commit merged to `main` therefore triggers Cloudflare's production deployment automatically. That native Cloudflare path does not run `npm test`; review the pull request checks before merging to `main`.

Cloudflare preview branch builds and public Preview URLs are enabled. After a successful build, each branch has a public, branch-specific `workers.dev` URL; preview settings and secrets must be configured separately from production. The current working-beta preview address is `https://codex-steadlane-working-beta-steadlane.sapplegater.workers.dev/`. Treat this as a public test site, and use staging data only.

The repository also has a separate, manually triggered GitHub Actions workflow. It runs `npm test` and then deploys with Wrangler, but only when dispatched from `main`. It requires `CLOUDFLARE_ACCOUNT_ID` and a least-privilege `CLOUDFLARE_API_TOKEN` in GitHub Actions secrets. Use one deployment path for a release; manually dispatching the workflow after Cloudflare has already deployed the same `main` commit would publish it twice. Neither path applies the Supabase migration or creates external resources.

The Cloudflare build connection already has its own build token; do not copy that token into GitHub or the repository. Preview deployments use the separate `previews` settings in `wrangler.jsonc`; those values point to the supplied Supabase project. Add `GEOAPIFY_API_KEY` and `SUPABASE_SECRET_KEY` as secrets for this Preview in Cloudflare only after confirming the project is intended for test data. Rotate the Stripe test secret previously shared in chat, and add its replacement and webhook signing secret only after reviewing the migration and configuring the Stripe test endpoint. Leave `STRIPE_PAYMENTS_ENABLED=false` and `BOOKING_ENABLED=false` until their launch gates pass; then enable them in Preview only. Previews Base secrets seed new previews only, so configure this existing preview directly. Keep production secrets and values separate. The checked-in Production placeholders do not describe Cloudflare's separate live settings; check the public `/api/config` response and Cloudflare dashboard before relying on either.

To preview the Worker locally, use a Wrangler version that supports the checked-in `previews` block with a local `.dev.vars` file (ignored by Git) containing the Supabase URL and publishable key, `SUPABASE_SECRET_KEY`, and `GEOAPIFY_API_KEY`. The project currently has no local Wrangler dependency or build script; use the Wrangler CLI and run `wrangler dev` from the repository root. The hosted `/api/config` endpoint returns the Supabase URL, publishable key, and booking/payment availability booleans; it never returns a secret.

## API used by the browser app

`src/booking-api.js` supplies `createBookingApi(authClient)` and can be created before Supabase is configured. Public address and route estimate requests do not require a Supabase account. If a route estimate includes a valid passenger or driver access token, the Worker validates it and saves a short-lived quote only when its fare is complete and `BOOKING_ENABLED` is exactly `true`. Guest estimates never insert quote rows and cannot be used to request rides. Authenticated booking requests send the current Supabase access token in an Authorization header; the Worker validates it with Supabase Auth and then uses the caller's JWT and publishable key for user-scoped profile, booking, contact, availability, lifecycle, tracking, earnings, support, and RPC operations. API requests are same-origin only.

| Request | Purpose |
| --- | --- |
| `GET /api/config` | Public Supabase URL and publishable key, plus booking, lifecycle, tracking, earnings, support, and test Checkout availability booleans |
| `GET /api/rates` | Current provisional database fare schedule, falling back to the documented sample if the rates RPC is not installed |
| `PATCH /api/admin/rates` | Change future provisional quotes for a database-provisioned `pricing_admin` account |
| `GET /api/admin/accounts` | Search accounts by name or email as a database-provisioned owner; results include role and email-confirmation status |
| `PATCH /api/admin/accounts/{id}/role` | Set a confirmed account to passenger-only or driver-plus-passenger access; active assigned rides block driver demotion |
| `GET /api/me` | Current profile, Auth email, and the database-derived `pricingAdmin` flag |
| `PATCH /api/me` | Update the signed-in account name and phone; role is not writable through self-service |
| `GET /api/customer/drivers?pickupAt=ISO` | List opted-in driver IDs and display names with favorite order and a pickup-time availability signal |
| `GET, PUT /api/customer/favorites` | Read or replace the caller's ordered list of up to 20 unique listed drivers; PUT body is `{ driverIds }` |
| `GET, PATCH /api/driver/directory-profile` | Read or update the invited driver's opt-in visibility and public display name |
| `GET /api/address?q=...` | Public, rate-limited street-address and named-place suggestions with Geoapify place IDs |
| `POST /api/route-quote` | Public, rate-limited route estimate; passenger and driver accounts can save a ten-minute quote only if priced completely and booking is enabled |
| `GET /api/bookings` | Customer ride history or a driver's open queue and assigned rides, including recurring series IDs, as allowed by RLS |
| `POST /api/bookings` | Create a customer ride request from a quote ID, idempotency key, and payment method, optionally with `requestedDriverId`; payment choice and dispatch snapshot commit atomically |
| `POST /api/bookings/{id}/checkout-session` | Create or resume test Checkout for a pending card ride, retry capture after acceptance, or authorize a replacement hold if capture is no longer possible |
| `POST /api/bookings/{id}/lifecycle` | Advance an assigned driver's ride through en route, arrived, in progress, and completed; Worker and database gates must both be enabled |
| `PUT /api/bookings/{id}/location` | Save the assigned driver's latest location point while tracking is enabled |
| `DELETE /api/bookings/{id}/location` | Clear the assigned driver's latest location point |
| `GET /api/bookings/{id}/tracking` | Return participant-authorized ride status, activity, fresh location, and Geoapify route ETA |
| `GET /api/driver/earnings` | Return a driver's completed fare totals as provisional gross amounts, not take-home pay or a payout |
| `GET, POST /api/support` | Read or create the signed-in user's account-level support tickets |
| `GET, POST /api/bookings/{id}/support` | Read or create the signed-in user's support tickets for an owned or assigned ride |
| `POST /api/bookings/{id}/payment-received` | Record an assigned driver's receipt of an arrival payment |
| `POST /api/stripe/webhook` | Verify and process signed Stripe authorization, capture, cancellation, and refund events; this endpoint uses Stripe's signature instead of a passenger session |
| `POST /api/bookings/{id}/cancel` | Cancel an owned pending ride request from Customer mode |
| `POST /api/driver-response` | Accept or decline a request as an invited driver |
| `GET /api/driver/availability` | Read the driver's weekly schedule |
| `PUT /api/driver/availability` | Replace the driver's weekly schedule atomically |
| `POST /api/recurring-bookings` | Create a weekly series of individual ride requests; optional `requestedDriverId` is snapshotted per occurrence |
| `POST /api/recurring-bookings/{id}/cancel` | Cancel a series and its remaining pending occurrences |
| `GET /api/map/{z}/{x}/{y}.png` | Same-origin Geoapify raster map tile proxy |

The quote request accepts `{ pickup: { placeId }, stops: [{ placeId }], destination: { placeId }, pickupAt, passengerCount }`; `stops` is optional and limited to three ordered intermediate stops. The Worker resolves canonical labels and coordinates from Geoapify, verifies that each selected point is in Ohio, Kentucky, or Indiana, requests the complete driving route, and prices it on the server. Multi-leg GeoJSON is flattened to a LineString for the map and saved with canonical stop snapshots. The fare response contains `stopCount`, `stopCharge`, `knownSubtotal`, `bookable`, and nullable `total`. Without a configured stop fee, a stopped route returns its known subtotal with `stopCharge: null`, `bookable: false`, and `total: null`; it cannot be booked. The browser cannot create or change quote rows.

Driver availability accepts one window per ISO weekday (Monday 1 through Sunday 7), using local `HH:mm` times in `America/New_York`. Windows cannot cross midnight. Queue visibility and both driver response decisions are checked against the saved availability window for that pickup. Recurring schedules use the same weekday numbering and timezone; their inclusive local date range is limited to 90 calendar days. Missing or repeated daylight-saving times are rejected. Each occurrence is created as an individual request and can be accepted separately. Cancelling the series cancels its pending occurrences; already accepted rides remain assigned.

Booking creation uses `create_booking_with_dispatch`, which atomically locks and consumes the owned quote, snapshots its route and fare, saves the payment choice and contact snapshot, and records the ordered requested-driver/favorites/fallback candidate list. Recurring creation uses the matching wrapper to do the same for each occurrence. Passenger and driver profiles can use Customer mode; the database ties each quote and ride to `auth.uid()` and checks ownership on later changes. Retrying with the same idempotency key returns the existing booking and dispatch snapshot. A second key cannot book the same quote. Only the next currently eligible candidate can read a queue row; candidate order is requested driver, ordered favorites, then the remaining directory-listed drivers. Acceptance rechecks the saved schedule and active ride overlap using the booking's stored duration. A decline advances the candidate and adds customer-visible dispatch activity. If no listed drivers remain, the pending request is atomically cancelled with the reason `No directory-listed drivers are available for this pickup time.` A card hold release is persisted for retry; retry processing runs during later authenticated booking activity and is not scheduled independently. If Stripe reports an already-succeeded intent, the ride is marked for reconciliation instead of treating the charge as a released hold. `cancel_booking` permits only the owner to cancel a pending request; an assigned ride cannot be cancelled through this endpoint.

RLS exposes passenger bookings to their owner, only the current offered request to its driver, and assigned rides to their assigned driver. The public directory returns only opted-in display names and driver IDs. Unassigned drivers do not receive passenger contact details, other driver names, or live locations. Driver tracking names use the same opt-in directory display name or `null`. Passenger contact is stored separately and becomes readable to a driver only after assignment. Route labels, coordinates, ordered stops, route geometry, pickup time, passenger count, and fare are stored with the quote and each booking. Pickup, stop, and destination points must be in Ohio, Kentucky, or Indiana.

When the payment migration is applied and Preview test secrets are set, a passenger can open Checkout for a pending single card ride. Checkout amount and currency come from the stored server fare snapshot; Stripe places a manual hold. A signed webhook must confirm the full matching authorization before the ride appears in the driver queue. Acceptance triggers capture of that exact amount, and a signed, deduplicated success event marks the ride paid; a browser redirect alone never marks a payment authorized or paid. A failed or expired hold stays out of the driver queue until the passenger retries or selects an arrival method. Weekly ride occurrences use the selected arrival method separately. For arrival methods, the assigned driver records receipt; only Stripe Dashboard activity confirms Tap to Pay itself. Pending ride cancellation releases an uncaptured card hold; post-capture refunds remain manual in the Stripe Dashboard. Payment attempts are stored in the non-exposed `private` schema, while booking payment method and status are visible only through the existing owner/assigned-driver booking policies.

## Build and validation

Run the existing tests with:

```sh
npm test
```

The package currently defines no compilation/bundling step. The manual GitHub deploy workflow runs this test command before `wrangler deploy`; the connected Cloudflare Worker Builds path deploys `main` without running it. On 2026-12-06, `npm test` passed 76 tests before the follow-up fixes and 79 after them. `npm run build` is not defined; a Wrangler 4.171.0 dry run completed successfully.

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
