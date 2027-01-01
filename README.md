## Private V5 development

For RC3 use the [V5 release and recovery guide](docs/Release-Runbook.md). Run the guest checks before private deployment. The stable root is separate from the lesson application. The V4 notes below document the earlier baseline.

# WitLap v4 · launch candidate

**Start with [the v4 guide](docs/V4.md).** This branch extends v3. The first lap and old reports retain their original keys. New laps personalise puzzle three by skill. The Library contains 19 source summaries, three WitLap notes and two forthcoming titles. Pip’s short voice cues are optional. Only user progress and score reports are exportable through the app.

**Release boundary.** The guest build works without a server. The staging Supabase database (`ngyqmqecdmkygsajvvia`, `4/4` migrations) and private `witlap-staging` Worker (`ddb21fce-cc4f-4ea6-8653-a3ea395b97f9`, Cloudflare Access protected) are initialized with automated security checks passing; interactive Google OAuth and two-account browser acceptance tests remain pending before V5 feature work. Production remains untouched at `v4.0.0-beta.2` (`d9fab2a` / `witlap` `3ade7d3c-bfb5-4ad0-9287-a1a5d88eb30d`). No manuscripts, prices for books, payment integration or live credentials ship here. Do not accept money against this build.

A mobile-first PWA with 14 rotating daily sets, 25 extra exercises, a private Think First scratchpad, a three-day memory check, optional focus exercise, 30-lap history, on-device PDF and score image. Scripted advice, no live model, no ad trackers and no mandatory account.

**Read [Integration.md](docs/Integration.md) before enabling Supabase.** The backend, policy migration and opt-in cloud interface are included. A blank .env runs the full local edition. Plus at INR 149 per month captures an optional interest signal only when the authenticated backend is configured. No checkout or paid plan is enabled. The separate Turnstile beta form is optional.

Try the first puzzle or choose Progress and See a sample week. Try a delayed self-check under Practice, then Exit sample to return to real data. Settings and more opens JSON export / import. Sample play never writes real progress. Download a PDF for a completed lap. The image export omits answer text and the timed exercise. External viewers may block downloads, so use a normal browser for exports.

**Release map.** src/views.ts and src/studio.css define the new screens. src/challenges.ts contains original practice tasks. src/progress.ts validates old and new records. src/api.ts and src/account.ts handle opt-in backup. src/share.ts draws the score card. src/pdf.ts and src/report.ts share scoring and explanations. The docs/MVP.md and docs/Reports.md files describe earlier milestones. This README and docs/Integration.md supersede older release guidance.

## Develop

Use Node 22.16+ (tested with Node 24) and npm. Keep the lockfile. Keep shared settings only (`VITE_SUPPORT_EMAIL`, `VITE_SIGNUP_URL`, `VITE_TURNSTILE_SITE_KEY`) in `.env.local`; put environment-specific URLs and publishable keys in `.env.staging.local` (`ngyqmqecdmkygsajvvia`) and `.env.production.local` (`npkqqghuqrfftumsvbkg`, stable `main` workspace only).

```sh
npm ci
npm run dev              # Staging mode on http://127.0.0.1:5179 (never falls back to production)
npm run check            # Test-mode unit tests (blocks prod ref) + guest build to dist/
npm run build:staging    # Verified staging build to dist-staging/ (noindex + staging CSP)
npm run deploy:staging   # Verify dist-staging/ stamp/CSP/assets, then deploy witlap-staging
npm run build:production # Verified production build to dist-production/ (prod CSP, no noindex)
npm run deploy:production # Branch guard (main / v4/launch-candidate) + verify + deploy witlap
```

Before sharing, run

```sh
npm run check
node tools/preview.mjs
npm run preview
```

The last command serves the guest `dist/` build locally. The service worker is registered only in production on HTTP(S). Use localhost or HTTPS for installation and offline tests. Open the generated WitLap_Preview.html directly for a portable demo. This version embeds the fonts, illustrations and logic. Installation requires hosting. File URL storage depends on the browser.

**Workspaces & hosting (v4+ / v5):** Cloudflare Workers Static Assets (`wrangler.jsonc`, `worker/index.ts`, pinned `wrangler` CLI) with `tools/env-guard.mjs` build/deploy safeguards. Keep `/Users/pushp/Desktop/WitLap` on `main` (production baseline) and develop v5 in `/Users/pushp/Desktop/WitLap-V5` (`develop/v5`, staging-only env files). See [docs/Release-Runbook.md](docs/Release-Runbook.md) and [docs/V4.md](docs/V4.md) for branch workflow, hotfix sync, staging DB setup, rollback, and custom domain (`playwithlap.tech`) instructions. Keep Hostinger/VPS notes below only if self-hosting a static `dist/` build elsewhere.

## Publish to playwithlap.tech

1. Confirm the domain spelling, DNS control and hosting. A registered domain alone does not tell you where its web files are served. Use a dedicated origin with a valid certificate. The worker controls the root. Do not use a subfolder or an origin that already hosts another app.
2. If using Hostinger file hosting, back up the existing document root and use a clean site. Copy only the contents of the new dist/ build so that index.html and sw.js are directly in public_html. Remove the uploaded ZIP afterwards. If using a VPS, point the HTTPS vhost root to the contents of dist/ instead. No Node server is needed in production.
3. Keep index.html, sw.js, the web manifest and fixed-name images revalidating on update. Use immutable caching only on hashed assets. Serve .webmanifest as application/manifest+json and .js as JavaScript. Redirect aliases to the canonical HTTPS apex. Do not redirect missing asset requests to index.html.
4. Upload new assets before switching the HTML and worker. Keep the prior build through the transition. Close all tabs and reopen online to test the updated cache. To roll back, restore the entire previous build, including the worker. Verify offline reload again.
5. Never upload the source ZIP, docs, .env files, database migration or server credentials to the static web root. To use another domain, set `VITE_PUBLIC_SITE_URL` to the canonical HTTPS origin (no trailing slash), update APP_ORIGIN and the bot-widget hostname if using beta signup, rebuild and verify canonical, Open Graph, and share links before inviting users.

Hostinger instructions are at [File Manager](https://www.hostinger.com/support/4548688-basic-actions-in-the-file-manager-in-hostinger/). If you only have a domain, use your existing HTTPS host. No hosting purchase is implied.

## Business email

Start with one real inbox, hello@playwithlap.tech. Route support@ to that mailbox if your email provider allows aliases. Set the provider’s actual mail and authentication DNS records. Verify a receive, send and reply from an external inbox first. Until then Feedback copies a note locally.

Copy .env.example to .env.local, set VITE_SUPPORT_EMAIL to the verified address, rebuild and upload dist/ again. This activates the mailto link. VITE_ values ship to the browser. Use only public values.

## Optional Supabase waitlist

Keep this disabled until there is a tested removal process. It collects an email request after completion. There is no mailing service or confirmation email in this build.

1. In a dedicated staging Supabase project, run supabase/migrations/20261229170957_beta.sql once in the SQL editor or via your reviewed migrations. It creates a primary key on normalized email, enables RLS, removes public role grants and permits service-role writes. Check that anonymous and authenticated REST requests cannot query or insert rows.
2. Create a Cloudflare Turnstile widget with the exact intended app hostname. Under Supabase Edge Function secrets set APP_ORIGIN to the full HTTPS origin without a trailing slash and TURNSTILE_SECRET_KEY to the private widget secret. The handler also requires the runtime-provided SUPABASE_URL and legacy SUPABASE_SERVICE_ROLE_KEY. If either is unavailable, keep signup disabled until the function is adapted and tested for your key configuration. Never expose these in the frontend.
3. With the Supabase CLI signed in to the staging project, run `supabase functions deploy beta-signup --project-ref YOUR_PROJECT_REF` from this directory. Confirm the public function uses the verify_jwt = false setting in supabase/config.toml. This is an unauthenticated endpoint by design. The handler requires matching Origin, Cloudflare site verification with matching hostname and action, valid input and explicit consent. CORS alone would not authenticate callers. Set a request-rate limit at the gateway before a broad campaign.
4. On the frontend set all three public values in .env.local. VITE_SIGNUP_URL is the complete HTTPS URL ending in /functions/v1/beta-signup. VITE_TURNSTILE_SITE_KEY is the public site key. VITE_SUPPORT_EMAIL is the tested inbox. Rebuild. If any are missing, the CTA stays hidden.
5. Use an address you control. Test success, duplicate with a fresh challenge, bad token, wrong host, expired challenge, unchecked consent and server outage. Expect generic success for a duplicate, no address disclosure, one row and no answers. Verify a deletion using the project dashboard. Repeat in production only after reviewing privacy copy, access, retention and unsubscribe handling.
6. Add verified double opt-in before a newsletter. Do not treat signup requests as verified ownership. Do not store unrelated data or join addresses to local scores. Monitor abuse and function costs. Disable the frontend CTA and undeploy the public endpoint if abuse occurs.

See [function auth](https://supabase.com/docs/guides/functions/auth), [function environment](https://supabase.com/docs/guides/functions/secrets), [database privileges](https://supabase.com/docs/guides/database/secure-data) and [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## Code map and review

- src/app.ts controls navigation, dialogs, browser storage, sharing and installation.
- src/game.ts defines state transitions, dates, scoring, reading and reasoning items. src/sets.ts supplies authored variations. Add cards to the tests as well. Version any changed pack definitions before shipping them to existing devices so an in-progress answer is graded against its original key.
- src/main.css holds layout, focus, touch and motion settings. public/ contains optimized art and third-party notices. docs/Pip.png is the high-resolution mascot.
- tools/cache.mjs versions the worker using the bytes of the static shell. tools/worker.js never caches requests to the beta function. The social preview is excluded.
- tests/ checks 14 rotations, answer changes, reopen flags, rollover and mocked function responses. These checks do not run a hosted provider.
- Test the actual phone path in Safari and Android Chrome. Verify guide skip and focus, narrow screens, increased text size, share fallback, restore and erase, installation, a second launch in airplane mode, midnight and cache updates. Test separately in Instagram’s in-app browser and a normal browser. State is browser-specific.

R2 is deliberately absent. The core game stays small and offline. If the video catalogue grows, use a separate media hostname for public material, retain private assets behind authorized delivery and provide captions and a user-initiated play button.


## Optional local release tests

`@electric-sql/pglite@0.6.4` is pinned in `devDependencies` (reproducible via `npm ci`) for the in-memory Postgres database regression suite (`tools/database.mjs`). `jsdom@31.3.0` remains outside the runtime lockfile for optional DOM emulation.

```sh
node tools/database.mjs
node tools/preview.mjs
npm install --no-save --package-lock=false jsdom@31.3.0
node tools/check-ui.cjs
```

The database test creates two fake users and Supabase-style roles in memory. It checks owner isolation, revision checks, partial column grants, deletion and invalid payloads. The UI test exercises a full lap, sample isolation, practices, self-review and local plans. Run UI tests with blank VITE_ settings. These do not validate live email delivery, the PostgREST gateway or a physical phone.

## Delivery

The companion PDF contains the pilot, research and pricing logic. Read docs/Integration.md for release setup. Keep AGENTS.md with the project root when opening in Antigravity.
