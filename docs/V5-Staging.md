# WitLap V5 · isolated staging

Rafael, Department A · 31 December 2026 IST · V5.2C through V5.5

This is a private synthetic rehearsal on `develop/v5`. The founder authorised implementation in staging. Participant studies, real scheduling, live tracking, public releases, commerce and production are outside this exercise.

## Access and scope

Open [the Access-protected preview](https://witlap-staging.pusprajsharma314.workers.dev/v5/) with the existing Cloudflare account membership. The original staging app stays at the root. V5 registers its own service worker under `/v5/`, keeps a 13-file shell and stores synthetic progress in its own IndexedDB database. The API, redirects, credentials, query strings, media and responses from Access stay out of the application cache. Review of a saved lap is local. A new start requires a fresh online server day.

| Component | Rehearsal value |
| --- | --- |
| Staging Worker | `witlap-staging` · `362d99bb-fb2d-4d7d-b106-cca9b6953288` |
| Approved staging baseline for rollback | `ddb21fce-cc4f-4ea6-8653-a3ea395b97f9` |
| Bound database | `ngyqmqecdmkygsajvvia` · staging only |
| Isolated migration | `20261230184606_witlap_v5_synthetic_content` · [SQL](../supabase/staging/v5_content.sql) |
| Rehearsal digest | `0cdba3c9d238a3acb1f8ec86ccf3b743881f405f2ebe89f7e944b067188adae3` |
| Window | 31 December 2026 through 6 January 2027, inclusive, Asia/Kolkata |
| Reserve | 7–13 January, unserved. No automatic substitution or rollover |
| Worker module SHA-256 | `9a63c5019576ae1eb268975c0a07c3d7e9df8fe9da508813d90eec984ae079aa` |
| Browser shell | `2ee73332a29261a5` |

## How to inspect a lap

1. Start a new lap on profile A. Leave during advice, reload and choose Resume. The first choice, advice, option order, question version, passage state and original date stay pinned. Finish offline after the shell has installed. Only synthetic answer keys for that day reach the device. This format cannot protect a high-stakes or sealed assessment from inspection.
2. For day one, choose 15, switch to 18, answer No, enter 000037, choose Yes, switch to No, then enter 40. Expect first 4/5, final 4/5, one gain and one loss. The Home suggestion is Change the pace. Open the report, print or save a PDF, then use Back. The preview shares no scores. Copying a private link requires a separate explicit tap. There is no automatic posting.
3. From Library, switch to profile B and verify that the same day brings the same five items. Profiles are local test slots on a single device, with no identity or access boundary between them. They are excluded from V4 backup and restore. The V4 player, opener, rotating packs, historical score function, 30-entry and 65,536-byte cloud limits stay in place.
4. Try the free practice menu, a worked answer and untimed Focus. The timed result is saved once per day per profile. The eight-shape rehearsal may be repeated from Practice, the warmup entry or the saved result. The timed start and commit use separate code from rehearsal. With storage blocked, progress stays in memory, an export is available, and timed starts are disabled. A stale writer must reload or export its own state.
5. Under Progress, the optional lab shows four fixed fictional histories. The only live input is a choice of example. The new exercise can be labelled Review or fall back to free choice. Only the first synthetic day has five specific method links. The later days deliberately exercise a missing-link fallback. No promotion, real evidence collection or independent check is enabled.
6. The R1 package is absent in the deployed build. Run the separate private build below for R11, R12 and R13. Instruction, help and reveals are kept apart from unaided responses. The first result keeps an ordered correctness mask. No typed recall text is persisted. Decline video, choose transcript, step through stills or try a route directly. Reopening the lesson after a reload requires access to its text. Media is never automatically downloaded for offline use.

## Migration and approval controls

The SQL file is intentionally outside the general migration stream. The migration has already been applied once to staging. Never run it against production or reapply it on the same database. Six private RLS tables preserve the append-only permits, batches, question revisions, ordered slots and generation history, with a replaceable delivery projection. Application roles have no authority to stage, issue a permit or move a pointer. This is an owner-operated synthetic allowlist, not independent human approval for real material.

The offline validator checks content, exposure groups, holds, shortages, review evidence and ordered roles. A privileged operator reviews the exact canonical batch and policy returned by `workshop("2026-12-31")` and verifies the hash before staging. A changed revision, order or policy needs another review and digest. The database recomputes the canonical byte digest, checks the structural contract, blocks conflicting immutable revisions and serialises generation changes. The synthetic reviewer fields are test values only.

The same-origin Worker accepts GET or HEAD at `/v5/today`. It issues a fixed POST to the staging RPC `public.witlap_v5_today()` without user cookies, identities, caller headers or date parameters. The anonymous role only has the two delivery columns needed for the row policy. A server-side ticket and the current IST date are both required. The Worker validates every projected field. Unknown, unavailable or malformed data leaves practice and saved work available. The hosting service retains its existing operational settings.

Keep `V5_TICKET` and `V5_PUBLISHABLE` in the existing staging Worker secret bindings. The first is a separate random high-entropy credential whose digest is in the projection. The second is the staging publishable key. No privileged database key is used at runtime. Keep the Access application attached, previews off and the existing ASSETS binding intact. The initial deployment kept the old static assets. `SHADOW_LAB=true` exposes the fictional selector on this private rehearsal only. Missing feature variables default to off. The media flag alone cannot load a missing package. Preserve bindings explicitly on future versions and verify them before routing traffic.

## Reproduction

Run in the V5 worktree with the documented staging-only environment. The browser tests use Python Playwright with a locally installed Chromium. Set CHROMIUM to an executable path if needed. Use empty test profiles. Never supply real responses or accounts. The optional B fixture and PS01.2 source files remain in the internal archive.

```sh
npm ci
npm run check
node tools/preview.mjs
node tools/database.mjs
node tools/v5-db.mjs
node tools/content/week.mjs 2026-12-31
node --experimental-strip-types tools/verify-b012.mjs "$B012_CASES"
node --experimental-strip-types tools/v5-shadow.mjs
npm run build:staging
node tools/env-guard.mjs --verify-deploy staging
node tools/v5-worker.mjs
node --experimental-strip-types tools/v5-local.mjs
```

The loopback server serves day one against a local RPC stub at `http://127.0.0.1:5198/v5/`. It reads no staging secrets. Use another terminal for `python3 tools/v5-browser.py`, `python3 tools/v5-recovery.py` (requires pdftotext) and `python3 tools/v5-timed.py`. Set V5_EVIDENCE to a private directory outside the repository for screenshots and a test PDF. The timed test takes just over one minute.

Stop the loopback server before switching modes. For private R1 verification only, run the following with the pinned source archive and practice HTML. The extractor checks the original hashes, 15 clips, 45 stills and all 51 mapped tasks. No lesson source is tracked in Git.

```sh
python3 tools/prepare-r1.py "$PS01_ARCHIVE" "$PRACTICE_HTML"
node tools/build-v5.mjs --with-private-r1
node tools/v5-worker.mjs --r1
node --experimental-strip-types tools/v5-local.mjs --r1
```

Run `python3 tools/v5-browser.py --r1` in a separate terminal. Finish by stopping the server, rebuilding with `npm run build:staging` and confirming zero R1 assets. Keep these checks separate from publication.

## Stop and restore

1. On an unexpected prompt, wrong key, score drift, isolation problem or missing first answer, stop new starts. Inspect the newest row of `witlap_v5.timeline` on the verified staging project. Save the current target, generation and gate digest in a restricted recovery session. Do not print the ticket. The gate digest is removed from the serving table during withdrawal.
2. In one owner transaction call `witlap_v5.transition('withdraw', target_hash, expected_generation)`. Require zero delivery rows and unchanged immutable revisions. Commit only if the checks pass. A stale generation aborts. No redeploy is needed. Existing synthetic attempts can finish with their pinned copy. An already delivered offline copy cannot be remotely erased.
3. To restore a reviewed withdrawn plan, verify the original digest, current generation and matching ticket digest. Use `witlap_v5.transition('restore', target_hash, expected_generation, gate_digest)` in a transaction. Require seven complete scheduled dates and no reserve data. If the ticket is unavailable, rotate the server binding and matching digest together. Never substitute dates or keys silently.
4. To revert application code, route only `witlap-staging` back to the recorded staging baseline at 100%. Verify Access, staging origin, assets, no preview URLs, and a fresh online request. The older pre-isolation Worker is excluded. Avoid data resets. The baseline does not serve V5, so retain any local V5 export until a repaired version returns. A service worker can retain an older offline shell.
5. Confirm no branch update to main, no unrelated schema changes and no release of the held editorial pack. Record the observed hashes and generation. Do not remove original records or use a destructive down migration.

## Review boundary

Internal model and browser checks support engineering review. The external Access login, real mobile browsers, installed operation, screen readers, account cancellation, cloud conflicts and Department B's independent 32-case reproduction still need their own evidence. No participant, efficacy or commercial conclusion follows from the synthetic lab.
