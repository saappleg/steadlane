# Preview deployment

## Preview target

- Worker: `steadlane-preview`
- URL: https://steadlane-preview.sapplegater.workers.dev
- Auth and booking database: the existing Supabase beta project configured in `wrangler.jsonc`
- Payments: disabled (`STRIPE_PAYMENTS_ENABLED=false`)
- Existing production Worker `steadlane`: unchanged

The Preview Worker uses public Supabase configuration from Wrangler vars. Set `SUPABASE_SECRET_KEY` and `GEOAPIFY_API_KEY` as Cloudflare Worker secrets in the dashboard. Never put their values in the repository or chat. Add `https://steadlane-preview.sapplegater.workers.dev/**` to Supabase Auth's allowed redirect URLs and set the Site URL to the Preview origin before testing email confirmation or password recovery. Verify SMTP delivery before inviting passengers.

Wrangler serves only the generated `public/` directory. `npm run build` copies the allowlisted browser files there; do not change the assets directory back to the repository root.

## Local checks

```sh
npm ci
npm test
npm run dev
```

For signed-in route and booking tests, provide the required secrets through an ignored `.dev.vars` file. Do not use real customer information. Run `npx wrangler deploy --dry-run` to validate the Worker bundle and asset allowlist before publishing.

## Deploy Preview

The root Wrangler config is explicitly named `steadlane-preview`; it does not define a production deployment. After applying the current Supabase migrations to the beta database and passing tests:

```sh
npx wrangler deploy --dry-run
npx wrangler deploy
```

The current GitHub Actions deploy workflow is manual and deploys this isolated Preview Worker from `main`. Production deployment needs a separate config, environment-scoped secrets, approval controls, and explicit owner launch authorization.

## Supabase migrations

The PR #2 beta documentation reports the initial booking and payment migrations were applied manually in its staging Supabase project. It also reports the recurring-idempotency follow-up migration was not applied. The new driver-overlap migration is also pending. Review the database state first, then apply the pending SQL in Supabase's SQL Editor or establish the CLI migration baseline before using `supabase db push`. Never blindly replay the initial migrations against an initialized project.
