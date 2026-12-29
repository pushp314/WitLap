# WitLap v4 — Release Deployment & Rollback Runbook

Canonical public beta URL: `https://witlap.pusprajsharma314.workers.dev`
Private staging URL (Cloudflare Access protected): `https://witlap-staging.pusprajsharma314.workers.dev`
Supabase project: `npkqqghuqrfftumsvbkg`

## 1. Pre-deploy checklist

- [ ] Confirm release commit/tag (e.g., `v4.0.0-beta.2`) on `v4/launch-candidate` is pushed and working tree is clean.
- [ ] Verify `.env.local` contains only public `VITE_*` variables with valid syntax (no duplicate/blank overrides, no malformed lines, no secrets):
  - `VITE_PUBLIC_SITE_URL=https://witlap.pusprajsharma314.workers.dev`
  - `VITE_SUPABASE_URL=https://npkqqghuqrfftumsvbkg.supabase.co`
  - `VITE_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_...>`
  - `VITE_SUPPORT_EMAIL=<verified-support-inbox>` *(leave empty until verified; Feedback stays copy-only while blank)*
  - `VITE_SIGNUP_URL=` *(blank unless optional Turnstile waitlist is enabled)*
  - `VITE_TURNSTILE_SITE_KEY=` *(blank unless optional Turnstile waitlist is enabled)*
- [ ] **Supabase Dashboard** (`npkqqghuqrfftumsvbkg`):
  - **Authentication → Providers → Email**: **DISABLE** until custom SMTP is configured so only **Google OAuth** is active (current audit detected both `google` and `email` enabled).
  - **Authentication → Providers → Google**: enabled, **Skip nonce check** OFF.
  - **Authentication → URL Configuration → Redirect URLs**: allowlist includes:
    - `https://witlap.pusprajsharma314.workers.dev/`
    - `https://witlap-staging.pusprajsharma314.workers.dev/`
  - **Authentication → Rate Limits**: review auth endpoint limits for public beta traffic.
  - **Settings → API**: confirm `witlap_private` is **not** exposed.
- [ ] **Google Cloud Console**:
  - OAuth consent screen moved from **Testing** to **In production**.
  - Authorized redirect URI remains `https://npkqqghuqrfftumsvbkg.supabase.co/auth/v1/callback`.
  - Add `https://witlap.pusprajsharma314.workers.dev` to Authorized JavaScript origins if required.
- [ ] Run local verification:
  ```sh
  npm ci
  npm run check
  npm audit
  npx wrangler deploy --env production --dry-run
  ```
- [ ] Confirm `dist/index.html` contains `https://witlap.pusprajsharma314.workers.dev` in canonical, `og:url`, and `og:image`, and does **not** contain `<meta name="robots" content="noindex, nofollow" />`.

## 2. Account deletion & support handling

- Users can independently delete their cloud backup (`Account & backup → Delete backup`) and withdraw Plus interest (`Withdraw interest`) without contacting support.
- Local progress is cleared via `Privacy → Clear saved progress` (does not affect cloud backup or downloaded PDFs).
- For full account removal requests received at `VITE_SUPPORT_EMAIL`:
  1. Verify requester owns the email address.
  2. Delete the user's rows from `public.lap_backups` and `public.plus_interest` (or delete the Auth user in Supabase Dashboard → Authentication → Users, which cascades `lap_backups` and `plus_interest`).
  3. Check `public.beta_signups` separately only if the optional waitlist is enabled.
  4. Never expose user data or tokens in tickets/logs.

## 3. Deploy staging (does NOT remove Cloudflare Access)

```sh
npm run deploy:staging
```

Verify staging builds include `<meta name="robots" content="noindex, nofollow" />` and Cloudflare Access still returns `302` → `cloudflareaccess.com/cdn-cgi/access/login/...` for unauthenticated requests.

## 4. Deploy public beta (requires explicit founder approval)

```sh
npm run deploy:production
```

Post-deploy smoke tests:
- `GET https://witlap.pusprajsharma314.workers.dev/` → `200`, `Cache-Control: no-cache`, HSTS, CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- `GET /manifest.webmanifest` → `200`, `application/manifest+json`, `Cache-Control: no-cache`.
- `GET /sw.js` → `200`, `text/javascript`, `Cache-Control: no-cache`.
- `GET /assets/does-not-exist.js` → `404`, `Cache-Control: no-store`.
- Verify live Google OAuth sign-in, reload persistence (10×), new tab persistence, cloud backup/restore/delete, unauthorized ebook denial (`Cache-Control: private, no-store`), logout, and `witlap-staging` remains gated by Cloudflare Access.

## 5. Rollback vs. disabling public `workers.dev` access (two independent controls)

**A. Roll back Worker code/assets only** (does **not** roll back database records/migrations and does **not** disable `workers.dev` if it is enabled):

```sh
# List recent versions
npx wrangler deployments list --name witlap

# Roll back immediately to a known-good version ID (example: pre-beta baseline 5e38f480-3987-4cdc-aad0-e1b138e26cc3)
npx wrangler rollback <VERSION_ID> --name witlap
```

**B. Disable public `workers.dev` access independently** (takes the public beta URL offline immediately with HTTP `404`, without deleting the `witlap` Worker or its history):

- **Dashboard (fastest emergency kill switch)**: Cloudflare Dashboard → **Workers & Pages → witlap → Settings → Domains & Routes → `workers.dev` → Disable**.
- **CLI / config**: Set `"workers_dev": false` under `env.production` in `wrangler.jsonc` and run `npm run deploy:production` (confirmed to return `HTTP 404` on `https://witlap.pusprajsharma314.workers.dev/`).

*Remember*: Rollback and disabling `workers.dev` do not modify Supabase data, auth sessions, or RLS policies.

## 6. Optional Supabase advisor follow-up (requires separate review)

Live `supabase db advisors --remote` reported zero errors and three warnings:
- `public.rls_auto_enable()` (Supabase platform event-trigger helper) has `EXECUTE` for `anon` (`WARN 0028`) and `authenticated` (`WARN 0029`). Review separately before running:
  `revoke execute on function public.rls_auto_enable() from public, anon, authenticated;`
- `auth_leaked_password_protection` is disabled (low impact while Google OAuth is the only UI sign-in method; HIBP check requires a Supabase paid tier if password sign-in is ever enabled).
