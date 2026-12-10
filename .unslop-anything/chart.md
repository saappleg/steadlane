# Chart

Stack: Cloudflare Workers with static HTML/CSS/JavaScript PWA; native Android Kotlin and Jetpack Compose; Supabase Auth/Postgres; Geoapify; Stripe.
Platforms: Android, responsive web, installable PWA.
Visits: on

## Top tasks
1. Passenger: plan a route, review its provisional fare, and request a listed or favorited driver.
2. Passenger: follow an assigned driver, then rate the completed ride and optionally tip afterward.
3. Driver: manage a profile, compare an offer's pickup and trip distances, and watch reservation arrival risk.

## Users and context
Passengers plan on phones and desktop, then may follow a driver from a phone. Drivers use the portal between rides and while working; active driving controls must stay simple and safe to reach.

## Brand
- Color: Steadlane deep green `#123d38`, with the existing green-neutral palette in `src/styles.css`.
- Type: system font stack on web; Android system/Material type roles in Compose.
- Keep: the estimate-first flow, clear provisional-price language, accessibility controls, and the existing green identity.
- Style: `material-you` on Android; apply its color/type roles to the existing web components, keeping native web controls, 2026-12-07.

## Accepted
- Shared visual language across Android, PWA, and website: requested by the owner; preserve each platform's own navigation and controls, 2026-12-07.
- Frosted glass: requested for functional navigation and live-tracking overlays only; solid high-contrast fallbacks elsewhere, 2026-12-07.
- Plain uppercase section eyebrows: allowed by the engineering design contract when they provide a short section label; keep them text-only and do not turn them into decorative badges, 2026-12-07.

## Off limits
- Production booking, ride-lifecycle, and payment switches: keep disabled until launch gates pass.
- Customer pricing, driver payout rules, and customer policies: do not finalize without owner approval.
- Hosted database migrations, production deploys, destructive data changes, and real payments: no execution in this implementation pass.
