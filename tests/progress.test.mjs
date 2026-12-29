import { test } from "node:test";
import assert from "node:assert/strict";
import {
  example,
  changes,
  parsePlayer,
  recall,
  completeRecall,
  record,
  seen,
} from "../src/progress.ts";
import { tasks, check, esc } from "../src/challenges.ts";
import { newPlayer, submit, advance, deck, today } from "../src/game.ts";
import { backupApi, createAuthStorage, AUTH_STORAGE_KEY } from "../src/api.ts";
import { practice, progress } from "../src/views.ts";
const reload = (p) => parsePlayer(JSON.parse(JSON.stringify(p)), p.lap.day);
test("restore all 14 laps after every state transition", () => {
  for (let pack = 0; pack < 14; pack++) {
    let p = newPlayer(21110);
    p.lap.pack = pack;
    for (const card of deck(pack)) {
      if (p.lap.phase === "read") {
        p = reload(p);
        p.lap.phase = "ask";
      }
      submit(p, card.answer);
      p = reload(p);
      if (card.advice) {
        assert.equal(p.lap.first, card.answer);
        submit(p, card.answer);
        p = reload(p);
      }
      advance(p.lap);
      p = reload(p);
    }
    assert.equal(p.lap.phase, "done");
    assert.equal(p.history[0].final, 5);
    assert.equal(recall(p, 21112)[0].ready, false);
    assert.equal(recall(p, 21113)[0].ready, true);
    completeRecall(p, 21110, "solo", 21113);
    assert.equal(recall(reload(p), 21114).length, 0);
  }
});
test("no arbitrary markup or guessed results in backup", () => {
  const p = example(today());
  assert.ok(progress(reload(p), true).includes("Sample data"));
  p.history[0].final = 5;
  assert.notEqual(reload(p).history[0].final, 5);
  p.history[0].detail.lines[0].last = "<img src=x>";
  assert.throws(() => reload(p));
  const q = example(21000);
  q.sessions[0].rating = "<b>";
  assert.throws(() => reload(q));
  const r = example(21000);
  r.lap.phase = "advice";
  r.lap.first = "<input>";
  assert.throws(() => reload(r));
});
test("sample week has real denominators, missed day and one later return", () => {
  const p = example(today());
  const s = changes(p);
  assert.equal(s.decisions, 12);
  assert.ok(s.traps && s.offered);
  assert.ok(p.reviews.length === 1);
  assert.equal(p.history.length, 6);
  assert.match(practice(p), /Try from memory/);
});
test("25 exercises, 15 numeric keys, five per track and safe self-review", () => {
  assert.equal(tasks.length, 25);
  assert.equal(new Set(tasks.map((x) => x.name)).size, 25);
  assert.deepEqual(
    tasks.filter((t) => t.answer).map((t) => +t.answer),
    [5, 8, 9, 3, 60, 500, 30, 3, 15, 2, 1200, 7, 74, 210, 4],
  );
  const p = newPlayer(21000);
  tasks.forEach((t, i) => {
    if (i < 15) {
      assert(check(t, t.answer));
      assert(!check(t, "-1"));
      assert(!check(t, "0"));
    } else assert.equal(t.labels.length, 3);
    record(p, i, "again", 21000);
    record(p, i, "solo", 21000);
    assert.equal(seen(p, i).rating, "solo");
  });
  assert.equal(reload(p).sessions.length, 25);
  assert(!esc("</textarea><svg onload=x>").includes("<"));
});
function memStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    _dump: () => Object.fromEntries(map),
  };
}

test("PKCE storage keeps verifiers per-tab and persists session in sessionStorageArea with memory fallback", () => {
  const temp = memStorage();
  const persist = memStorage();
  const s = createAuthStorage(temp, persist);
  s.setItem(`${AUTH_STORAGE_KEY}-code-verifier`, "pkce-temp");
  s.setItem(`${AUTH_STORAGE_KEY}-flow-abc123-code-verifier`, "pkce-slot");
  s.setItem(AUTH_STORAGE_KEY, JSON.stringify({ access_token: "persist-jwt" }));
  assert.equal(temp.getItem(`${AUTH_STORAGE_KEY}-code-verifier`), "pkce-temp");
  assert.equal(
    temp.getItem(`${AUTH_STORAGE_KEY}-flow-abc123-code-verifier`),
    "pkce-slot",
  );
  assert.equal(temp.getItem(AUTH_STORAGE_KEY), null);
  assert.equal(persist.getItem(`${AUTH_STORAGE_KEY}-code-verifier`), null);
  assert.ok(persist.getItem(AUTH_STORAGE_KEY).includes("persist-jwt"));
  assert.ok(s.hasVerifier(AUTH_STORAGE_KEY, "abc123"));
  s.clearVerifiers(AUTH_STORAGE_KEY);
  assert.equal(Object.keys(temp._dump()).length, 0);
  // Session stays persisted across verifier cleanup
  assert.ok(s.getItem(AUTH_STORAGE_KEY).includes("persist-jwt"));
  // Explicit logout clears session from both memory and persistent storage
  s.clearSession(AUTH_STORAGE_KEY);
  s.clearMemory();
  assert.equal(persist.getItem(AUTH_STORAGE_KEY), null);
  assert.equal(s.getItem(AUTH_STORAGE_KEY), null);
});

test("Session restores on reload, refreshes expired tokens once, preserves session offline, and handles 403", async () => {
  const temp = memStorage();
  const persist = memStorage();
  const storage = createAuthStorage(temp, persist);
  const nowMs = 1_700_000_000_000;
  let refreshCalls = 0;
  let refreshOutcome = {
    data: {
      session: {
        access_token: "fresh-jwt",
        refresh_token: "fresh-r",
        expires_at: Math.floor(nowMs / 1000) + 3600,
        user: { id: "u-1", email: "player@example.invalid" },
      },
    },
    error: null,
  };
  let apiCalls = 0;
  let apiStatus = 200;
  const authClient = {
    async signInWithOAuth() {
      return { data: null, error: null };
    },
    async exchangeCodeForSession() {
      return { data: null, error: null };
    },
    async getSession() {
      return {
        data: {
          session: {
            access_token: "expiring-jwt",
            refresh_token: "old-r",
            expires_at: Math.floor(nowMs / 1000) + 10, // inside 60s refresh window
            user: { id: "u-1", email: "player@example.invalid" },
          },
        },
        error: null,
      };
    },
    async refreshSession() {
      refreshCalls++;
      return refreshOutcome;
    },
    async signOut() {},
  };
  const api = backupApi(
    "https://demo.supabase.co",
    "sb_publishable_example",
    async (_u, init) => {
      apiCalls++;
      if (apiStatus === 401 && apiCalls === 1)
        return new Response(null, { status: 401 });
      if (apiStatus === 403) return new Response(null, { status: 403 });
      assert.equal(init.headers.Authorization, "Bearer fresh-jwt");
      return Response.json([]);
    },
    {
      storage,
      pendingStorage: memStorage(),
      authClient,
      navigate: () => {},
      replaceUrl: () => {},
      now: () => nowMs,
      listenStorage: false,
    },
  );
  assert.equal(api.ready, false);
  const init = await api.initializeAuth("https://playwithlap.tech/");
  assert.equal(init.status, "restored");
  assert.equal(api.ready, true);
  assert.equal(api.signedIn, true);
  assert.equal(refreshCalls, 1);
  assert.equal(await api.get(), undefined);

  // 401 triggers single refresh retry and succeeds
  apiCalls = 0;
  apiStatus = 401;
  refreshCalls = 0;
  assert.equal(await api.get(), undefined);
  assert.equal(refreshCalls, 1);
  assert.equal(apiCalls, 2);

  // 403 does NOT trigger refresh or wipe session
  apiStatus = 403;
  refreshCalls = 0;
  await assert.rejects(api.get(), /Access denied/);
  assert.equal(refreshCalls, 0);
  assert.equal(api.signedIn, true);

  // Retryable offline error during refresh preserves session
  refreshOutcome = {
    data: null,
    error: { name: "AuthRetryableFetchError", message: "Failed to fetch" },
  };
  apiStatus = 401;
  apiCalls = 0;
  await assert.rejects(api.get(), /sign in again|Access denied/);
  assert.equal(api.signedIn, false);
  // Test direct restoreSession offline preservation:
  const offlineStorage = createAuthStorage(memStorage(), memStorage());
  const offlineApi = backupApi(
    "https://demo.supabase.co",
    "sb_publishable_example",
    async () => Response.json([]),
    {
      storage: offlineStorage,
      pendingStorage: memStorage(),
      authClient: {
        ...authClient,
        async refreshSession() {
          return {
            data: null,
            error: {
              name: "AuthRetryableFetchError",
              message: "Failed to fetch",
            },
          };
        },
      },
      navigate: () => {},
      replaceUrl: () => {},
      now: () => nowMs,
      listenStorage: false,
    },
  );
  assert.equal(await offlineApi.restoreSession(), true);
  assert.equal(offlineApi.signedIn, true);
});

test("Google OAuth PKCE flow, callbacks, cancellation, errors and cloud APIs", async () => {
  const calls = [];
  const temp = memStorage();
  const pending = memStorage();
  const storage = createAuthStorage(temp);
  let navigated = "";
  let replaced = "";
  let result = {};
  let exchangeResult = {
    data: {
      session: {
        access_token: "session-oauth",
        user: { id: "u-1", email: "player@example.invalid" },
      },
    },
    error: null,
  };
  let exchangeCalls = 0;
  let lastFlowId;
  let signOutCalls = 0;
  const authClient = {
    async signInWithOAuth(params) {
      assert.equal(params.provider, "google");
      assert.equal(params.options.skipBrowserRedirect, true);
      assert.equal(params.options.redirectTo, "https://playwithlap.tech/");
      storage.setItem(`${AUTH_STORAGE_KEY}-code-verifier`, "verifier-1");
      return {
        data: {
          url: "https://demo.supabase.co/auth/v1/authorize?provider=google",
        },
        error: null,
      };
    },
    async exchangeCodeForSession(code, opts) {
      exchangeCalls++;
      lastFlowId = opts?.flowId;
      assert.equal(code, "good-code");
      return exchangeResult;
    },
    async signOut(opts) {
      signOutCalls++;
      assert.equal(opts?.scope, "local");
    },
  };
  const api = backupApi(
    "https://demo.supabase.co",
    "sb_publishable_example",
    async (u, c) => {
      calls.push([u, c]);
      return Response.json(result);
    },
    {
      storage,
      pendingStorage: pending,
      authClient,
      navigate: (t) => (navigated = t),
      replaceUrl: (c) => (replaced = c),
      now: () => 1000,
    },
  );

  // Refuses unauthenticated cloud reads, missing 18+ confirmation and insecure origin
  await assert.rejects(api.get());
  await assert.rejects(
    api.signInWithGoogle("account", false, "https://playwithlap.tech"),
    /18 or older/,
  );
  await assert.rejects(
    api.signInWithGoogle("account", true, "http://evil.invalid"),
    /HTTPS/,
  );

  // Cancellation clears pending + verifier and strips URL
  await api.signInWithGoogle("books", true, "https://playwithlap.tech");
  assert.match(navigated, /auth\/v1\/authorize/);
  const cancelled = await api.handleOAuthCallback(
    "https://playwithlap.tech/?error=access_denied&error_description=raw_secret",
  );
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.intent, "books");
  assert.equal(replaced, "/#books");
  assert.ok(!cancelled.message.includes("raw_secret"));
  assert.equal(Object.keys(temp._dump()).length, 0);
  assert.equal(Object.keys(pending._dump()).length, 0);

  // Implicit-flow tokens in hash are rejected and stripped
  const implicit = await api.handleOAuthCallback(
    "https://playwithlap.tech/#access_token=bad&refresh_token=worse",
  );
  assert.equal(implicit.status, "error");
  assert.equal(replaced, "/");
  assert.equal(api.signedIn, false);

  // Unsolicited code without verifier/pending is rejected without calling exchange
  const unsolicited = await api.handleOAuthCallback(
    "https://playwithlap.tech/?code=good-code",
  );
  assert.equal(unsolicited.status, "error");
  assert.equal(exchangeCalls, 0);

  // Valid PKCE initiation + callback exchange
  await api.signInWithGoogle("interest", true, "https://playwithlap.tech");
  storage.setItem(`${AUTH_STORAGE_KEY}-flow-flow1-code-verifier`, "v-slot");
  const ok = await api.handleOAuthCallback(
    "https://playwithlap.tech/?code=good-code&sb_flow_id=flow1",
  );
  assert.equal(ok.status, "signed_in");
  assert.equal(ok.intent, "interest");
  assert.equal(lastFlowId, "flow1");
  assert.equal(replaced, "/#plans");
  assert.equal(api.signedIn, true);
  assert.equal(api.address, "player@example.invalid");
  assert.equal(api.userId, "u-1");
  // Temporary verifier and pending state are always cleared after exchange
  assert.equal(Object.keys(temp._dump()).length, 0);
  assert.equal(Object.keys(pending._dump()).length, 0);

  // Cloud backup APIs use the OAuth access token and check revisions
  const rev = "1".repeat(36);
  result = [{ revision: rev }];
  await api.save(newPlayer(21000));
  assert.equal(calls.at(-1)[1].method, "POST");
  await api.save(newPlayer(21000), rev);
  assert.equal(calls.at(-1)[1].headers.Authorization, "Bearer session-oauth");
  assert.equal(calls.at(-1)[1].cache, "no-store");
  assert.match(calls.at(-1)[0], /revision=eq/);
  result = [];
  await assert.rejects(api.save(newPlayer(21000), rev), /changed/);
  await assert.rejects(api.remove("bad"), /Invalid/);

  // 401 clears in-memory session
  const storage401 = createAuthStorage(memStorage());
  const api401 = backupApi(
    "https://demo.supabase.co",
    "sb_publishable_example",
    async () => new Response(null, { status: 401 }),
    {
      storage: storage401,
      pendingStorage: memStorage(),
      authClient: {
        ...authClient,
        async signInWithOAuth() {
          storage401.setItem(`${AUTH_STORAGE_KEY}-code-verifier`, "verifier-401");
          return {
            data: {
              url: "https://demo.supabase.co/auth/v1/authorize?provider=google",
            },
            error: null,
          };
        },
      },
      navigate: () => {},
      replaceUrl: () => {},
      now: () => 1000,
    },
  );
  await api401.signInWithGoogle("account", true, "https://playwithlap.tech");
  assert.equal(
    (await api401.handleOAuthCallback("https://playwithlap.tech/?code=good-code"))
      .status,
    "signed_in",
  );
  await assert.rejects(api401.get(), /sign in again/);
  assert.equal(api401.signedIn, false);

  // Logout clears session and calls local signOut
  await api.logout();
  assert(!api.signedIn);
  assert.ok(signOutCalls >= 1);
  assert(!backupApi("https://demo.supabase.co", "sb_secret_never").enabled);
});
