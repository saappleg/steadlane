# Security policy

Steadlane is a public repository under active development. It is not currently approved for real customer or payment data.

## Reporting a vulnerability

Do not open a public issue with exploit details or personal information. Contact the repository owner privately through GitHub. Include affected version or commit, impact, and safe reproduction steps. Do not include credentials, passenger details, or live location data.

## Current safeguards and limits

- Booking API is disabled by default. Do not set `BOOKING_ENABLED=true` in any shared environment.
- Static assets are restricted to `public/`; secrets and runtime data do not belong in that directory.
- The Worker checks request origin and size, applies basic per-IP D1 rate limits, and validates routing outputs before calculating a quote.
- The current API has no authentication or authorization. In particular, booking details contain personal contact data. Do not enable it for public traffic.
- No payments are implemented. Never add card numbers, payment credentials, access tokens, real passenger data, database credentials, or signing keys to source control.

Security controls and launch readiness are tracked in [the production launch checklist](docs/production-launch.md). Reported issues should be verified and fixed before any production booking launch.
