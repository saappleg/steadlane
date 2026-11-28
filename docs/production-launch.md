# Production launch gates
This branch is a backend foundation, not a launch authorization.
- Configure a Cloudflare Worker, D1 binding DB, and static ASSETS binding; do not expose repository files as static assets.
- Implement an authenticated routing adapter returning distanceMiles and durationMinutes from verified addresses; enforce service area and canonical addresses.
- Configure ROUTING_URL and ROUTING_TOKEN as trusted server settings. Keep BOOKING_ENABLED disabled until all gates pass.
- Replace preview form with server quote and booking calls, explicit consent and clear requested versus accepted states.
- Add customer verification, abuse/rate limits, idempotent retries, driver authentication and authorization, schedule conflict checks, notification delivery and status tracking.
- Confirm vehicle capacity (provisional maximum four passengers), fare rates, cancellation/refund rules, payment provider and applicable transportation permits and commercial insurance.
- Implement privacy policy, data retention/deletion, monitoring, backups, accessibility, and end-to-end tests in staging before enabling bookings.
