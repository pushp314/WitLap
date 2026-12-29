# WitLap — Release, Environment & V5 Workspace Runbook

Canonical public beta URL: `https://witlap.pusprajsharma314.workers.dev` (Worker: `witlap`, output: `dist-production/`)
Private staging URL (Cloudflare Access protected): `https://witlap-staging.pusprajsharma314.workers.dev` (Worker: `witlap-staging`, output: `dist-staging/`)

- **Production Supabase:** `npkqqghuqrfftumsvbkg` (`https://npkqqghuqrfftumsvbkg.supabase.co`)
- **Staging Supabase:** `ngyqmqecdmkygsajvvia` (`https://ngyqmqecdmkygsajvvia.supabase.co`)
- **Approved V4 baseline:** `v4.0.0-beta.2` (`d9fab2a`) — live `witlap` Version ID `3ade7d3c-bfb5-4ad0-9287-a1a5d88eb30d`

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

## 3. Staging Supabase (`ngyqmqecdmkygsajvvia`) initialization plan

**Do not execute against production (`npkqqghuqrfftumsvbkg`) and do not copy production user data into staging.**

1. Verify Auth settings in staging dashboard (`ngyqmqecdmkygsajvvia`):
   - **Authentication → Providers → Email:** **DISABLE** so staging matches production (Google-only). *(Live check detected `["google", "email"]` currently enabled on staging.)*
   - **Authentication → Providers → Google:** enabled, **Skip nonce check** OFF.
   - **Authentication → URL Configuration → Redirect URLs:** include `http://127.0.0.1:5179/` and `https://witlap-staging.pusprajsharma314.workers.dev/`.
   - **Settings → API:** confirm `witlap_private` is **not** exposed.
2. Link CLI explicitly to staging from `/Users/pushp/Desktop/WitLap-V5` (never leave linked to production):
   ```sh
   npx supabase link --project-ref ngyqmqecdmkygsajvvia
   npx supabase migration list --remote
   npx supabase db push --dry-run --remote
   ```
3. Confirm the dry run plans **only** the three original migrations in order:
   - `20261229170957_beta.sql`
   - `20261229171008_progress.sql`
   - `20261229171016_reader.sql`
4. After founder approval, apply the migrations:
   ```sh
   npx supabase db push --remote
   ```
5. Apply the reviewed `public.rls_auto_enable()` privilege hardening on staging (already applied on production `npkqqghuqrfftumsvbkg`):
   - First inspect `pg_get_functiondef` and `pg_event_trigger` (`ensure_rls`) as read-only to confirm it matches production (`SECURITY DEFINER`, `event_trigger`, `owner=postgres`, `evtenabled='O'`).
   - Run:
     ```sql
     REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
     ```
   - Verify `proacl` is `{postgres=X/postgres,service_role=X/postgres}` (`anon_exec=false`, `auth_exec=false`), `ensure_rls` remains enabled (`O`), and `relrowsecurity = true` on `public.beta_signups`, `public.lap_backups`, and `public.plus_interest`.
6. Rerun advisors (`npx supabase db advisors --remote --output-format json`) and confirm zero errors and no `rls_auto_enable` warnings (only `auth_leaked_password_protection` WARN expected while Email auth is disabled).
7. Run staging smoke tests with dedicated synthetic test accounts only (Google OAuth, reload persistence, cloud backup/restore/delete, two-account isolation, stale revision conflict, unauthorized ebook denial).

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
# List recent versions
npx wrangler deployments list --name witlap

# Roll back immediately to a known-good version ID (pre-beta baseline: 5e38f480-3987-4cdc-aad0-e1b138e26cc3)
npx wrangler rollback <VERSION_ID> --name witlap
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
