# WitLap — Release, Environment & V5 Workspace Runbook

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
- **`.env.staging.local`:** `VITE_PUBLIC_SITE_URL=https://witlap-staging.pusprajsharma314.workers.dev`, `VITE_SUPABASE_URL=https://ngyqmqecdmkygsajvvia.supabase.co`, staging `sb_publishable_` key
- **`.env.production.local` (stable workspace only):** `VITE_PUBLIC_SITE_URL=https://witlap.pusprajsharma314.workers.dev`, `VITE_SUPABASE_URL=https://npkqqghuqrfftumsvbkg.supabase.co`, production `sb_publishable_` key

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
