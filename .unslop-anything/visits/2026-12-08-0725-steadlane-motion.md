# Steadlane Motion and launch readiness

Reviewed: 2026-12-08

## Motion changes

- Web/PWA buttons now have a brief pressed response. State messages enter with a small opacity and vertical transition. Both honor the operating system's reduced-motion preference.
- Android signed-in screen changes use a 160 ms fade and 4 dp offset. The transition is disabled when Android animations are disabled. Old screens exit immediately so they do not overlap live polling.
- The PWA cache is now shell v6 with version 12 CSS, app, and API client assets so installed copies fetch the updated controls.
- The implementation follows Blacknest's state-led button and reveal patterns without adding a motion dependency: [Motion UI Button](https://blacknest.dev/motion/c/buttons/button), [Skeleton Loader and Reveal](https://blacknest.dev/motion/c/feedback/skeleton-loader-and-reveal).

## Launch checklist

Statuses distinguish source inspection from live checks. A gap means the item is absent or needs a deliberate owner decision.

| Check | Finding |
| --- | --- |
| Privacy policy | Gap. No policy page or link was found. The service handles account details, trip history, and precise driver location; policy content needs an owner/legal review. |
| Terms and conditions | Gap. No terms page or link was found. |
| Frontend secrets | Pass in inspected source. The static asset allowlist excludes Worker code; the public config returns the Supabase publishable key, not a server secret. Production secret storage itself was not audited. |
| HTTPS | Gap. Production returned HTTP 200 without redirecting to HTTPS. HSTS was absent. HTTPS responses include a CSP with upgrade-insecure-requests and the observed security headers. |
| Cookie consent | No consent banner found. Source uses session storage for authentication and contains no analytics integration. Production browser cookie behavior and third-party storage were not inspected, so complete a network/storage review before deciding whether consent UI is required. |
| Meta title and description | Pass. Production HTML includes a page title and description. |
| Social preview | Gap. No Open Graph or Twitter card metadata or preview image was found. |
| Favicon | Pass. The site links to the existing Steadlane SVG icon. |
| Sitemap and robots | Partial. Production robots.txt is served by Cloudflare with content-signal guidance; it has no Steadlane-specific crawl rules. sitemap.xml returns 404. |
| Image alt text | Pass for current content. There are no content img elements; map tiles are decorative and hidden from assistive technology. |
| Image compression | No current issue found. The only local image asset is a 497-byte SVG; no raster content images need compression. |
| Page load speed | Not measured. Source-size review is not a substitute for Lighthouse or field Web Vitals. |
| Color contrast | Partial. Sampled light/dark text and surface pairs passed WCAG AA; this was not a complete component-by-component contrast audit. |
| Mobile responsiveness | Partial. Responsive breakpoints and 44–48 px controls exist. README records an earlier 375–1920 px light/dark review; this round only rechecked the signed-out desktop view. The new owner panel and 200% zoom remain unverified. |
| Custom 404 | Gap. An unknown production path returns an empty 404 response, not a branded page. |
| Broken links | Partial pass. The inspected HTML has no broken local anchor targets. External destinations were not opened. |
| Form validation | Partial. Route and account forms validate required values. The signup phone input accepts arbitrary text despite its format hint. |
| Spam protection | Partial. Address, route, and map requests have rate limits. Support submission has no CAPTCHA or per-user rate limit; Supabase Auth CAPTCHA settings were not verified. |
| Analytics | No analytics integration found. Add only with a defined privacy and consent decision. |
| Single clear CTA | Pass. The planner leads with “Get route and fare,” then asks for a ride request after presenting the estimate. |

## Production and local checks

- Production /api/config returned 200 and reported booking, lifecycle, and Stripe payment switches as false. No secrets were read.
- Production security headers observed: CSP, Permissions Policy, Referrer Policy, nosniff, and frame denial. HSTS was absent.
- The checkout has no Wrangler dependency; the local Worker is running with the documented Wrangler 4.171.0 CLI through npx. Local /api/config, /api/rates, and /api/address returned 200.
- Local /api/address?q=CVG now returns Cincinnati/Northern Kentucky International Airport first. Production still returns nearby places for the short CVG query; this source change has not been deployed.
- Unauthenticated GET /api/admin/accounts and role-update requests are rejected. Local booking requests return 503 while booking is disabled.
- The signed-out page was viewed at desktop width. The owner-only account panel could not be exercised with a signed-in owner, and no Android device was attached, so native animation and signed-in mobile behavior remain unverified.
- Source review cannot confirm whether production Supabase migrations, email delivery, authenticated booking, Stripe test flows, or backup recovery are configured.

## Follow-up order

1. Add reviewed privacy and terms pages, then decide whether any production storage requires a consent banner.
2. Redirect HTTP to HTTPS and add HSTS after confirming all subdomains are HTTPS-ready.
3. Add social preview metadata/image, a sitemap, and a branded 404 page.
4. Validate phone input; set a support abuse limit and verify Auth CAPTCHA settings.
5. Run Lighthouse/Web Vitals and signed-in mobile/accessibility checks on representative devices.
