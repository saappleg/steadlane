# Steadlane

Steadlane is an invite-oriented passenger and driver ride-request beta for the Greater Cincinnati region. The active application runs as a Cloudflare Worker with Supabase Auth/Postgres and Geoapify route services. The existing beta implementation already has passenger sign-up/sign-in, route estimates, saved ride requests, scheduled recurring requests, driver availability and accept/decline actions. Stripe Checkout is test-only and disabled.

## Current launch state

The isolated Preview Worker is [steadlane-preview.sapplegater.workers.dev](https://steadlane-preview.sapplegater.workers.dev). The integrated passenger/driver beta is deployed there. Ride requests and payments remain disabled. Address routing needs a Cloudflare Geoapify secret; sign-in needs the new Preview origin allowlisted in Supabase. Complete those setup steps and verify email delivery before external invitations. The preview is not approved for real paid passenger operations.

The active pilot uses Supabase because the existing implementation already provides managed accounts, row-level access controls, booking transactions and scheduling; the D1 branch was only an unauthenticated scaffold. A D1 database created during initial setup is currently unused. See [the repository audit](docs/repository-audit.md) for that decision and the open PR review.

Before driver acceptance is enabled, apply [the driver overlap migration](supabase/migrations/20261128190000_prevent_driver_overlapping_bookings.sql) and [the ride lifecycle migration](supabase/migrations/20261129000100_ride_lifecycle.sql) to the beta Supabase database and verify they succeed. The overlap migration locks assignments per driver and rejects intersecting ride-time windows; the lifecycle migration adds guarded driver status updates and ride event history.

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

`wrangler.jsonc` targets the isolated Preview Worker named `steadlane-preview`; it does not configure production. Wrangler serves only the files allowlisted by `.assetsignore`. The Worker secrets `SUPABASE_SECRET_KEY` and `GEOAPIFY_API_KEY` belong in Cloudflare Preview secrets. Never put secret values in Git, static assets, logs, chat, or browser storage.

Stripe remains disabled. If test Checkout is later configured, use only rotated test-mode credentials and a verified test webhook. Production payment processing is not implemented or authorized.

## Documentation

- [API behavior](docs/api.md)
- [Preview deployment](docs/deployment.md)
- [Pilot setup](docs/pilot-readiness.md)
- [Production launch gates](docs/production-launch.md)
- [Repository and PR audit](docs/repository-audit.md)
- [Security policy](SECURITY.md)
