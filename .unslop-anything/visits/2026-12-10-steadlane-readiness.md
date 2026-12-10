# Steadlane visual and runtime review — 2026-12-10

## Checked

- Local Worker app in Chrome at 390 × 844 in light and dark themes and 1280 × 900 desktop. No horizontal overflow or console errors appeared. The guest route planner shows the route map and quote summary in the existing Steadlane green palette.
- Local Android debug app installed and opened in the emulator. The signed-out guest route-planning screen rendered with Material 3 controls and the route/map-led hierarchy.
- Wrangler 4.172.1 `deploy --dry-run`: passed; 3,429 assets read. All local booking, lifecycle, payment, tracking, tips, route-estimate, earnings, and support switches printed as false.
- `npm test`: 155 passed. Android `:app:testDebugUnitTest :app:assembleDebug`: succeeded.

## Limits

- The Android screenshot check covered only the signed-out guest planner. Signed-in passenger/driver flows, driver profiles, offers, ratings, feedback, tips, support, large text, accessibility services, and the reservation foreground-service lifecycle were not exercised on-device.
- No performance profile, network-throttled run, production deployment, hosted migration, signed-in production flow, or payment was performed.
- Production `/privacy` and `/terms` returned 404 in the latest recorded read-only check. Source changes and local routes do not establish hosted deployment.
- Follow-up safety review found and fixed a tip settlement-gate bypass, retry handling that could have replaced a still-confirmable PaymentIntent, and reservation-monitor countdowns that could become stale during route requests. New focused Worker and Android tests cover these cases. These fixes remain local and have not been exercised against Stripe or PostgreSQL.

## Review

The route map and trip planner read clearly at the checked viewport sizes. Driver offer estimates, private driver identity, post-ride feedback/tips, AI support, and reservation monitoring depend on pending migrations and/or disabled gates; they remain unverified in a signed-in runtime. Reservation warnings are best-effort: the driver must explicitly start the foreground monitor, grant location and notification permissions, and maintain fresh location service. The app cannot identify Uber activity or guarantee an arrival.
