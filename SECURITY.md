# Security policy

Steadlane is an invite-oriented beta in active development. Do not use it for production payment credentials or real passenger data until launch gates are verified.

## Reporting a vulnerability

Do not open a public issue with exploit details or personal information. Contact the repository owner privately through GitHub. Include affected commit, impact, and safe reproduction steps. Do not include credentials, passenger details, or live location data.

## Current safeguards and limits

- Supabase Auth validates user sessions; private records rely on database row-level security and narrow server RPCs.
- Booking mutations require same-origin requests and server-side input validation. Fare totals come from Worker route metrics and server rates.
- Address search, route estimates, and map proxy have Cloudflare rate limits.
- Payment code only accepts Stripe test-mode secrets and remains disabled in Preview. Webhooks verify Stripe signatures.
- The static asset allowlist excludes source Worker code, tests, migrations, and repository documentation.
- A follow-up database trigger prevents overlapping assigned ride windows; it is not verified until applied to the beta database.

Never commit API keys, Supabase server secrets, payment secrets, customer information, ride records, or signing keys. Store server credentials in Cloudflare Worker secrets and keep them out of browser code and logs. See [pilot readiness](docs/pilot-readiness.md) and [production launch gates](docs/production-launch.md).
