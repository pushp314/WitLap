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
import { backupApi } from "../src/api.ts";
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
test("auth and cloud use user session only, revisions are checked and signed out state is local", async () => {
  const calls = [];
  let result = {};
  const api = backupApi(
    "https://demo.supabase.co",
    "sb_publishable_example",
    async (u, c) => {
      calls.push([u, c]);
      return Response.json(result);
    },
  );
  await assert.rejects(api.get());
  await api.request("test@example.com");
  assert(!calls.at(-1)[1].headers.Authorization);
  result = { access_token: "session" };
  await api.login("test@example.com", "123456");
  const rev = "1".repeat(36);
  result = [{ revision: rev }];
  await api.save(newPlayer(21000));
  assert.equal(calls.at(-1)[1].method, "POST");
  await api.save(newPlayer(21000), rev);
  assert.equal(calls.at(-1)[1].headers.Authorization, "Bearer session");
  assert.match(calls.at(-1)[0], /revision=eq/);
  result = [];
  await assert.rejects(api.save(newPlayer(21000), rev), /changed/);
  await assert.rejects(api.remove("bad"), /Invalid/);
  await api.logout();
  assert(!api.signedIn);
  assert(!backupApi("https://demo.supabase.co", "sb_secret_never").enabled);
});
