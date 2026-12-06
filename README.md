# Steadlane

Steadlane is an invite-oriented passenger and driver ride-request beta for the Greater Cincinnati region. The active application runs as a Cloudflare Worker with Supabase Auth/Postgres and Geoapify route services. The existing beta implementation already has passenger sign-up/sign-in, route estimates, saved ride requests, scheduled recurring requests, driver availability and accept/decline actions. Stripe Checkout is test-only and disabled.

## Current launch state

The current passenger/driver app is deployed to the production Worker at [steadlane.sapplegater.workers.dev](https://steadlane.sapplegater.workers.dev), using the production Supabase project. Production address autocomplete and a guest Cincinnati route quote have been verified. The Supabase server secret is configured on the Worker, the Site URL and allowed redirect are configured, and the recurring-idempotency, overlap guard, and ride-lifecycle migrations have been applied and verified. Custom SMTP and signed-in production flow checks remain outstanding. Ride requests, ride lifecycle updates, and payments remain disabled. Stripe is test-only in the app; production test keys and a webhook destination have not been configured. This is not ready for customer bookings or paid rides.

The active pilot uses Supabase because the existing implementation already provides managed accounts, row-level access controls, booking transactions and scheduling; the D1 branch was only an unauthenticated scaffold. A D1 database created during initial setup is currently unused. See [the repository audit](docs/repository-audit.md) for that decision and the open PR review.

The production database has the recurring booking idempotency fix, [driver overlap migration](supabase/migrations/20261128190000_prevent_driver_overlapping_bookings.sql), and [ride lifecycle migration](supabase/migrations/20261129000100_ride_lifecycle.sql). The overlap migration locks assignments per driver and rejects intersecting ride-time windows; the lifecycle migration adds guarded driver status updates and ride event history. Signed-in production integration tests are still required before enabling requests.

The exact external setup and launch gates are listed in [pilot readiness](docs/pilot-readiness.md) and [production launch](docs/production-launch.md). Do not enable live payment processing or real customer bookings until the owner verifies the legal, insurance, business, and service-area requirements.

## Fare estimate

The Worker computes fares from route-provider metrics. Current rates remain provisional:

- $3 base fare
- $1.80 per mile
- $0.30 per driving minute
- $8 minimum subtotal
- $1 booking fee

Stop pricing is unset. A route with intermediate stops is not bookable until a stop fee is approved and configured. Do not advertise these values as approved prices.

## Local development

Requirements: Node.js 20 or later and npm.

```sh
npm ci
npm test
npm run dev
```

The local Worker needs the public Supabase URL and publishable key, plus server secrets in an ignored `.dev.vars` file for authenticated quote and booking flows. Use synthetic accounts only. The database schema is maintained in `supabase/migrations/`; follow the existing beta setup notes before applying migrations to an already initialized Supabase project.

## Hosting and secrets

`wrangler.jsonc` targets the Preview Worker; `wrangler.production.jsonc` targets the production Worker named `steadlane`. Both use the production Supabase project, and both keep booking and payment switches off. Wrangler serves only the generated `public/` directory. `GEOAPIFY_API_KEY` is configured as a secret on the production Worker; `SUPABASE_SECRET_KEY` is still required there before signed-in quotes and bookings can work. Never put secret values in Git, static assets, logs, or browser storage.

Stripe remains disabled. If test Checkout is later configured, use only rotated test-mode credentials and a verified test webhook. Production payment processing is not implemented or authorized.

## Documentation

- [API behavior](docs/api.md)
- [Preview deployment](docs/deployment.md)
- [Pilot setup](docs/pilot-readiness.md)
- [Production launch gates](docs/production-launch.md)
- [Repository and PR audit](docs/repository-audit.md)
- [Security policy](SECURITY.md)
