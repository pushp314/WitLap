# WitLap v4 configuration and test plan

## Choose a deployment

The supplied static build and standalone file are built with **empty environment values**. They collect no accounts, email or payment. A user can play, practice, view history and move a JSON file manually. The Supabase code is in the source bundle. To use it, configure the source and create a new dist build. Moving .env files to a static server does nothing and risks disclosure.

## Account configuration

1. Start a dedicated Supabase staging project. In SQL Editor apply supabase/migrations/20261229170957_beta.sql then 20261229171008_progress.sql and 20261229171016_reader.sql once, in order. See [the reader contract](V4.md). Skip a migration if it was previously applied. The beta table remains locked if unused. If using CLI migrations, keep migration history consistent. Do not combine manual and CLI application of the same statements.
2. Check Data API is enabled for the public schema. Verify RLS and role grants. The authenticated user must have SELECT and DELETE for their own rows and only the granted column rights for writes. Anon has no privileges. Never change to an unrestricted policy to fix an authentication error.
3. **Primary launch auth — Google OAuth (PKCE).** Email OTP is hidden from the launch UI until custom SMTP is configured.
   - **Google Cloud Console** (APIs & Services → OAuth consent screen / Google Auth Platform):
     - Create an **External** consent screen (use **Testing** mode with approved test accounts until launch review completes). Request only `openid`, `email`, and `profile` scopes (default).
     - Create an OAuth 2.0 Client ID of type **Web application**.
     - **Authorized JavaScript origins**:
       - `https://playwithlap.tech`
       - `http://127.0.0.1:5179` *(remove before final production lockdown if desired, or keep in a separate dev OAuth client)*
     - **Authorized redirect URIs**:
       - `https://npkqqghuqrfftumsvbkg.supabase.co/auth/v1/callback`
     - Copy the **Client ID** and **Client Secret** directly into the Supabase Dashboard **only**. Never place the Google Client Secret in `.env.local`, Git, or any `VITE_` variable.
   - **Supabase Dashboard** (project `npkqqghuqrfftumsvbkg`):
     - Under **Authentication → Providers → Google**: enable Google, paste the **Client ID** and **Client Secret**, and save. Leave **Skip nonce check** OFF.
     - Under **Authentication → URL Configuration**:
       - **Site URL**: `https://playwithlap.tech`
       - **Redirect URLs** (allowlist):
       - `https://playwithlap.tech/`
       - `https://witlap-staging.pusprajsharma314.workers.dev/` *(staging only; remove if retired after launch)*
       - `http://127.0.0.1:5179/` *(local dev only)*
     - **Identity linking**: Supabase Auth preserves existing `auth.users.id` UUIDs when a user signs in with Google using the same **verified** email address created by an earlier email OTP test (so `lap_backups`, `plus_interest`, and `entitlements` stay attached to the same account). Confirm automatic linking for verified emails remains enabled and never enable unverified-email auto-linking.
     - Keep **Auth CAPTCHA** OFF unless wired into `src/api.ts`. Email templates (`{{ .Token }}`) only matter if email OTP is re-enabled later after custom SMTP is configured.
4. Copy .env.example to .env.local in the project root. Use the project origin with no path in VITE_SUPABASE_URL and the matching public sb_publishable_ key in VITE_SUPABASE_PUBLISHABLE_KEY. Use a working address for VITE_SUPPORT_EMAIL so people have a deletion channel. No secret keys, database passwords or private SMTP details in any VITE_ field. Leave the other two values empty unless testing the independent beta form.
5. Restart dev or run npm run check and upload the new dist contents. In the app choose the menu at top right, then Save or restore. No sign-in option generally means a missing setting, bad key format, old bundle or stale service worker. The release expects a hosted HTTPS Supabase URL. Custom local Supabase HTTP requires an explicit development adapter.
6. For a rollback on Cloudflare Workers Static Assets, run `npx wrangler deployments list --name witlap` and `npx wrangler rollback <VERSION_ID> --name witlap` (or roll back in **Dashboard → Workers → witlap → Deployments**), or rebuild without public settings. This does not erase user data or roll back database migrations/endpoints. Review retention, account removal and incident response separately.

## Data contracts

| Component | Behaviour |
| --- | --- |
| src/api.ts | Official `@supabase/supabase-js` client (`2.121.0`) configured with `flowType: "pkce"`, `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false`, and a custom `SupportedStorage` adapter. Temporary PKCE verifier keys (`*-code-verifier`) stay in `sessionStorage` and are deleted immediately on callback, cancel, error, or logout. The Supabase session (`witlap-auth`) persists in `localStorage` (with in-memory fallback when storage is unavailable) so sessions survive refreshes, new tabs, and browser restarts, with cross-tab `storage` sync and single-retry `401` token refresh. Callback query/hash params are stripped via `history.replaceState`. Explicit sign-out uses `scope: "local"` and removes `witlap-auth`. |
| src/account.ts | **Continue with Google** sign-in dialog with 18+ age confirmation, Pip mascot header, and guest escape (email OTP hidden from launch UI). Supabase Data API handles explicit backup / restore / deletion, Plus interest, and local JSON import/export. |
| public.lap_backups | One snapshot per user ID. JSON payload, maximum 65,536 bytes, up to 30 history rows, server timestamp and generated revision. A trigger changes the revision on UPDATE. A stale revision produces zero changes. Reopen the panel to refresh. |
| public.plus_interest | One account-level interest at INR 149/month. User can withdraw. This is neither a purchase nor permission for marketing. |
| public.beta_signups | A separate permission for beta emails. The optional public Edge Function checks Turnstile and the allowed origin. No connection to the player's profile. |
| src/progress.ts | Reads trusted fields only, verifies keys and lengths, recomputes scores where details exist, retains at most one practice status per exercise and up to 30 self-ratings. Carries old totals-only records. |
| tools/worker.js | Same-origin static assets only. Bypasses OAuth callbacks (`code`, `error`, `error_code`, `sb_flow_id`, `access_token`, `refresh_token`), `/auth/`, `/rest/`, and `cache: "no-store"` requests. Never caches account responses. The hosted video is requested only for playback. The local HTML embeds the video. |

Backups belong to the currently selected device profile. Signing in never switches the browser's local profile. Sign out and clear local data separately on shared devices. Restore is replacement, with a confirmation and a chance to export. There is no merge. A sample week is memory-only. A PDF or JSON previously downloaded is independent of account deletion. For a verified removal request remove the backup and price signal or delete the Auth user via an authorized admin workflow after verifying ownership. Check beta opt-in separately. Document any retention in provider backups before a public launch.

## Rehearse with two test accounts

- Use two isolated browser profiles with staging accounts A and B. Create a new backup as A. B must see an empty list. Attempt restore and delete in B, confirm A is unchanged. Turn off the network and confirm the game still works after a successful cache installation.
- Open two sessions as A. Both read revision R. Update one, then try updating from the other. A stale change must fail. Refresh and inspect before replacing. Verify the cloud deletion leaves local scores intact.
- Save a JSON copy. Finish a puzzle. Import the copy but cancel, then repeat and confirm. A malformed file and an input with more than 30 history entries must fail without replacing data. Never pass user files to an AI tool for debugging.
- Verify Plus opt-in, opt-out and no checkout. Test Google OAuth cancellation (`access_denied`), invalid/unsolicited callback URL, rate limiting, offline behaviour, reload session expiry, and sign-out. Check that no local text, service keys, Google Client Secret, OAuth `code`, or JWT appears in logs or browser storage. Test deletion with support.
- Public readiness requires a tested privacy notice, retention policy, support inbox, product and claims review and a real-device test. The current build has no subscriptions, live model, R2, analytics beacon or background sync.

## Trusted references

- https://supabase.com/docs/guides/auth/auth-email-passwordless
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/rate-limits
- https://supabase.com/docs/guides/api/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://antigravity.google/docs/rules/
