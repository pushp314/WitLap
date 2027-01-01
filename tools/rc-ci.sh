#!/usr/bin/env bash
# Local checks only. Run from the repository root with Node >=22.16 and npm ci.
set -eu
npm run check
node tools/preview.mjs
node tools/database.mjs
node tools/v5-db.mjs
node tools/rc-db.mjs
node tools/learning-db.mjs
node --experimental-strip-types tools/v5-shadow.mjs
if [ -n "${B012_CASES:-}" ]; then
  node --experimental-strip-types tools/verify-b012.mjs "$B012_CASES"
else
  echo 'SKIP private B-012 vectors (set B012_CASES)'
fi
node tools/build-v5.mjs
node tools/v5-worker.mjs
if [ -n "${CHROMIUM:-}" ]; then
  # For offline CI the guest assets are interchangeable with dist-staging for
  # the fixed V5 shell assets. No V4 API calls or staging key required.
  export TEST_PORT=5199
  node --experimental-strip-types tools/v5-local.mjs --rc --guest-assets &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  sleep 1
  python3 tools/rc-browser.py
  python3 tools/rc-offline.py
  python3 tools/rc3-browser.py
  python3 tools/rc3-focus.py
  python3 tools/core-experience.py
  if [ -n "${AXE_JS:-}" ]; then python3 tools/rc2-a11y.py; fi
else
  echo 'SKIP browser (set CHROMIUM and install Python Playwright)'
fi
