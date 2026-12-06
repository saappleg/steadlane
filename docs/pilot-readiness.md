# Invite pilot readiness

## Current production state

Production app: https://steadlane.sapplegater.workers.dev. It uses the production Supabase project and serves the current passenger/driver app. Geoapify address autocomplete and a guest Cincinnati route quote were verified against the live Worker. The fare output is provisional.

Ride requests, driver lifecycle actions, and payments are disabled. Cloudflare has the production `GEOAPIFY_API_KEY` and `SUPABASE_SECRET_KEY` secrets. The Supabase Site URL is set to the production Worker and its redirect allowlist includes that origin. The recurring-idempotency, driver-overlap, and ride-lifecycle migrations were applied through the signed-in SQL Editor and verified: the ride status column, overlap trigger, and both RPCs are present. The preflight found zero overlapping assigned ride pairs. Custom SMTP remains disabled, and signed-in booking and driver flows have not been tested against production. Do not invite customers to book rides yet.

The owner reports that the vehicle rental terms and insurance explicitly allow independent paid passenger transportation. The owner also reports a stable public IP, reverse DNS, and outbound TCP 25 availability for a planned Proxmox-hosted sender. The shared browser currently has no Proxmox session open, and no sender domain has been provided, so the mail server and SMTP delivery are not configured. Service-area permits, approved rates, and customer-facing policies still need owner confirmation.

## Required setup and verification

1. Configure and verify authenticated SMTP delivery to Supabase Auth, keeping email confirmation enabled. A Proxmox-hosted sender is viable only if its mail domain has working SPF/DKIM/DMARC and TLS, the public IP has reverse DNS, and the ISP permits outbound SMTP; a home IP without these often has poor deliverability. The app needs transactional email delivery, not a full inbox server.
2. Using synthetic accounts, test sign-up and confirmation, sign-in, recovery, sign-out, passenger quote persistence, booking creation/retry/cancellation/history, driver availability, competing acceptance, scheduling conflicts, lifecycle transitions, and passenger status refresh.
3. Configure a Stripe test API key and test webhook secret on the production Worker, add the webhook endpoint, and verify Checkout, signed webhook retries, and test-mode payment lifecycle. Stripe payments remain disabled and no webhook endpoint is currently configured.
4. Before real rides, confirm insurance and vehicle rental terms explicitly cover independent paid passenger transport outside Uber and Lyft; personal or self-use coverage is not enough. Verify permits and operating rules for the service area; approve pricing, taxes, accessibility, cancellation/refund terms, support, and customer/driver conduct policies.

Do not set `BOOKING_ENABLED=true` or `RIDE_LIFECYCLE_ENABLED=true` until the signed-in production flows pass. Do not enable production payments until the payment and business gates pass. The production page is online, but the service is not open for customer rides.
