# Steadlane

Steadlane is a mobile-first private transportation booking platform in development for the Greater Cincinnati area. The current application is a passenger-side fare preview. It is not a live ride service and must not be used to submit real passenger information.

## Current status

- Passenger preview: address and schedule form with a clearly labeled illustrative local fare estimate.
- Worker foundation: disabled-by-default API scaffold, server-calculated quotes, D1 schema, request bounds, origin checks, basic rate limits, and retry idempotency.
- Not implemented: verified customer/driver accounts, real routing provider, driver assignment and operations, payments, notifications, live tracking, admin functions, production monitoring, or launch policies.

See [the production launch gates](docs/production-launch.md) for completed controls and blockers. A quote preview or a `requested` booking is never a driver acceptance.

The most recent review of the available branches and drafts is in the [repository audit](docs/repository-audit.md).

The current isolated Cloudflare Preview and its deployment procedure are documented in [docs/deployment.md](docs/deployment.md). The current API surface and its limits are documented in [docs/api.md](docs/api.md). Invite-only pilot setup requirements are in [docs/pilot-readiness.md](docs/pilot-readiness.md).

## Local development

Requirements: Node.js 20 or later and npm. Install the pinned dependencies with `npm ci`, then run the test suite with `npm test`.

The passenger UI is static content under `public/`. Worker API source is under `worker/`; D1 schema migrations are under `migrations/`. Wrangler deploys only `public/` as assets, so repository documentation, tests, and configuration are not published as website files.

The Wrangler config targets the isolated `steadlane-preview` Worker and D1 database; it does not define a production environment. Local development uses a local D1 database. Run `npm run migrate:local` before `npm run dev`. No API credentials are needed for the UI preview. Routing credentials, when a provider has been selected, belong in local Wrangler secrets or Cloudflare secrets and must never be committed.

Booking is disabled in `wrangler.jsonc`. Keep `BOOKING_ENABLED` false or unset in all environments until authentication, authorization, provider verification, availability/conflict handling, and the production gates are complete. Do not enter actual customer information in development.

## Architecture

- Static passenger UI: `public/`
- Cloudflare Worker: `worker/index.js`
- D1 migrations: `migrations/`
- Pricing preview logic: `public/src/pricing.js`
- Pricing defaults are provisional and are not approved commercial rates.

The Worker is a foundation, not a complete production backend. Consult [docs/production-launch.md](docs/production-launch.md) before configuring staging or production.

## Security and reporting

Do not commit credentials, customer information, ride records, signing keys, or private configuration. Report security issues privately to the repository owner rather than filing public details. See [SECURITY.md](SECURITY.md).
