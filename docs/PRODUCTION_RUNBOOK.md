# Steadlane production runbook

## Solo release status — December 31, 2026

The solo-driver release is deployed on `main` as `ca7453a` (PR #30, after PR #29 and PR #28) and live on `https://steadlane.now`. It adds Cash App and Zelle manual payments, manual Venmo, the driver online/offline toggle, optional rider-selected boarding PINs, two-way ratings and participant blocking. The public `/api/config` check on December 31, 2026 reported live Stripe and cash enabled, `cashAppEnabled: true` (`$steadlane`), `zelleEnabled: true`, `venmoManualEnabled: true` (`StevenApplegate`), `paypalEnabled: false`, and `venmoEnabled: false`. `cashAppPaymentLink` is `null`; Cash App uses the cashtag. The four new migrations are applied to the hosted project. Android `0.1.0-beta.41` is the current signed release. See sections 1, 7 and 11 for details and remaining gaps.

### Direct Venmo

The manual Venmo option uses the public `VENMO_RECIPIENT` username. Riders send the quoted amount in Venmo, include the Steadlane receipt code and submit the transaction reference. The owner checks the actual incoming payment and approves it in payment review before the driver can accept. Refunds require manual handling in Venmo.

Verify that the configured username belongs to the intended business profile before launch. For an eligible personal profile, Venmo requires the sender to tag the payment as a purchase. Do not include pickup addresses or other private details in payment notes. See [Venmo’s buying and selling guidance](https://help.venmo.com/cs/articles/buying-and-selling-on-venmo-faq-vhel138).

### Solo-release operations notes

- Cash App (`$steadlane`), Zelle, and manual Venmo (`StevenApplegate`) are manual payments. The owner checks the incoming payment and approves it in the **Cash App, Venmo and Zelle payment review** panel before the driver can accept. Refunds are manual in the provider app. Cash App and Zelle require the owner to verify receipt before ride acceptance. PayPal and provider-verified Venmo stay off until their credentials and webhook are set in Cloudflare. Provider account vaulting requires separate provider approval.
- `CASH_APP_CASHTAG`, `ZELLE_RECIPIENT`, and `VENMO_RECIPIENT` are public vars in top-level `wrangler.jsonc`; the `previews` block does not set them. Do not put secrets in vars.
- `TRIP_SHARE_SECRET` is not set in the Worker. Trip-share links and boarding PIN sealing use a key derived from `SUPABASE_SECRET_KEY` when `TRIP_SHARE_SECRET` is unset or shorter than 32 characters. Changing either secret invalidates active share links and prevents reading PINs for active PIN-enabled rides.
- `RESEND_API_KEY` and `SUPPORT_ALERT_TO` are set as Worker secrets (`SUPPORT_ALERT_TO` is the owner inbox). Resend sends from the verified `steadlane.now` domain. Payment-risk alerts and receipts can now send email; support tickets and the support assistant remain off. A test alert to the owner inbox was delivered through Resend (email ID `01a2ce35-2efb-7666-b0c4-90ff4cb85f42`). The Stripe webhook destination `we_1UonJSIoqjMUdBJgeITzja8Q` is enabled with the dispute and early-fraud-warning events (verified December 31, 2026).
- The driver must go online and keep the driver home open to renew the five-minute availability lease. Verify a test ride remains unaccepted until payment is authorized or manually verified.
- Verify saved cards, cash backup cards, provider approval and rejection, rider PIN opt-in and opt-out, wrong-PIN lockout, and offline behavior on a real device. Live payments, refunds and push delivery require an owner-approved test.

Last updated: December 31, 2026. This runbook describes the live Worker at `https://steadlane.now`. Re-check live state before you act. Do not paste secrets, tokens, or customer data into chat, tickets, or commits.

## 1. Production state and source of truth

`GET https://steadlane.now/api/config` is the source of truth for public feature switches. A read-only check on December 31, 2026 returned:

| Setting | State |
| --- | --- |
| `bookingRequestsEnabled` | `true` |
| `stripePaymentsEnabled` | `true` (`stripeTestMode: false`, live mode) |
| `rideLifecycleEnabled` | `true` |
| `driverTrackingEnabled` | `true` |
| `driverEarningsEnabled` | `true` |
| `driverProfilesEnabled` | `true` |
| `driverRouteEstimatesEnabled` | `true` |
| `driverFeedbackEnabled` | `true` |
| `driverTipsEnabled` | `true` |
| `supportTicketsEnabled` | `false` |
| `supportAssistantEnabled` | `false` |
| `weeklyBookingsEnabled` | `false` |
| `rideMessagesEnabled` | `true` (quick-message migration applied; anonymous message calls return 401) |
| `walletEnabled` | `true` (wallet migration applied) |
| `cashRidesEnabled` | `true` (cash rides require a verified backup card) |
| `directPaymentsEnabled` | `true` (providers appear only with credentials) |
| `paypalEnabled` / `venmoEnabled` | `false`; direct PayPal and provider-verified Venmo need credentials |
| `venmoManualEnabled` | `true` (`VENMO_RECIPIENT` = `StevenApplegate`; manual Venmo with owner review) |
| `cashAppEnabled` | `true` (`CASH_APP_CASHTAG` = `$steadlane`; `cashAppPaymentLink` is `null`) |
| `zelleEnabled` | `true` (`ZELLE_RECIPIENT` set in top-level vars; returned when a Zelle payment is prepared) |
| `loyaltyEnabled` | `true` (loyalty migration applied) |
| Solo-driver controls | Driver online/offline toggle, optional rider-selected boarding PIN, two-way ratings, and participant blocking are live (`SOLO_LAUNCH_APPROVED: "true"`) |

Other facts to check:

- `STRIPE_TIP_SETTLEMENT_ENABLED` is `false` in the checked-in top-level vars. Confirm the Cloudflare dashboard value before touching tip settlement.
- Top-level `vars` in `wrangler.jsonc` hold live settings, including `STRIPE_MODE: "live"`. The `previews` block uses test mode and keeps gates off. Never set a secret in either block.
- `GET /api/rates` returned `provisional: true`: base $3, $1.20 per mile, $0.12 per minute, $5 minimum, $1 booking fee, $2 per stop, and $0.30 per minute of stop wait.
- `ANDROID_LATEST_TAG` in `wrangler.jsonc` top-level vars is the fallback Android release tag for `/api/app/android/latest` and `/download/android`. Keep it equal to the newest published signed APK tag after a release. The Worker uses it only when the GitHub release feed and API both fail. The check ignores rate limits and server errors on the APK `HEAD` request.
- The local `supabase/migrations/` folder has 35 files through `20261231000400_two_way_ratings_blocks.sql`. The hosted migration ledger was read on December 31, 2026. It includes `discounted_driver_earnings` (`20261230000100`), `terms_consent_and_payment_risk` (`20261230000200`), `zelle_manual_payment` (`20261231204611`), `driver_online_and_boarding_pin` (`20261231204618`), `manual_venmo` (`20261231204623`), and `two_way_ratings_blocks` (`20261231210911`). `discounted_driver_earnings` updates `get_driver_earnings` to use the collected amount due after rewards. The Stripe-fee migration was applied as hosted migration `booking_stripe_fee` (version `20261228013357`). The quick-message migration was applied as hosted migration `booking_quick_messages` (version `20261228033500`). On December 30, 2026, `20261228000200_multi_method_payments_wallet.sql` and `20261228000300_loyalty_rewards.sql` were applied in order and recorded in the hosted ledger as `multi_method_payments_wallet` and `loyalty_rewards`. Production had 0 bookings before the apply. Hosted checks confirmed wallet, backup-card, and loyalty tables and RPCs; no loyalty table grants for authenticated; no anonymous loyalty RPC execute; and the backup-card removal and acceptance guards. Check the ledger before any database change.
- The language selector and preset in-ride quick messages are live on `main`. The quick-message table and RPCs are applied; `RIDE_MESSAGES_ENABLED` is `"true"` in top-level vars and stays `"false"` in Preview.
- **Android release:** Version `0.1.0-beta.41` (`versionCode` 41) is the current signed release. It adds two-way ride ratings and participant blocking. GitHub Actions run `53038407493` verified and published signed `steadlane-android-release.apk` under tag `v0.1.0-beta.41` (24,681,919 bytes, SHA-256 `2d4e284569cde4b752a63f14696db5e14bf8ee4378e77b94b93488dd04775631`). Version `0.1.0-beta.40` (`versionCode` 40, 24,665,535 bytes, SHA-256 `1c7919431e67a51eb64a187c8c91df04e91b2d8843d3abf2833be64331ed1ce5`) added direct Venmo review and solo driver launch controls (online/offline and optional boarding PIN). Version `0.1.0-beta.39` (`versionCode` 39, 24,632,767 bytes, SHA-256 `ed90a8811f47cdedfc7df6e0fb6c610a035aeea795a9cfacf1b24a2958f17c49`) added the required booking terms consent. `ANDROID_LATEST_TAG` is `v0.1.0-beta.41` in production and previews. Beta.38 improved pinch zoom (24,632,767 bytes, SHA-256 `b3cd93ee85ad45e0f5ba8b4be4624a0052db9a90dca3e39b0551f199680b691a`). Version `0.1.0-beta.37` (`versionCode` 37) removes the `+` and `−` zoom buttons (24,632,767 bytes, SHA-256 `68a3b5601bc5ef76036bf0da9af4e1e8c0af1d7b7aea345b70f3c7552db86c55`). The `0.1.0-beta.36` release makes the driver ride panel collapsible (24,632,767 bytes, SHA-256 `01cdb6383b66f7fb42076580802a7fce91ab872ba63cad46801422bba9c0c7f0`). The `0.1.0-beta.35` release starts driver location when the driver map opens and adds the round target-style locate button (24,616,383 bytes, SHA-256 `b8df7db8775633b0f7fe23069f70f76e088c22ab12074a5993bd2975eda350bc`). The `0.1.0-beta.34` release added interactive driver maps and robust driver location states (24,616,383 bytes, SHA-256 `53b2251b5c13482e2c2071e3550121e0e23af54095fd1438cc1bdf122a99df33`). The `0.1.0-beta.33` release added the map-first driver app shell (24,583,615 bytes, SHA-256 `38ccc028ee7a23b9afd3da1d0a238d93b9694db38c50896a9f3ba1201e2265c0`).
- **Web cache versions (December 31, 2026):** `src/styles.css?v=36`, `src/app.js?v=54`, `src/booking-api.js?v=36`, `src/map.js?v=35`, and service worker cache `steadlane-shell-v55` (verified live on December 31, 2026 for the solo-driver payments, availability, boarding PIN, ratings and blocking release). Re-check live after deploy.
- **Solo-driver release (live December 31, 2026):** Cash App (`$steadlane`) and Zelle manual payments, manual Venmo (`StevenApplegate`), driver online/offline availability lease, optional rider-selected boarding PIN, two-way ratings, and participant blocking. GitHub Actions passed Test and Browser smoke for `ca7453a`, and the Android APK release workflow passed for `v0.1.0-beta.41` (24,681,919 bytes, SHA-256 `2d4e284569cde4b752a63f14696db5e14bf8ee4378e77b94b93488dd04775631`). Live checks on December 31, 2026: `/api/config` returned the gates listed in the table; `/api/app/android/latest` returned `v0.1.0-beta.41`; `/download/android` returned a 302 to the beta.41 asset; and the Stripe webhook destination `we_1UonJSIoqjMUdBJgeITzja8Q` was enabled with the dispute and early-fraud-warning events. Production database checks confirmed the four new private tables have RLS on with no API role access and the new RPC grants match section 7. The Worker secrets `RESEND_API_KEY` and `SUPPORT_ALERT_TO` are set; the Resend API key returned HTTP 200 and the `steadlane.now` domain is verified in `us-east-1` (checked December 31, 2026). A test alert to the owner inbox from `no-reply@steadlane.now` was delivered through Resend (email ID `01a2ce35-2efb-7666-b0c4-90ff4cb85f42`, status `delivered`). No real payment or money transfer was made.
- **Launch readiness (December 30, 2026):** Steadlane Rewards (Steadlane Bucks plus percent-off coupons, rider Rewards tab, booking preview, owner Rewards panel), Home/Work pinned favorite places, rider app shell with mobile bottom tabs, and multi-method payment gates. Cash rides require a verified backup card; the database blocks removing a backup card during an active cash ride and re-checks the card at driver acceptance. Local validation: 276 Node tests, both PGlite rehearsals (including coupon and Steadlane Bucks rides by card, Cash App, and PayPal covering discounted amount due, rejected wrong fare or amount, capture at $11, late-cancel fee and refund, webhook reconciliation to partially_refunded, manual refund review, forfeited Bucks and coupon, reward on the amount due, and discounted driver earnings on the amount due), and 29 Playwright tests passed (including discounted card authorization, accepted-ride cancellation at the amount due, the Cash App refund-review result copy, the Cash App ride pending-verification copy, and the rejected Cash App payment copy). GitHub Actions passed Test, Browser smoke, and the preview Worker build for the earlier launch-readiness commit. The December 30 evening fixes (discounted-amount checkout and card dialog recovery, cancellation terms and result copy, driver earnings, reconciled discounted receipts, driver offer estimates, the Cash App refund-review queue in owner operations, which reads all riders' bookings with the server key after the pricing-admin check because RLS limits user-token reads to own or assigned rides, and the Cash App pending-verification copy that reads the rider's own direct payment status on the booking list) were checked locally only; they were not pushed or deployed, and `20261230000100_discounted_driver_earnings.sql` was not applied to the hosted project. Live validation after merge: `node scripts/smoke.mjs https://steadlane.now` passed 13 checks, 0 failed, 1 skipped; `/api/config` reported `walletEnabled`, `cashRidesEnabled`, `directPaymentsEnabled`, and `loyaltyEnabled` true, while `paypalEnabled`, `venmoEnabled`, and `cashAppEnabled` stayed false without provider credentials or the Cash App cashtag; anonymous calls to `/api/loyalty`, `/api/loyalty/preview`, `/api/admin/loyalty`, `/api/payment-methods`, `/api/wallet`, and `/api/admin/operations` returned 401; the home page and service worker served `styles.css?v=35`, `app.js?v=48`, `booking-api.js?v=31`, and `steadlane-shell-v49`; `/privacy` and `/terms` returned the December 28, 2026 copy. Live paid rides were not created during this check. Migrations `multi_method_payments_wallet` and `loyalty_rewards` were applied to the hosted project. PayPal, Venmo, and Cash App still need live provider credentials or the Cash App cashtag before riders see them. Android does not include Rewards or pinned Home/Work favorites yet.
- **Smoother pinch and pan (live December 28, 2026, no migration):** Driver map pinch zoom commits after about a 19% spread, zoom-in steps one level during the pinch at 2× finger distance with no visual jump, two-finger moves keep the pan translation instead of snapping, and the old map image stays in its true position while the new map loads. The gesture uses its own camera value so camera updates cannot undo a zoom step. Local Android compile and 72 unit tests passed; device and emulator checks were not run. Web code and cache versions are unchanged.
- **Smoother driver map zoom (live December 28, 2026, no migration):** Android driver maps zoom with fingers only; the `+` and `−` buttons are removed and the idle map drops the extra Center button. Zoom-out steps zoom levels during the pinch so the map stays filled, zoom-in previews smoothly, the last 8 map images stay in a 24 MB memory cache, map requests debounce 140 ms, and camera changes no longer restart the gesture handler. Local Android compile and 67 unit tests passed; device and emulator checks were not run. Web code and cache versions are unchanged.
- **Collapsible driver ride panel (live December 28, 2026, no migration):** Android driver ride panel collapses to its header by tapping or dragging the top handle and expands by tapping or dragging up; the map grows when collapsed and the panel opens again when a new ride or offer appears. Landscape layout is unchanged. Local Android compile and unit tests passed; device and emulator checks were not run. Web code and cache versions are unchanged.
- **Driver map current area and locate button (live December 28, 2026, no migration):** Android driver map starts location when the driver screen opens (permission prompt once if needed), centers on the driver's current area, and follows live updates. One round target-icon button requests a fresh fix and recenters the map. A slow or weak result no longer overwrites a good live fix, and turning device location back on resumes live updates. Local Android compile and 65 unit tests passed; device and emulator checks were not run. Web code and cache versions are unchanged.
- **Interactive driver map and robust driver location (live December 28, 2026, no migration):** Android Driver mode maps pan, pinch, double-tap zoom, and provide zoom/fit/center controls; the idle driver map uses the same interactive map with the service area and follows the driver. Driver location uses typed results for permission, device settings, weak signal, timeout, and unavailable providers, keeps a last-known fix fallback, shows accuracy and age, runs live updates only while the queue screen is resumed, and refreshes road estimates only on explicit refresh or a new offer. Local Android compile and 65 unit tests passed; device and emulator checks were not run. Web code and cache versions are unchanged.
- **Map-first driver redesign (live December 28, 2026, no migration):** web Driver mode uses a map-first app shell with a full map stage, floating ride sheet, compact app bar, bottom tabs, and hidden marketing footer. Android uses a map-first home with a route map stage, sheet, modal offer sheet, persistent bottom tabs at all widths, and a side-by-side landscape layout. Local checks passed 254 Node tests, both rehearsals, 13 Playwright tests, Android compile/unit tests, and Compose JVM render checks through Robolectric (portrait light/dark English/Spanish, scrolled content, empty state, offer sheets, landscape). The API 36 emulator could not boot with 2.1 GB free disk against about 7.4 GB needed; no physical device was attached. Live read-only smoke passed 13 checks, 0 failed, and 1 skipped.
- **Driver workspace overhaul (live December 28, 2026, no migration):** web Driver mode uses a compact header with live New requests and Active rides counts, active rides and new offers first, take-home pay first on offer cards, Accept/Decline above the route estimate, collapsible secondary details and tools, and a 44px driver-header control for new-ride browser alerts. Android uses the Home, Earnings, Schedule, Settings tab order and labels in both languages. Local checks passed 253 Node tests, both rehearsals, 12 Playwright tests, and Android compile/unit tests; live read-only smoke passed 13 checks, 0 failed, and 1 skipped. Android device rendering was not checked on an emulator or device.
- **Ride map and saved places (live December 28, 2026, no migration):** web and Android active rides use a map-first view with zoom, fit, driver-center controls, A/B/numbered markers, a driver car badge, and an expanded or large live map. Saved destination shortcuts fill the destination field. Completed rides can save the pickup or destination by resolving the route endpoint through `GET /api/address/reverse` (Google Geocoding API); saved places stay device-only (localStorage on web, SharedPreferences on Android). Map backgrounds use Google Static Maps only; the legacy tile proxy route was removed. No database migration or new dependency was needed. That slice shipped with Android `0.1.0-beta.31`; see the driver workspace release above for the current version.
- **Google Maps Platform setup (live):** `GOOGLE_MAPS_API_KEY` is the only map provider secret. Places API (New), Routes API, Maps Static API, and Geocoding API are enabled and allowed on the key. Restrict it to those APIs and set billing limits when rotating keys. Remove the retired `GEOAPIFY_API_KEY` secret from the Worker and local `.dev.vars` if it still exists. On December 28, 2026, live checks confirmed `/api/address?q=CVG`, `/api/address/details`, `/api/address/reverse?lat=39.1&lon=-84.5`, `/api/route-quote`, and `/api/map/static`. `node scripts/smoke.mjs https://steadlane.now` passed 13 checks, 0 failed, and skipped only the optional write check.

The checked-in state and Cloudflare runtime state can differ. Check `/api/config`, the Cloudflare dashboard, and Supabase before every release.

## 2. Deploy flow

- A push or merge to GitHub `main` starts a Cloudflare Worker Builds production deploy. That path runs `npx wrangler deploy` and does **not** run tests.
- The GitHub **Test** workflow (`.github/workflows/test.yml`) runs `npm ci` and `npm run check` on pushes and pull requests. Wait for it to pass before merging to `main`.
- No deploy path applies Supabase migrations, rotates secrets, or creates external resources. Apply migrations only as a separate, reviewed step after checking `supabase/launch-audit.sql` and a backup.
- Preview builds use `previews.vars` and separate secrets. Never point Preview at production Stripe or production Supabase data.

## 3. Checks

### Before a release

```sh
git status
npm ci
npm run check
# Android compile and JVM tests (optional for web-only changes)
cd android && ANDROID_HOME="$HOME/Library/Android/sdk" ANDROID_SDK_ROOT="$HOME/Library/Android/sdk" ./gradlew :app:compileDebugKotlin :app:testDebugUnitTest --console=plain
```

Also check that `wrangler.jsonc` top-level vars still match the intended state, that `previews.vars` stays closed and test-mode, and that new env var names are documented but not committed as values. A Wrangler dry run is useful when Wrangler is available in your environment.

### After a release (read-only)

```sh
# Public state and rates
curl -sS https://steadlane.now/api/config
curl -sS https://steadlane.now/api/rates

# Address search: airport should be the first CVG suggestion
curl -sS 'https://steadlane.now/api/address?q=CVG'

# Security headers
curl -sS -D - -o /dev/null https://steadlane.now/ | grep -iE 'strict-transport|content-security|x-frame|x-content|referrer|permissions'

# Android release lookup and download redirect (must not return 502)
curl -sS https://steadlane.now/api/app/android/latest
curl -sS -o /dev/null -w 'android download %{http_code} %{redirect_url}\n' https://steadlane.now/download/android

# Legal pages exist
curl -sS -o /dev/null -w 'privacy %{http_code}\n' https://steadlane.now/privacy
curl -sS -o /dev/null -w 'terms %{http_code}\n' https://steadlane.now/terms

# New protected endpoints must reject anonymous calls
curl -sS -o /dev/null -w 'export %{http_code}\n' https://steadlane.now/api/account/export
curl -sS -o /dev/null -w 'safety %{http_code}\n' https://steadlane.now/api/bookings/00000000-0000-0000-0000-000000000000/safety
curl -sS -o /dev/null -w 'ops %{http_code}\n' https://steadlane.now/api/admin/operations
curl -sS -o /dev/null -w 'loyalty %{http_code}\n' https://steadlane.now/api/loyalty
curl -sS -o /dev/null -w 'admin loyalty %{http_code}\n' https://steadlane.now/api/admin/loyalty
curl -sS -o /dev/null -w 'payment methods %{http_code}\n' https://steadlane.now/api/payment-methods
curl -sS -o /dev/null -w 'receipt %{http_code}\n' -X POST https://steadlane.now/api/bookings/00000000-0000-0000-0000-000000000000/receipt

# Invalid share token must not show ride data
curl -sS -o /dev/null -w 'trip-share %{http_code}\n' https://steadlane.now/api/trip-share/not-a-token
```

Expected results: protected endpoints return `401` or `403`; invalid share token returns `404`; `/privacy` and `/terms` return `200`; CVG search returns the airport first. Do not create live rides, payments, or emails just to test a deploy. Signed-in checks need a real test plan and the owner's approval.

## 4. Emergency intake stop

1. In the Cloudflare dashboard for Worker `steadlane`, set `BOOKING_ENABLED` to `false` (or change it in a small reviewed commit if dashboard edits are not possible). Keep `STRIPE_PAYMENTS_ENABLED`, `STRIPE_REFUNDS_ENABLED`, `RIDE_LIFECYCLE_ENABLED`, `STRIPE_WEBHOOK_SECRET`, and webhook delivery running. Existing rides, refunds, and holds still need processing.
2. Confirm `/api/config` reports `bookingRequestsEnabled: false`. Public estimates should remain available.
3. Note the time and reason. Check active rides and payment review in the owner operations panel or Stripe Dashboard.
4. Do not remove secrets, delete rides, or stop the scheduled job.
5. A later deploy from `main` reapplies the checked-in `wrangler.jsonc` top-level vars. If you stopped intake in the dashboard, follow with a revert or hotfix commit that sets the gate off before any further deploy.

## 5. Rollback

- Fast path: use Cloudflare Worker Builds deployment history to roll back to the prior good build. Then revert the bad commit on `main` so the next deploy does not reintroduce it.
- Do not force-push, reset shared branches, or reset/truncate production data.
- Database migrations are not reverted by a Worker rollback. Keep the schema compatible with the previous Worker, or apply a reviewed forward fix.
- After a rollback, check `/api/config`, Stripe webhook delivery, pending card holds, and active rides. Reconcile with Stripe before resuming normal intake.
- Preserve evidence: deployment IDs, timestamps, error IDs, and affected booking IDs belong in the private incident notes, not public commits.

## 6. Secret rotation checklist

Set Worker secrets in the Cloudflare dashboard under the `steadlane` Worker's variables and secrets. Keep the owner's copy in a password manager. After each change, confirm the new Worker version is active and watch logs for provider errors. Never print secret values.

| Secret or setting | Where to rotate | Notes |
| --- | --- | --- |
| `SUPABASE_SECRET_KEY` | Supabase API keys, then Cloudflare Worker | Used by server RPCs, trip-share lookup, account export, and owner operations. Rotating it also invalidates trip-share links when `TRIP_SHARE_SECRET` is unset. |
| `STRIPE_SECRET_KEY` | Stripe Dashboard, then Cloudflare Worker | Must match `STRIPE_MODE`. Live and test keys never cross environments. |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook endpoint, then Cloudflare Worker | Keep all required events enabled: authorization, capture success/failure, cancellation, refund, tip events, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, and `radar.early_fraud_warning.created`. Without the dispute and fraud events the owner risk queue and alerts stay empty. |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | PayPal Developer Dashboard, then Cloudflare Worker | REST app credentials for PayPal and Venmo Orders v2. Use sandbox credentials with `PAYPAL_API_BASE=https://api-m.sandbox.paypal.com`; live credentials with `https://api-m.paypal.com`. Funds route to the platform owner account. |
| `PAYPAL_WEBHOOK_ID` | PayPal webhook for `/api/paypal/webhook`, then Cloudflare Worker | Verify `CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED` signatures. |
| `CASH_COMMISSION_RATE_BPS` | Optional Worker variable | Cash commission basis points (0–5000). If unset, the database rate (default 1500) is used. |
| `GOOGLE_MAPS_API_KEY` | Google Cloud Console, then Cloudflare Worker | Only map provider key. Restrict it to Places API (New), Routes API, Maps Static API, and Geocoding API; set billing limits. |
| `GEOAPIFY_API_KEY` (retired) | Cloudflare Worker and local `.dev.vars` | Remove it. The Worker no longer reads this secret; search, reverse geocoding, routing, and maps use Google Maps Platform. |
| `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY` | Generate a new web-push pair, update `VAPID_PRIVATE_KEY` as a secret and `VAPID_PUBLIC_KEY` as a public var, then deploy | Old browser push subscriptions stop working. Users must enable notifications again. Android FCM is separate. |
| `FCM_SERVICE_ACCOUNT_JSON` | Firebase or Google Cloud service account, then Cloudflare Worker | Replace the whole JSON value. |
| `ALERT_WEBHOOK_URL` | Alerts tool, then Cloudflare Worker | Optional. Use a dedicated channel. Confirm a test post works, then rotate by adding a new URL and revoking the old one. |
| `RESEND_API_KEY`, `SUPPORT_ALERT_TO` | Resend and the owner email inbox, then Cloudflare Worker | Optional but needed for payment risk email alerts. Stripe dispute and early fraud warning alerts go to `SUPPORT_ALERT_TO` from `Steadlane Support <no-reply@steadlane.now>`. Without them the Worker only writes a structured log line (`steadlane_alert`). Receipts use `RESEND_API_KEY` and `RECEIPT_FROM_EMAIL` as listed in the next row. |
| `RESEND_API_KEY`, `RECEIPT_FROM_EMAIL`, `SUPPORT_ALERT_TO` | Resend dashboard and Cloudflare Worker | Receipts and support alerts use these. The sender domain must stay verified. Supabase Auth SMTP uses its own restricted Resend key; do not reuse it in the Worker. |
| `TRIP_SHARE_SECRET` | Generate with a password manager or secure random tool, set in Cloudflare Worker | Optional. If unset, links use a key derived from `SUPABASE_SECRET_KEY`. Any change invalidates old share links. |

Support alerts also need `SUPPORT_ALERT_TO` and support gates. Email receipt tests should use the owner's own address. Do not send test emails to customers.

## 7. Backups and database rehearsal

- Take or confirm a Supabase backup before any migration or bulk data work.
- Run `supabase/launch-audit.sql` as the database owner and review every result.
- Rehearse migrations locally with an in-memory Postgres:

  ```sh
  npm run test:db
  npm run check
  ```

  The rehearsal uses PGlite with minimal Auth, Storage, migration-ledger, and cron fixtures. It does not prove hosted permissions, extensions, or dashboard settings.
- **Stripe fee migration (applied December 28, 2026):** `supabase/migrations/20261228000100_booking_stripe_fee.sql` adds `bookings.stripe_fee_cents`, the service-only `record_booking_stripe_fee` RPC, and the updated `get_driver_earnings` RPC. It was applied to production as hosted migration `booking_stripe_fee` (version `20261228013357`). A read-only check confirmed `stripe_fee_cents` exists, `authenticated` and `anon` cannot select it, only `service_role` can execute `record_booking_stripe_fee`, and `get_driver_earnings` contains the take-home fields. Rollback: roll back the Worker before revoking the RPC or dropping the column. Keep the column while the new Worker is live.
- **Quick messages applied December 28, 2026:** `supabase/migrations/20261227000100_booking_quick_messages.sql` was applied as hosted migration `booking_quick_messages` (version `20261228033500`) after confirming `private.booking_quick_messages` did not exist. Verification confirmed RLS is enabled, `public`, `anon`, `authenticated`, and `service_role` have no table grants, and only `authenticated` can execute `send_booking_quick_message` and `get_booking_quick_messages` (both `security definer` with `search_path = ''`). The Worker switch is `"true"` in top-level vars, and the live `/api/config` check returned `rideMessagesEnabled: true` on December 28, 2026. Rollback: set the switch off first; messages remain stored but hidden. Do not delete the table data as a rollback step unless the owner approves. With the switch off, `GET /api/bookings/{id}/messages` returns `503 ride_messages_not_enabled` before auth; with it on, anonymous calls return `401`. To test after activation, use a test passenger and driver account on an assigned ride, not live customers.
- **Checkout terms proof and payment risk events (applied December 30, 2026):** `supabase/migrations/20261230000200_terms_consent_and_payment_risk.sql` was applied to the hosted project as migration `terms_consent_and_payment_risk` (version `20261230000200`). `20261230000100_discounted_driver_earnings.sql` was applied as `discounted_driver_earnings` (version `20261230000100`). Read-only checks confirmed the four `terms_*` columns exist with no `authenticated` or `anon` column grants, `payment_risk_events` has RLS on with `service_role` only table access, and the function grants match the source. It adds `terms_version`, `terms_accepted_at`, `terms_accepted_ip`, and `terms_accepted_email` to `public.bookings`, the authenticated RPC `record_booking_terms_consent` (writes only the first acceptance for the booking owner), the service-only `public.payment_risk_events` table with RLS enabled and no API grants, and the service-only RPCs `record_stripe_payment_risk_event` and `list_payment_risk_events`. The Worker sets `terms_version` to `2026-12-28`; raise `TERMS_VERSION` in `src/worker.js` and `src/app.js` when the terms text changes. Rollback: roll back the Worker first. Keep the columns and table; the old Worker ignores them.
- **Dispute evidence for terms acceptance:** to answer a Stripe dispute, read the stored checkout consent for the booking with the database owner connection: `select terms_version, terms_accepted_at, terms_accepted_ip, terms_accepted_email from public.bookings where id = '<booking id>';`. The values come from the first acceptance and are not overwritten by later taps. Send them with the ride description, statement descriptor suffix `RIDE`, and the Stripe Dashboard payment details as dispute evidence.
- **Solo-driver payments, availability, PIN, ratings and blocking (applied December 31, 2026):** `zelle_manual_payment` (version `20261231204611`), `driver_online_and_boarding_pin` (version `20261231204618`), `manual_venmo` (version `20261231204623`), and `two_way_ratings_blocks` (version `20261231210911`) are recorded in the hosted ledger. The migrations extend booking and direct-payment payment-method checks for `zelle` and `venmo_manual`, seal optional boarding PINs, add driver-presence leases, and add two-way ratings and participant blocks. Read-only hosted checks on December 31, 2026 confirmed `private.driver_presence`, `private.booking_boarding_pins`, `private.driver_rider_feedback`, and `private.driver_rider_blocks` have RLS on with no `public`, `anon`, `authenticated`, or `service_role` table access; `get_driver_online`, `set_driver_online`, `get_rider_boarding_pin`, `update_booking_lifecycle(uuid, text, text)`, `create_booking_with_dispatch`, `submit_driver_rider_rating`, `get_driver_rider_rating`, and `block_ride_participant` are executable by `authenticated` only (not `anon` or `service_role`); and `get_saved_ride_card` is `service_role` only. `bookings.boarding_pin_required` exists and is selectable by `authenticated` only. Rollback: roll back the Worker first; keep the tables and columns while the current Worker is live.
- **Android compatibility:** `POST /api/bookings` now requires `termsAccepted: true` and `termsVersion: "2026-12-28"`. Update beta.38 and earlier to beta.39 or newer to avoid `400 terms_not_accepted` (newest release is beta.41).
- **Owner payment risk queue:** `GET /api/admin/operations` returns `paymentRiskEvents` and `counts.paymentRiskEvents` from `list_payment_risk_events`. Each row shows the dispute or early fraud warning source ID, status, reason, amount, evidence due date, and the matched booking. If the RPC is missing or fails, the other queues still load. Alerts fire for new disputes, disputes that need a response again, and new early fraud warnings. When `RESEND_API_KEY` and `SUPPORT_ALERT_TO` are set, the Worker emails the owner with the deadline; otherwise check the structured `payment_risk` log lines and the Stripe Dashboard. To catch more risky payments, set the Stripe Dashboard statement descriptor prefix to `STEADLANE`, turn on Radar rules, 3DS for high-risk cards, dispute deflection, and an auto-refund rule for early fraud warnings. These dashboard steps are manual and not verified by this repository.
- **Booking rate limit:** `BOOKING_RATE_LIMITER` (namespace `84001906`, 10 requests per 60 seconds per IP) protects `POST /api/bookings`, `POST /api/bookings/{id}/payment-intent`, `POST /api/bookings/{id}/extra-time-payment`, direct payment start and confirm, `POST /api/bookings/{id}/tip-payment-intent`, `POST /api/payment-methods/setup-intent`, and `POST /api/wallet/topups`. Confirm the binding exists in the Cloudflare dashboard after deploy; a missing binding returns `503 rate_limit_unavailable` on those routes.
- Restoring a private production snapshot is a separate local command: `node scripts/rehearse.mjs --restore`. It reads a private sibling `recovery/` folder outside this repository. Never copy that folder or its data into the repository, chat, or build output.
- The migration directory is source, not proof of the hosted ledger. Compare before applying anything. Do not replay old migrations from dated notes.

## 8. Stripe reconciliation and review

- The 5-minute scheduled Worker job (`*/5 * * * *`) drains queued tip transfers, pending refunds, and pending card hold releases. It logs failures and calls the alert webhook when one is set.
- The owner operations panel calls `GET /api/admin/operations` to show active and pending rides plus payment, failed extra-time, and tip review rows. It is owner-only.
- `POST /api/admin/operations/retry` with `{ "job": "card_releases" }`, `"tip_transfers"`, or `"refunds"` asks the Worker to run its queued recovery again, including submitting refunds that are already queued in the database. It does not start a new refund from an arbitrary ride. Use the Stripe Dashboard for a new refund.
- Refunds after capture and uncertain Stripe events need manual review in the Stripe Dashboard. Record the Stripe ID and reason in the private incident notes. Do not change the payment ledger between test and live modes.
- If a card charge succeeds for an old or no-longer-current attempt, new payment for that ride is blocked and the ride needs reconciliation. Retry only after Stripe state is clear.
- Failed extra-time balances block new ride requests for that passenger. Review them before manually clearing anything.
- Tip settlement (`STRIPE_TIP_SETTLEMENT_ENABLED`) stays off until Stripe Connect transfers are reviewed. Keep required tip webhooks active even when settlement is off.
- In top-level production vars, the multi-method payment gates (`WALLET_ENABLED`, `CASH_RIDES_ENABLED`, `DIRECT_PAYMENTS_ENABLED`, `PAYPAL_VENMO_ENABLED`) are `"true"`; the `previews` block keeps them `"false"`. Apply migrations before enabling any gate in a new environment. The 5-minute job also drains `cancellation_charges` and `direct_settlements` when those gates are on.
- PayPal and Venmo capture/void outcomes are settled by the scheduled queue. Failed backup-card charges and direct authorizations retry, then move to review and mark the ride `reconciliation_required`.
- Cash App, Zelle, and manual Venmo payments are verified manually by the owner in the **Cash App, Venmo and Zelle payment review** panel in the web app, which lists pending ride payments and wallet top-ups and calls `GET /api/admin/direct-payments` and `POST /api/admin/direct-payments/:id/verify`. Top-level public vars set `CASH_APP_CASHTAG` (`$steadlane`), `ZELLE_RECIPIENT`, and `VENMO_RECIPIENT` (`StevenApplegate`); `CASH_APP_PAYMENT_LINK` is unset. Cash App, Zelle, and manual Venmo refunds are manual.
- Cash ride completion writes a negative commission entry to `driver_ledger`; drivers see the balance through `GET /api/driver/ledger`. Review collection of driver-owed balances separately.

## 9. Alerts, logs, and budgets

- **Ops alert webhook:** set `ALERT_WEBHOOK_URL` as a Worker secret. The Worker posts JSON `{ "text": "..." }` for unhandled server errors, scheduled job failures, and client error events. Confirm the webhook receiver accepts POST over HTTPS. A webhook outage does not stop rides.
- **Logs:** Worker logs are in the Cloudflare dashboard (Workers Logs). Funnel and error events from `POST /api/client-events` appear as structured `steadlane_client_event` lines. They carry no addresses, names, or tokens. Standard Cloudflare logs can include IP addresses. Set a retention period you can explain in the privacy notice.
- **Support alerts:** when support is enabled, escalations go through Resend to `SUPPORT_ALERT_TO`. Support tickets and the support assistant are currently off, so the web app shows the `support@steadlane.now` email fallback and Android hides the Support tab.
- **Provider budgets:** set budget alerts in Google Cloud for the APIs enabled on `GOOGLE_MAPS_API_KEY`. The Worker's `ADDRESS_DAILY_LIMIT` (default `5000`; `0` disables) is a soft best-effort daily counter, not an atomic quota. Address responses may also be cached best-effort for 12 hours. There is no CAPTCHA/Turnstile challenge in code; use Cloudflare WAF rules or dashboard alerts if abuse appears.
- **Deploy alerts:** enable Cloudflare notifications for failed builds and high Worker error rates. The repository does not send deploy failure notices itself.

## 10. Privacy and account requests

- `GET /api/account/export` gives a signed-in user their own profile, email, and booking records as JSON. The web and Android apps offer a download.
- Account deletion is a request by email to `support@steadlane.now` or `privacy@steadlane.now`. Verify the sender's control of the account email. Keep records needed for open disputes, payments, or legal duties. Do not promise instant deletion.
- Trip-share links are optional, expire after 12 hours, and show limited ride status without passenger contact details or live coordinates. Treat a link as a bearer secret while it is valid.
- Boarding PINs are optional, rider-selected six-digit pickup checks, not identity verification.
- Quick messages are preset-only, stored with the ride, and visible only to the ride's passenger and assigned driver. Free text, delivery receipts, and message push notifications are not part of this feature. Sending is limited to six messages per sender per ride per minute.

## 11. Remaining gaps after this release

Not included in this branch:

- Quick messages use presets only; there is no free-text chat, read receipt, or message push notification.
- Spanish covers web and Android UI copy, static pages, and legal pages. Server-provided error/status text, API data values, and exported CSV headers remain in English. The language choice is not synced across devices or accounts.
- Play Store distribution and Crashlytics crash reporting.
- Splitting and bundling the large browser app file (`src/app.js`); there is still no build step.
- Background FCM offer pushes carry the estimated take-home amount after fees and the pickup label, not trip distance, pay per hour, or per-mile rates. The full breakdown appears on the driver card after the app refreshes the queue and requests a route estimate with location permission. The web queue computes the road-based rates after the driver requests a one-time location. Driver offers deduct the live-schedule booking fee and an estimated Stripe fee (2.9% + $0.30 on the upfront card charge); the pickup distance fee is added in full only if the passenger approves it. Completed-ride earnings use the actual Stripe processing fee recorded from the captured charge's balance transaction; completed rides without a recorded fee, including rides before the migration, use the estimate and are labeled estimated.
- Automatic Stripe refunds; these stay manual in the Stripe Dashboard.
- A CAPTCHA/Turnstile challenge for address search; only a soft budget and cache exist.
- Flight-aware airport pickup lookup; the planner has quick pickup times but does not read flight status.
- Full in-app voice-guided navigation; the apps show routes and maps and hand off to installed navigation apps.
- Staffed emergency response and unusual-trip check-ins; trip sharing and an emergency call link exist, but no staffed dispatch is integrated.
- Airport staging and FIFO queueing (separate from the flight-aware pickup lookup).
- Document renewal and training workflows; owner attestation does not renew documents.
- Automated driver payouts and tax documents are not planned for the solo owner-driver model: the owner drives every ride, so there are no third-party driver balances to pay out.

Also still open from earlier notes: tip-settlement enablement review, support operations, weekly booking rollout, and on-device Android testing for the newest screens (including the language selector, quick-message panel, map-first ride view, saved places, offer pay metrics, notifications, and completed-ride take-home pay).
