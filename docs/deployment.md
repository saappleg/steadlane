# Preview deployment

## Current preview

- Worker: `steadlane-preview`
- URL: https://steadlane-preview.sapplegater.workers.dev
- D1: `steadlane-preview` (isolated, initialized with migration `0001_bookings.sql`)
- Booking: disabled (`BOOKING_ENABLED=false`)
- Production Worker `steadlane`: unchanged

The preview is public and currently serves only the illustrative passenger fare UI. Its API returns `503` by design. Do not invite customers to schedule rides through it yet.

## Local checks

```sh
npm ci
npm test
npm run migrate:local
npm run dev
```

`npx wrangler deploy --dry-run` checks the Worker bundle and public asset directory without publishing.

## Deploy this preview

The repository Wrangler config is deliberately named `steadlane-preview` and points only to the preview D1 database. After tests and a dry run pass:

```sh
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
```

Do not change `BOOKING_ENABLED` to true. Do not change the Worker name to `steadlane` or deploy this config as production. A future production environment needs its own database, configuration, secrets, monitoring, and explicit owner launch approval.

Wrangler OAuth credentials are stored outside the repository. Never commit them or put API tokens in project files. For GitHub Actions, use environment-scoped secrets and an approval-gated deployment workflow; the current workflow is a manual preview deployment and checks the Worker bundle first.
