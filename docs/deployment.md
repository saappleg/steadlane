# Cloudflare Worker deployment

## Production

- Worker: `steadlane`
- URL: https://steadlane.sapplegater.workers.dev
- Supabase: production project `cfypnovyfipeqpfktuxc`
- Current switches: `BOOKING_ENABLED=false`, `RIDE_LIFECYCLE_ENABLED=false`, `STRIPE_PAYMENTS_ENABLED=false`
- Config: `wrangler.production.jsonc`

The current app has been deployed to this Worker. Geoapify autocomplete and an anonymous route quote were verified against the deployed Worker. The `GEOAPIFY_API_KEY` secret is configured on this Worker. Do not set booking or lifecycle switches until the Supabase server key and relevant database migrations are configured and verified.

Set `SUPABASE_SECRET_KEY` as a Cloudflare Worker secret for `steadlane`. Supabase project secrets are not automatically available to Cloudflare Workers. Do not paste key values into chat, commit them, or put them in static assets.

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

In Supabase Auth URL settings, set the Site URL to `https://steadlane.sapplegater.workers.dev` and allow that exact origin's confirmation and recovery redirect paths. Verify custom SMTP delivery before inviting users. These settings have not been verified from the signed-in Supabase dashboard.

## Database migrations

The app uses the production Supabase database; no Supabase Edge Functions are present in this repository. Review the existing database before applying any migrations. The recurring idempotency fix, driver overlap guard, and ride lifecycle migration must be verified in the target project before booking and lifecycle flags can be enabled. In particular, the overlap migration aborts if existing assigned rides overlap. Never blindly replay the initial schema migrations against an initialized database.

## Local checks

```sh
npm ci
npm test
npm run dev
```

The local Worker needs public Supabase configuration and ignored `.dev.vars` secrets for authenticated quote and booking tests. Use synthetic accounts only. The generated `public/` directory is the only static asset upload source; do not change it to the repository root.
