# WitLap release and recovery guide

## V5 RC4.3 private path (candidate; live staging remains RC3 until approved)

> **Live staging status (`2027-01-02 IST`):** `witlap-staging` remains on RC3 `4f2e38ba-42ba-43da-8e5d-6ab18e468b94` (`5.0.0-rc.3`, `rc3-e758aff83a60-*`). RC4.3 (`5.0.0-rc.4.3`, `rc4-3-<sha12>-<shellDigest12>`, cache `witlap-stage-v5-rc4-3-<shellDigest>`) is **not deployed**. Preserve the RC3 rollback mapping below until RC4.3 receives separate approval and deployment capture. Database rollback script: `supabase/staging/rc4_learning_sync_rollback.sql` (not applied remotely).

The private application lives at https://staging.witlap.tech/v5/. The fallback is https://witlap-staging.pusprajsharma314.workers.dev/v5/. Both must sit behind Cloudflare Access. Use one origin throughout a test. Each has its own cookies, verifier, browser storage and offline cache. The root application and V5 are different builds. The stable production origin is https://witlap.tech. Keep it on the approved release until a separate founder decision.

### Reproduce the candidate

1. Check out the exact develop/v5 revision with Node 24 and run npm ci. Do not load production files. Run bash tools/rc-ci.sh with CHROMIUM, WEBKIT and AXE_JS set to compatible local binaries and axe.min.js. The private B012_CASES path is optional for public CI. The test driver exercises only synthetic loopback data. Run python tools/rc2-mobile.py separately on the same build. Preserve logs privately. Test-only data, signed redirects and contact information do not belong in public artifacts.
2. For a full root rehearsal use the staging settings in .env.example and the staging publishable key. Run npm run build:staging and node tools/env-guard.mjs --verify-deploy staging. Use placeholder credentials for offline checks only. Never upload a placeholder root. A V5-only update uses node tools/build-v5.mjs followed by node tools/v5-worker.mjs. The Worker module embeds the V5 shell. Reuse the existing root assets and runtime. Confirm the 13 static shell entries are available and the two font filenames still match.
3. Inspect .wrangler/v5/version.json. Reject local, untracked or private-media variants. The application release, Git SHA, build ID, time and staging designation differ from the Cloudflare version ID. Check /v5/version.json after Access and Profile → About WitLap. The service worker excludes this endpoint, callback queries, entitlement previews, account code, login configuration and RPC responses. The cached shell may work offline after prior authorised access. Never use real data on a shared test device.
4. On both staging hosts verify Access redirects without credentials for /v5, /v5/, /v5/entry.js, /v5/config, /v5/today, /v5/version.json and /v5/membership-preview.json. Never store redirects or assertions. Check the Worker target, single allow policy, preview URLs disabled, prior deployment ID, live digest and all four bindings. Abort on drift. V5 refuses unfamiliar HTTPS origins and missing edge assertions. The presence check cannot authenticate a person. Keep Access enabled at the edge.
5. The staging-only publisher uploads a version with keep_assets and strict inherited secret bindings and checks the active version before switching. Keep ASSETS, SHADOW_LAB and both V5 secrets. Confirm runtime and compatibility date exactly. A previous undeployed upload is a stop condition. Inspect its origin before continuing. Do not delete versions to clear this check. Verify the active module digest, preserved bindings and Access after deployment. Keep a private mapping of version ID, build identifier, source SHA, digest and rollback target.
6. **Private staging rollback reference & procedure (verified read-only `2027-01-02 IST`, no credentials):**
   - **Current active `witlap-staging` version (`100%` traffic):** `4f2e38ba-42ba-43da-8e5d-6ab18e468b94` (`Private V5 e758aff83a60`, version created `2027-01-01T11:53:04.242Z`, deployed `2027-01-01T11:54:27.577Z`, `"Restore RC3 e758aff after verified recovery drill"`). No split traffic and no undeployed newer version.
   - **Verified prior RC3 rollback target:** `c169bd16-29c9-414d-8b8a-b20fb1b8c5e8` (`Private V5 245dbb556c20`, created `2027-01-01T11:39:53.149Z`; exercised in the `2027-01-01T11:54:23.849Z` recovery drill).
   - **Verified older RC2 fallback:** `9cad0f41-c005-49c4-97c3-a561bebd9dba` (`RC2 14858eb`, created `2026-12-31T20:46:17.715Z`; exercised in the `2027-01-01T11:42:16.419Z` rehearsal). Note older releases do not render separate newer lesson stores; device data stays preserved.
   - **Mandatory pre-deployment version capture:** Immediately before *any* new staging deploy, run `npx wrangler deployments list --name witlap-staging` and `npx wrangler versions list --name witlap-staging` and record the active `100%` Version ID, deployment timestamp, commit SHA, and `buildId` privately (never commit tokens or account IDs). Abort if traffic is split or an undeployed newer version exists.
   - **Rollback steps (staging Worker only):** Pause internal testing and preserve device exports. Run `npx wrangler rollback <RECORDED_PRIOR_VERSION_ID> --name witlap-staging` (do not delete versions or wipe browser site data). If a drift or post-deploy check fails, keep Cloudflare Access enabled and reconcile concurrent deployments before switching traffic.
   - **Post-rollback verification:** Confirm unauthenticated `302` Access redirects on all 8 paths (`/v5`, `/v5/`, `/v5/version.json`, `/v5/entry.js`, `/v5/config`, `/v5/today`, `/v5/qa/`, `/v5/membership-preview.json`) across **both** `staging.witlap.tech` and `witlap-staging.pusprajsharma314.workers.dev`; check `/v5/version.json` and **Profile → About WitLap** inside an authorised browser; verify `witlap` production remains untouched (`3ade7d3c-bfb5-4ad0-9287-a1a5d88eb30d`).
   - **Separate database rollback considerations:** Worker rollback never mutates Supabase. Do **not** roll back `rc2_recovery` or wipe site data. `supabase/staging/rc4_learning_sync.sql` is **not applied remotely**; if ever applied on staging later, rolling it back requires its own separate explicit DDL (`drop function public.witlap_learning_sync`, `drop table witlap_private.learning_backups`, and the `witlap_private.learning_*` helpers including `learning_rates_answer(text)`), leaving `rc1_backups`, `witlap_rc1_sync`, and `lap_backups` intact.

### Authentication and manual setup

- RE-01, RE-02 and RE-07 use the exact origins above. Set the staging Supabase site URL to https://staging.witlap.tech and explicitly allow https://staging.witlap.tech/v5/ plus https://witlap-staging.pusprajsharma314.workers.dev/v5/ for PKCE. Keep separate root callbacks where root testing is required. Do not use wildcard redirects. The Google client must allow https://ngyqmqecdmkygsajvvia.supabase.co/auth/v1/callback and the intended test accounts. Keep nonce checks on. An Access session does not sign in to the app.
- Use test identities. Cancel once. Sign in, reload the same tab, compare before copying any guest progress, verify the backup on another browser and confirm a different identity cannot see it. Profile offers a separate copy of missing guest techniques. Lesson history stays on this device. Verify context loss on app-to-browser transitions, sign out, expiry and reconnect. The team must verify actual consent and callback behavior on both mobile platforms.
- RE-03 requires protected main with a review and release checks, no force pushes or deletion, and founder-controlled merges. Check the existing settings before edits. Keep develop/v5 fast-forward development available. Restrict the staging environment to develop/v5 and production to main with mandatory founder review. Pin the deployment code and review changes to workflows, build code and release policy before enabling writes.
- RE-04 requires a token limited to Individual Workers → witlap-staging with the minimum version upload, deployment and read access. Never use an account-wide write token. Do not grant route, DNS, Access, billing or production rights. Confirm resource scope in the provider console. Provision CF_STAGING_TOKEN as a staging environment secret and CF_STAGING_ACCOUNT as a staging variable. Never put them in a pull request or a VITE variable.
- RE-05 and RE-06 are in .github/workflows/private-staging.yml. CI on push and pull request has read-only repository permissions. Publishing is opt-in. Only after scope and Access checks set the repository variable ENABLE_PRIVATE_STAGING to true. Run two synthetic revisions to check serialization and refusal of stale heads. Disable that variable when using the manual path. The publisher only changes the V5 module. Changes to the shared root require a separate tested asset build.
- RE-08 is an inactive manual template in docs/production-release.yml.example. Keep it out of workflows until separately authorised. Verify the reviewed main SHA and private evidence, production-only environment variables, a distinct token restricted to the stable Worker, prior version and rollback procedure. Require founder environment approval for every production deployment. The current stable entry excludes V5. Never promote this staging module or its bindings directly. RE-09 is this guide and RE-10 is the private rehearsal above.

### Checks for the founder

Use a clean browser, continue as a guest and try Learn → Multiply by 25. Compare the two orders of calculation, move the slider and try the odd example. Complete notebook practice, independently answer the next question and then solve the shop problem. Test Back, restart offline, reconnect and revisit on another IST day. Verify that attempts, guesses and assisted solves stay distinct. Try Profile → Compare membership options. This is a fixture with no payments and no paid content. Test the earlier Daily Lap independently, including two scripted second opinions, first-choice preservation, sharing cancellation and subsequent recovery.

---

## Historical V4 baseline and root build procedure

The following initialization record is retained for rollback context. Use the current V5 instructions above for private module updates. Any older live URLs or migration counts below are historical.

Canonical public beta URL: `https://witlap.pusprajsharma314.workers.dev` (Worker: `witlap`, output: `dist-production/`)
Private staging URL (Cloudflare Access protected): `https://witlap-staging.pusprajsharma314.workers.dev` (Worker: `witlap-staging`, output: `dist-staging/`)

- **Production Supabase:** `npkqqghuqrfftumsvbkg` (`https://npkqqghuqrfftumsvbkg.supabase.co`)
- **Staging Supabase:** `ngyqmqecdmkygsajvvia` (`https://ngyqmqecdmkygsajvvia.supabase.co`)
- **Approved V4 baseline (unchanged):** `v4.0.0-beta.2` (`d9fab2a`) — live `witlap` Version ID `3ade7d3c-bfb5-4ad0-9287-a1a5d88eb30d`
- **Private staging baseline (initialized 2026-12-29 UTC):** `develop/v5` (app code from `2fe8f0b`) — live `witlap-staging` Version ID `ddb21fce-cc4f-4ea6-8653-a3ea395b97f9` (prior: `bf43154c-7298-4b33-8d78-a18af08871a6`)

## 1. Workspaces & branch workflow

| Workspace | Branch | Purpose | Env files (all gitignored) |
| --- | --- | --- | --- |
| `/Users/pushp/Desktop/WitLap` | `main` | Stable production release & approved hotfixes | `.env.local` (shared), `.env.staging.local`, `.env.production.local` |
| `/Users/pushp/Desktop/WitLap-V5` | `develop/v5` | Isolated V5 development worktree | `.env.local` (shared), `.env.staging.local` (**no production env**) |

- **Preserved references:** `main` (`d9fab2a`), `v4/launch-candidate` (`d9fab2a`), tags `v4.0.0-beta.1` (`782eac6`) and `v4.0.0-beta.2` (`d9fab2a`). Do not delete release branches or force-push.
- **Hotfix synchronization:** Fix production regressions on a short-lived hotfix branch off `main`, verify on staging, obtain founder approval, merge to `main` and tag, deploy from `WitLap`, then cherry-pick or merge `main` back into `develop/v5` in `WitLap-V5`.
- **Release approval rules:** Pushing to `main` does not trigger automated production deploys (no `.github/` workflows exist). Production deploys, DNS changes, database migrations, and payment activation each require explicit founder approval.
- **Security boundary note:** Branch checks in `tools/env-guard.mjs` are workflow guardrails, **not** a security boundary. Enforce real separation with scoped Cloudflare and Supabase credentials/tokens and by keeping `.env.production.local` out of V5 workspaces.

## 2. Environment separation & Vite modes

All `.env*` files except `.env.example` are gitignored (`.gitignore`). Never commit or print secret keys, service-role keys, database passwords, or OAuth client secrets.

- **`.env.local` (shared only):** `VITE_SUPPORT_EMAIL=<verified-support-inbox>` (preserved locally in both workspaces), `VITE_SIGNUP_URL=`, `VITE_TURNSTILE_SITE_KEY=`
- **`.env.staging.local`:** `VITE_PUBLIC_SITE_URL=https://staging.witlap.tech`, `VITE_SUPABASE_URL=https://ngyqmqecdmkygsajvvia.supabase.co`, staging `sb_publishable_` key
- **`.env.production.local` (stable workspace only):** `VITE_PUBLIC_SITE_URL=https://witlap.tech`, `VITE_SUPABASE_URL=https://npkqqghuqrfftumsvbkg.supabase.co`, production `sb_publishable_` key

| Command | Mode | Output | Supabase target | Safeguards |
| --- | --- | --- | --- | --- |
| `npm run dev` | `staging` | in-memory dev server (`127.0.0.1:5179`, `strictPort: true`) | `ngyqmqecdmkygsajvvia` | Refuses production project ref; never falls back to production |
| `npm run check` | `test` | `dist/` (guest build) | none | `env-guard --verify-test-env` blocks prod ref during tests; 37 unit tests + `tsc` + guest build |
| `npm run build:staging` | `staging` | `dist-staging/` | `ngyqmqecdmkygsajvvia` | Exact origin/key/Wrangler check, injects `noindex, nofollow`, tightens CSP to staging origin, writes `.witlap-build.json` |
| `npm run deploy:staging` | `staging` | `dist-staging/` → `witlap-staging` | `ngyqmqecdmkygsajvvia` | Verifies `.witlap-build.json`, `noindex`, exact staging CSP (no wildcard), zero prod ref, zero secrets |
| `npm run build:production` | `production` | `dist-production/` | `npkqqghuqrfftumsvbkg` | Exact origin/key/Wrangler check, no `noindex`, tightens CSP to prod origin, writes `.witlap-build.json` |
| `npm run deploy:production` | `production` | `dist-production/` → `witlap` | `npkqqghuqrfftumsvbkg` | Branch guard (`main`/`v4/launch-candidate`) + verifies `.witlap-build.json`, prod CSP, zero staging ref, zero secrets |

`vite.config.ts` replaces `https://*.supabase.co` in each build's `_headers` output during `closeBundle()` so deployed CSP `connect-src` allows only that environment's Supabase origin. `.witlap-build.json` is excluded from both Wrangler uploads (`public/.assetsignore`) and service-worker precaching (`tools/cache.mjs`).

## 3. Staging Supabase (`ngyqmqecdmkygsajvvia`) state & verification record

**Status: Initialized and verified (2026-12-29 UTC).** Do not run mutating commands against production (`npkqqghuqrfftumsvbkg`) and do not copy production user data into staging. If direct IPv6 connections fail, use the staging IPv4 Session Pooler URL (`postgresql://postgres.ngyqmqecdmkygsajvvia:***@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`) via an ephemeral shell variable `STAGING_DB_URL` (never commit or write credentials to disk).

### Applied migration history (4/4 synchronized on staging)

| Version | Migration file | Purpose |
| --- | --- | --- |
| `20261229170957` | `20261229170957_beta.sql` | `public.beta_signups` (service-role only, RLS enabled) |
| `20261229171008` | `20261229171008_progress.sql` | `public.lap_backups`, `public.plus_interest`, `public.rotate_lap_revision()`, owner RLS & column grants |
| `20261229171016` | `20261229171016_reader.sql` | `witlap_private` tables, `authorised_page()`, `public.read_book_page()` |
| `20261229231657` | `20261229231657_rls_auto_enable_hardening.sql` | Idempotent `REVOKE EXECUTE` on `public.rls_auto_enable()` from `PUBLIC`, `anon`, `authenticated` |

### Verified security & isolation results (staging)

- **Auth providers:** `GET /auth/v1/settings` → `200`, `enabled providers: ['google']` (Email disabled).
- **Private schema exposure:** `GET /rest/v1/books?select=*` (`Accept-Profile: witlap_private`) → `406 PGRST106` (`Only the following schemas are exposed: public, graphql_public`).
- **Anonymous denials (live Data API):** `beta_signups`, `lap_backups`, `plus_interest`, and `rpc/read_book_page` all return `401` (`42501 permission denied`).
- **RLS:** `rowsecurity = true` on all 8/8 tables (`public.beta_signups`, `public.lap_backups`, `public.plus_interest`, `witlap_private.books`, `witlap_private.book_pages`, `witlap_private.orders`, `witlap_private.payment_events`, `witlap_private.entitlements`).
- **Policies:** `own_backup` (`ALL`, `{authenticated}`, `lap_backups`) and `own_signal` (`ALL`, `{authenticated}`, `plus_interest`) only; zero client policies on `beta_signups` or `witlap_private.*`.
- **Function ACLs:** `rls_auto_enable` and `rotate_lap_revision` → `anon_exec=false`, `auth_exec=false`, `svc_exec=true` (`rls_auto_enable` `proacl={postgres=X/postgres,service_role=X/postgres}`); `read_book_page` → `anon_exec=false`, `auth_exec=true`, `svc_exec=true`; `witlap_private.authorised_page` → `anon_exec=false`, `auth_exec=true`, `svc_exec=false`.
- **Column grants:** zero `anon` privileges; `authenticated` holds `SELECT` (`payload`, `revision`, `saved_at`, `user_id`) + `INSERT/UPDATE` (`payload`) on `lap_backups`, and `SELECT` (`monthly_inr`, `recorded_at`, `user_id`) + `INSERT` (`monthly_inr`) on `plus_interest` (plus table-level `DELETE`).
- **Event trigger:** `ensure_rls` remains enabled (`evtenabled='O'`).
- **Supabase advisors (`ngyqmqecdmkygsajvvia`):** `No issues found` (`{"results":[]}`).
- **Local regression suite:** `node tools/database.mjs` (using pinned `@electric-sql/pglite@0.6.4` in `devDependencies`) passed all 3 suites including double-run idempotency of `20261229231657_rls_auto_enable_hardening.sql`. `npm run check` passed (`37/37` tests, `tsc`, guest build). `npm audit` reported `0` vulnerabilities.

### Environment isolation evidence (`witlap-staging`)

- **Build & deploy guard:** `dist-staging/.witlap-build.json` (`target=staging`, `supabaseRef=ngyqmqecdmkygsajvvia`, `siteOrigin=https://witlap-staging.pusprajsharma314.workers.dev`, `workerName=witlap-staging`, `outDir=dist-staging`); zero `npkqqghuqrfftumsvbkg` refs; `noindex, nofollow` present; CSP tightened to `https://ngyqmqecdmkygsajvvia.supabase.co` (no wildcard).
- **Live edge check:** `GET https://witlap-staging.pusprajsharma314.workers.dev/` → `302` to Cloudflare Access (`noisy-dream-e11b.cloudflareaccess.com`, `cache-control: private, no-store`).
- **Worker runtime check (`wrangler dev --env staging`):** `GET /` → `200` with tightened CSP, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cache-Control: no-cache`; `GET /manifest.webmanifest` → `200 application/manifest+json`; `GET /sw.js` → `200 text/javascript` (network-first navigation, `redirect: "error"` on install, excludes `/index.html` and `.witlap-build.json`); `GET /assets/does-not-exist.js` → `404 no-store`; `GET /.witlap-build.json` → `404`.
- **Production unchanged (read-only):** `witlap` live Version ID `3ade7d3c-bfb5-4ad0-9287-a1a5d88eb30d` (`GET /` → `200 OK`); production DB migration history remains `3/3` (`20261229170957`, `20261229171008`, `20261229171016`).

### Known schema & header drift vs. production

1. **Migration history:** `20261229231657_rls_auto_enable_hardening.sql` is applied on staging (`4/4`) and **not yet recorded** in production's `supabase_migrations.schema_migrations` (`3/3`). Production's live `public.rls_auto_enable()` `proacl` already matches (`{postgres=X/postgres,service_role=X/postgres}` from out-of-band hardening), so applying this idempotent migration during the next approved production release reconciles history cleanly with zero behavioral change.
2. **Production CSP header:** Live production `witlap` (`v4.0.0-beta.2` / `d9fab2a`) still sends `connect-src 'self' https://*.supabase.co` until the next approved production build/deploy from `main` picks up the tightened per-environment CSP allowlist.
3. **Production advisor:** Production reports `auth_leaked_password_protection` (`WARN`) while Email auth is disabled (expected/informational); staging reported `0` issues.

### Remaining manual acceptance tests (founder participation required)

- Confirm staging Supabase Dashboard → **Authentication → URL Configuration → Redirect URLs** includes `http://127.0.0.1:5179/` and `https://witlap-staging.pusprajsharma314.workers.dev/`, and **Google → Skip nonce check** is OFF.
- Through Cloudflare Access on `https://witlap-staging.pusprajsharma314.workers.dev/`, verify: Google sign-in, reload session persistence, cloud backup save/restore/delete, Plus interest signal + withdrawal, stale revision conflict across two tabs, two-account isolation with two dedicated synthetic test accounts, unauthorized `read_book_page` returning `null`, and offline reload after SW install.

### Safe re-run commands (future fresh environments)

```sh
# Confirm target ref matches intended environment before running (never paste secrets in logs)
npx --yes supabase migration list --remote="$TARGET_DB_URL"
npx --yes supabase db push --dry-run --remote="$TARGET_DB_URL"
npx --yes supabase db push --remote="$TARGET_DB_URL"
npx --yes supabase db advisors --remote=<PROJECT_REF> --output-format json
```

## 4. Account deletion & support handling

- Users can independently delete their cloud backup (`Account & backup → Delete backup`) and withdraw Plus interest (`Withdraw interest`) without contacting support.
- Local progress is cleared via `Privacy → Clear saved progress` (does not affect cloud backup or downloaded PDFs).
- For full account removal requests received at `VITE_SUPPORT_EMAIL`:
  1. Verify requester owns the email address.
  2. Delete the user's rows from `public.lap_backups` and `public.plus_interest` (or delete the Auth user in Supabase Dashboard → Authentication → Users, which cascades `lap_backups` and `plus_interest`).
  3. Check `public.beta_signups` separately only if the optional waitlist is enabled.
  4. Never expose user data or tokens in tickets/logs.

## 5. Rollback vs. disabling public `workers.dev` access (two independent controls)

**A. Roll back Worker code/assets only** (does **not** roll back database records/migrations and does **not** disable `workers.dev` if it is enabled):

```sh
# List recent versions (production or staging)
npx wrangler deployments list --name witlap
npx wrangler deployments list --name witlap-staging

# Roll back immediately to a known-good version ID:
#   production pre-beta baseline: 5e38f480-3987-4cdc-aad0-e1b138e26cc3
#   staging prior baseline:       bf43154c-7298-4b33-8d78-a18af08871a6
npx wrangler rollback <VERSION_ID> --name witlap
npx wrangler rollback bf43154c-7298-4b33-8d78-a18af08871a6 --name witlap-staging
```

**B. Disable public `workers.dev` access independently** (takes the public beta URL offline immediately with HTTP `404`, without deleting the `witlap` Worker or its history):

- **Dashboard (fastest emergency kill switch):** Cloudflare Dashboard → **Workers & Pages → witlap → Settings → Domains & Routes → `workers.dev` → Disable**.
- **CLI / config:** Set `"workers_dev": false` under `env.production` in `wrangler.jsonc` and run `npm run deploy:production` from `/Users/pushp/Desktop/WitLap`.

*Remember:* Rollback and disabling `workers.dev` do not modify Supabase data, auth sessions, or RLS policies.

## 6. Post-deploy smoke checks (after any approved deploy)

- `GET <origin>/` → `200`, `Cache-Control: no-cache`, HSTS, tightened CSP (no wildcard `*.supabase.co`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- `GET /manifest.webmanifest` → `200`, `application/manifest+json`, `Cache-Control: no-cache`.
- `GET /sw.js` → `200`, `text/javascript`, `Cache-Control: no-cache`.
- `GET /assets/does-not-exist.js` → `404`, `Cache-Control: no-store`.
- Staging remains gated by Cloudflare Access (`302` → `cloudflareaccess.com/cdn-cgi/access/login/...`).
- Production serves `200` with no `noindex` meta tag and no Access gate.
