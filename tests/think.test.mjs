import test from "node:test";
import assert from "node:assert/strict";
import {
  lessons,
  emptyBook,
  record,
  progress,
  replay,
  recommend,
  validateBook,
  problem,
  variation,
  numberAnswer,
  eventLimit,
} from "../src/think/engine.ts";
import { sets, allowsDemo, activity } from "../src/think/activities.ts";
function trace(t) {
  let b = emptyBook(),
    day = 20000;
  return {
    run: (...m) => (b = record(b, t.id, [day, ...m])),
    read: () => replay(t, b.tracks[t.id]),
    get: () => b,
    row: () => progress(b, day).find((x) => x.id === t.id),
    days: (n) => (day += n),
  };
}
for (const t of lessons) {
  test(
    t.id +
      " validates all operand families, alternatives, distinct keys and non-overlap",
    () => {
      const all = new Set([t.sample, t.odd, t.notebook, t.story, t.mental]);
      assert.equal(all.size, 5);
      for (let i = 0; i < eventLimit; i++) {
        for (const n of [
          variation(t, "practice", i, false),
          variation(t, "practice", i, true),
          variation(t, "review", i, true),
          103 + 4 * i,
        ]) {
          assert.ok(!all.has(n));
          all.add(n);
          const q = problem(t, n);
          assert.equal(
            q.key,
            t.split ? (n * t.base) / t.split : n * 90 + n * 9,
          );
          assert.equal(new Set(q.options).size, 4);
          assert.ok(
            q.options.includes(q.key) &&
              q.options.every((x) => Number.isSafeInteger(x) && x >= 0),
          );
          assert.ok(q.alternate.endsWith("= " + q.key));
        }
      }
    },
  );
  test(
    t.id +
      " full cycle, self-declared error, hints, fresh transfer and delayed review",
    () => {
      const x = trace(t),
        m = x.run;
      m("begin");
      m("answer", 0, 3);
      m("reflect", 0);
      m("retry", t.sample * t.factor);
      assert.equal(x.row().independent, 0);
      assert.equal(x.row().corrected, 1);
      assert.throws(() => m("retry", 0));
      assert.throws(() => m("answer", 0, 3));
      m("next");
      assert.throws(() => m("predict", 0));
      m("predict", t.factor);
      m("reveal");
      m("reveal");
      m("next");
      assert.throws(() => m("answer", t.notebook * t.factor, 0));
      m("step", t.notebook * t.base);
      m("answer", t.notebook * t.factor, 0);
      m("next");
      m("hint");
      m("answer", t.mental * t.factor, 2);
      m("next");
      m("answer", t.story * t.factor, 1);
      m("next");
      assert.equal(x.row().guessed, 1);
      assert.equal(x.row().assisted, 1);
      assert.equal(x.row().transfer, 0);
      assert.throws(() => m("review"));
      m("transfer");
      m("answer", x.read().n * t.factor, 3);
      m("next");
      assert.equal(x.row().transfer, 1);
      x.days(1);
      assert.equal(recommend(x.get(), 20001).action, "review");
      m("review");
      const n = x.read().n;
      m("answer", n * t.factor, 2);
      m("next");
      assert.equal(x.row().recall, 1);
      assert.equal(x.read().due, 20004);
      x.days(3);
      m("review");
      assert.notEqual(x.read().n, n);
      m("choices");
      assert.throws(() => m("answer", 0, 3));
      m("answer", x.read().n * t.factor, 3);
      m("next");
      assert.equal(x.row().recall, 1);
      assert.equal(x.read().due, 20005);
      assert.deepEqual(
        validateBook(JSON.parse(JSON.stringify(x.get()))),
        x.get(),
      );
    },
  );
}
test("Practice logs reject backdating, forged aggregates, replay, invalid transitions and arbitrary keys", () => {
  for (const moves of [
    [],
    [
      [2, "begin"],
      [1, "hint"],
    ],
    [
      [1, "begin"],
      [1, "review"],
    ],
    [
      [1, "begin"],
      [1, "answer", 1200, 4],
    ],
    [
      [1, "begin"],
      [1, "begin"],
    ],
    Array(769).fill([1, "begin"]),
  ])
    assert.throws(() =>
      validateBook({ version: 1, tracks: { times25: moves } }),
    );
  assert.throws(() => validateBook({ version: 1, tracks: {}, mastery: 100 }));
  assert.throws(() =>
    validateBook({ version: 1, tracks: { constructor: [[1, "begin"]] } }),
  );
  for (const n of ["-3", "12xx", "2.2", "1e3", " ", "9999999"])
    assert.equal(numberAnswer(n), null);
  assert.equal(numberAnswer("001200"), 1200);
});
test("Worked case and non-divisible values", () => {
  const t = lessons[0];
  assert.equal(problem(t, 48).key, 1200);
  assert.equal(problem(t, 76).key, 1900);
  assert.equal(problem(t, 47).key, 1175);
  assert.match(problem(t, 47).alternate, /11.75/);
  assert.equal(problem(t, 62).key, 1550);
  assert.equal(problem(t, 34).key, 850);
});
test("Private demo cannot grant an entitlement or open without fixture", () => {
  for (const v of [
    null,
    {},
    true,
    { tier: "premium" },
    { tier: "preview", fixture: true, grants: ["books"] },
  ])
    assert.ok(!allowsDemo(v));
  assert.ok(
    allowsDemo({
      tier: "preview",
      fixture: true,
      grants: ["advanced-practice-demo"],
    }),
  );
  let html = "";
  const game = activity(
    (s) => (html = s),
    () => "-",
  );
  game.run("open", "preview");
  assert.equal(html, "");
  game.run("open", "advice");
  assert.doesNotMatch(html, /5% gain/);
  game.run("pick", "0");
  assert.match(html, /5% gain/);
  game.run("pick", "1");
  assert.match(html, /locked · 20/);
  game.run("reject");
  assert.match(html, /spotted/);
});
test("Every scripted case has a verified solution and correct and incorrect suggestions", () => {
  const keys = {
    advice: ["20", "No", "₹900"],
    arcade: ["Teal", "Leaf, Sun", "Turn left"],
    story: ["Three packs of 8", "4.30 pm", "12"],
    preview: ["750", "₹1,788"],
  };
  for (const k in sets)
    assert.deepEqual(
      sets[k].cases.map((q) => q.options[q.key]),
      keys[k],
    );
  assert.deepEqual(
    sets.advice.cases.map((q) => q.advice[0] === q.key),
    [false, true, false],
  );
});
