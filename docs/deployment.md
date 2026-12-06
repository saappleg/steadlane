# Cloudflare Worker deployment

## Production

- Worker: `steadlane`
- URL: https://steadlane.sapplegater.workers.dev
- Supabase: production project `cfypnovyfipeqpfktuxc`
- Current switches: `BOOKING_ENABLED=false`, `RIDE_LIFECYCLE_ENABLED=false`, `STRIPE_PAYMENTS_ENABLED=false`
- Config: `wrangler.production.jsonc`

The current app has been deployed to this Worker. Geoapify autocomplete and an anonymous route quote were verified against the deployed Worker. The `GEOAPIFY_API_KEY` and `SUPABASE_SECRET_KEY` secrets are configured on this Worker. Do not set booking or lifecycle switches until signed-in production flows pass.

Supabase project secrets are not automatically available to Cloudflare Workers. `SUPABASE_SECRET_KEY` is now configured as a production Worker secret. Do not paste key values into chat, commit them, or put them in static assets.

For an authorized production code update:

```sh
npm ci
npm test
npm run build
npx wrangler deploy --config wrangler.production.jsonc --dry-run
npx wrangler deploy --config wrangler.production.jsonc
```

The root `wrangler.jsonc` remains the Preview Worker config. It does not inherit production secrets. Preview and production are separate Workers; the production Supabase project is currently configured in both. Avoid real customer data in Preview.

## Production auth setup

In Supabase Auth URL settings, the Site URL is `https://steadlane.sapplegater.workers.dev` and the exact origin is in the redirect allowlist. Custom SMTP delivery is still disabled and must be verified before inviting users.

## Database migrations

The app uses the production Supabase database; no Supabase Edge Functions are present in this repository. The recurring idempotency fix, driver overlap guard, and ride lifecycle migration have been applied and verified in production. The overlap preflight found no conflicting assigned rides. Never blindly replay the initial schema migrations against an initialized database.

## Local checks

```sh
npm ci
npm test
npm run dev
```

The local Worker needs public Supabase configuration and ignored `.dev.vars` secrets for authenticated quote and booking tests. Use synthetic accounts only. The generated `public/` directory is the only static asset upload source; do not change it to the repository root.
