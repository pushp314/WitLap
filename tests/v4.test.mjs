import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cardsFor,
  deck,
  newPlayer,
  submit,
  advance,
  resume,
  score,
} from "../src/game.ts";
import { parsePlayer } from "../src/progress.ts";
import { nextLevel, variant } from "../src/path.ts";
import { backupApi, createAuthStorage, AUTH_STORAGE_KEY } from "../src/api.ts";
import { report } from "../src/report.ts";

const reload = (p) => parsePlayer(JSON.parse(JSON.stringify(p)), p.lap.day);
function complete(p, miss = false) {
  for (const [i, c] of cardsFor(p.lap).entries()) {
    if (p.lap.phase === "read") p.lap.phase = "ask";
    submit(p, miss && i === 2 ? "0" : c.answer);
    if (c.advice) submit(p, c.answer);
    advance(p.lap);
    p = reload(p);
  }
  return p;
}
test("All 42 level/pack combinations survive export and scoring with independent answer keys", () => {
  const prompts = new Set();
  for (let i = 0; i < 14; i++) {
    const count = i + 2,
      size = 3 + (count % 4);
    const keys = [
      [10 + 2 * count, 10 + count, 7 + count],
      [count * size, count * (size - 1) + 1, (count - 1) * (size - 2)],
      [size * count, 2 * size * count, 2 * size * count - count],
    ][i % 3];
    for (let level = 1; level <= 3; level++) {
      let p = newPlayer(21110);
      p.lap.pack = i;
      assert.deepEqual(cardsFor(p.lap), deck(i));
      p.lap.path = { edition: 1, level, manual: false };
      const c = cardsFor(p.lap)[2];
      assert.equal(+c.answer, keys[level - 1]);
      prompts.add(c.question);
      p = complete(p);
      assert.equal(p.history[0].final, 5);
      assert.equal(score(p.lap).initial, 5);
      assert.ok(
        JSON.stringify(report(p.history[0].detail)).includes(c.question),
      );
    }
  }
  assert.equal(prompts.size, 42);
});
test("A new path starts after completion. Partial and old laps retain their version", () => {
  let p = newPlayer(21110);
  submit(p, deck(0)[0].answer);
  resume(p, 21111);
  assert.equal(p.lap.day, 21110);
  assert.equal(p.lap.path, undefined);
  p = complete(newPlayer(21110));
  resume(p, 21111);
  assert.deepEqual(p.lap.path, { edition: 1, level: 2, manual: false });
  assert.equal(p.history[0].detail.path, undefined);
  for (const path of [
    { edition: 2, level: 2, manual: false },
    { edition: 1, level: 4, manual: true },
    { edition: 1, level: 2, manual: "true" },
  ]) {
    p.lap.path = path;
    assert.throws(() => reload(p));
  }
});
test("Skill groups are independent, manual overrides are excluded and two misses reset the window", () => {
  const p = newPlayer(21110);
  function attempt(pack, level, hit, manual = false) {
    const first = hit ? variant(pack, level).card.answer : "0";
    p.history.push({
      detail: {
        pack,
        path: { edition: 1, level, manual },
        lines: [{}, {}, { first }, {}, {}],
      },
    });
  }
  for (const i of [0, 3, 6]) attempt(i, 2, true);
  attempt(9, 2, false);
  assert.equal(nextLevel(p, 12), 2);
  attempt(12, 2, true, true);
  assert.equal(nextLevel(p, 0), 2);
  attempt(0, 2, true);
  assert.equal(nextLevel(p, 0), 3);
  assert.equal(nextLevel(p, 1), 2);
  attempt(3, 3, false);
  attempt(6, 3, false);
  assert.equal(nextLevel(p, 9), 2);
  attempt(1, 2, false);
  attempt(4, 2, false);
  assert.equal(nextLevel(p, 7), 1);
});
test("Reader requests one page, validates responses and requires the current session", async () => {
  const requests = [];
  const temp = new Map();
  const tempStorage = {
    getItem: (k) => temp.get(k) ?? null,
    setItem: (k, v) => void temp.set(k, v),
    removeItem: (k) => void temp.delete(k),
  };
  const pending = new Map();
  const pendingStorage = {
    getItem: (k) => pending.get(k) ?? null,
    setItem: (k, v) => void pending.set(k, v),
    removeItem: (k) => void pending.delete(k),
  };
  const storage = createAuthStorage(tempStorage);
  let reply = null;
  const api = backupApi(
    "https://example.invalid",
    "sb_publishable_demo",
    async (url, options) => {
      requests.push([url, options]);
      return Response.json(reply);
    },
    {
      storage,
      pendingStorage,
      authClient: {
        async signInWithOAuth() {
          storage.setItem(`${AUTH_STORAGE_KEY}-code-verifier`, "v");
          return {
            data: { url: "https://example.invalid/auth/v1/authorize?provider=google" },
            error: null,
          };
        },
        async exchangeCodeForSession() {
          return {
            data: {
              session: {
                access_token: "session-test",
                user: { id: "u-test", email: "test@example.invalid" },
              },
            },
            error: null,
          };
        },
        async signOut() {},
      },
      navigate: () => {},
      replaceUrl: () => {},
      now: () => 1000,
    },
  );
  await assert.rejects(api.readPage("sample", 1));
  assert.equal(requests.length, 0);
  await api.signInWithGoogle("books", true, "https://playwithlap.tech");
  assert.equal(
    (await api.handleOAuthCallback("https://playwithlap.tech/?code=pkce-ok"))
      .status,
    "signed_in",
  );
  await assert.rejects(api.readPage("sample", 0));
  assert.equal(await api.readPage("sample", 1), null);
  reply = { body: "only this page", total: 4 };
  assert.deepEqual(await api.readPage("sample", 2), reply);
  let [url, opts] = requests.at(-1);
  assert.ok(url.endsWith("/rest/v1/rpc/read_book_page"));
  assert.equal(opts.method, "POST");
  assert.equal(opts.cache, "no-store");
  assert.deepEqual(JSON.parse(opts.body), { book_slug: "sample", page_no: 2 });
  assert.equal(opts.headers.Authorization, "Bearer session-test");
  reply = { body: "W".repeat(12001), total: 1 };
  await assert.rejects(api.readPage("sample", 1));
  await api.logout();
  await assert.rejects(api.readPage("sample", 1));
});
