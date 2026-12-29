# WitLap engineering brief

Keep anonymous play, the three main destinations, unassisted first answer, two scripted advice moments, optional focus practice, truthful report and clear stopping point. Start with README.md. The original memo in docs is design history. The shipped source and these release instructions describe v3.

- Work on one bounded task at a time. Preserve unrelated work. Never print environment values, commit credentials, mutate remote data, change DNS, publish, or bill users as part of a local coding task.
- Preserve Plus Jakarta Sans, DM Sans, the cream page, orange accent, mobile tabs, Pip artwork, spacing and keyboard navigation. Do not edit index.html, public/, presentation styles, report layout or game copy during an integration task unless explicitly requested.
- Keep application state compatible with witlap:lap:1. Validate external snapshots before use. No raw HTML from form fields. Never send practice writing, store session tokens on disk or silently replace a local or remote copy. No real emails or user data in fixtures.
- Changing a question or answer key in place can invalidate old reports. Version content, add reference tests and preserve the deck used for existing attempts. Distinguish self-review and exact matches. No health diagnosis.
- Keep service keys server-only and RLS enabled. Use a separate migration for each schema change. No cross-account reads, destructive resets or live test charges.
- Run npm run check, node tools/preview.mjs and the relevant optional tests in README. For visual changes compare 345, 390, 820 and 1440 px, dark embedding, reduced motion, tab focus and real file downloads. Report failures and untested areas. Never attach secrets, signed URLs or personal session logs.

## Workspaces, branches and environments (v4+ / v5)

- **Stable workspace** (`/Users/pushp/Desktop/WitLap`): stays on `main` (approved production baseline `v4.0.0-beta.2` / `d9fab2a`, tag preserved; `v4/launch-candidate` preserved). Holds `.env.local` (shared-only), `.env.staging.local`, and `.env.production.local`.
- **V5 workspace** (`/Users/pushp/Desktop/WitLap-V5`): separate Git worktree on `develop/v5`. Holds `.env.local` (shared-only) and `.env.staging.local` only. **Never copy `.env.production.local` or production credentials into `WitLap-V5`.**
- Ordinary local development (`npm run dev`) uses `--mode staging` (`ngyqmqecdmkygsajvvia`) on `127.0.0.1:5179` (`strictPort: true`). `npm run check` runs tests and builds guest `dist/` in `--mode test`. Both refuse production Supabase references (`npkqqghuqrfftumsvbkg`).
- Staging builds output to `dist-staging/` (`npm run build:staging`) and production builds output to `dist-production/` (`npm run build:production`), each with a tightened CSP `connect-src` allowlist and `.witlap-build.json` stamp verified by `tools/env-guard.mjs`.
- Deployments require explicit founder approval. `npm run deploy:production` enforces branch guardrails (`main` or `v4/launch-candidate`) as workflow protection only — scoped Cloudflare and Supabase credentials are the real security boundary. Hotfixes land on `main` first (tagged and approved), then sync into `develop/v5`.
