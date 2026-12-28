import { test } from "node:test";
import assert from "node:assert/strict";
import { sequence, validFocus, focusView, tally } from "../src/focus.ts";
import { report, reportBody } from "../src/report.ts";
import { newLap, deck } from "../src/game.ts";
import { sources, research } from "../src/evidence.ts";
function complete(pack = 0) {
  const l = newLap(20000, pack);
  l.phase = "done";
  l.lines = deck(pack).map((c) => ({
    first: c.answer,
    last: c.answer,
    reopened: false,
  }));
  return l;
}
test("First right to Pip wrong and first wrong to Pip right can hide in an unchanged score", () => {
  const l = complete();
  l.lines[0].last = "₹1,000";
  l.lines[3].first = "Yes";
  const r = report(l);
  assert.equal(r.initial, 4);
  assert.equal(r.final, 4);
  assert.equal(r.changed, 2);
  assert.equal(r.credit, "1 of 1");
  assert.equal(r.cost, "1 of 1");
  assert.equal(r.gained, 1);
  assert.equal(r.lost, 1);
  assert.match(r.reason, /both decisions/);
});
test("A new wrong answer is distinct from accepting wrong advice", () => {
  const l = complete();
  l.lines[0].last = "₹800";
  assert.equal(report(l).cost, "0 of 1");
  assert.equal(report(l).credit, "No opportunity");
  l.lines[0].first = "₹1,200";
  assert.equal(report(l).cost, "No opportunity");
});
test("A reread stays in the review. No focus result is counted when skipped", () => {
  const l = complete();
  l.lines[1].reopened = true;
  const body = reportBody(report(l));
  assert.match(body, /Read the passage again/);
  assert.doesNotMatch(body, /circles tapped/);
  assert.match(body, /Download PDF/);
  assert.throws(() => report(newLap(1, 1)));
});
test("Worked reviews and practice prompts exist for all 70 possible first misses", () => {
  for (let d = 0; d < 14; d++)
    for (let i = 0; i < 5; i++) {
      const l = complete(d),
        c = deck(d)[i];
      l.lines[i].last = l.lines[i].first =
        c.choices?.find((z) => z !== c.answer) ?? "123456";
      const r = report(l);
      assert.equal(r.idx, i);
      assert.ok(r.solution && r.prompt && r.tip);
      assert.equal(r.rows.filter((x) => x.correct).length, 4);
      assert.match(reportBody(r), /Incorrect/);
    }
});
test("Focus sequences balance both halves and count the four outcomes", () => {
  for (let i = 0; i < 40; i++) {
    const s = sequence();
    for (const k of [0, 30])
      assert.equal(s.slice(k, k + 30).filter(Boolean).length, 24);
    const f = tally(2, s, s);
    assert.ok(validFocus(f));
    const p = focusView(f);
    assert.equal(p.held, 12);
    assert.equal(p.hit, 48);
    const q = focusView(
      tally(
        2,
        s,
        s.map((v) => !v),
      ),
    );
    assert.equal(q.extra, 12);
    assert.equal(q.miss, 48);
  }
});
test("Interrupted, unbalanced and corrupt attempts cannot be scored", () => {
  assert.throws(() => tally(2, sequence(), [true]));
  assert.throws(() => tally(2, Array(60).fill(true), sequence()));
  assert.ok(
    !validFocus({ day: 2, a: { hit: 29, extra: 2 }, b: { hit: 23, extra: 1 } }),
  );
  assert.match(
    focusView(tally(1, sequence(), Array(60).fill(false))).tip,
    /No responses/,
  );
});
test("Evidence links and the score boundaries are disclosed", () => {
  assert.equal(new Set(sources.map((s) => s[2])).size, 14);
  assert.equal(research().match(/href="https:/g).length, 16);
  assert.match(research(), /no clinical validation/);
});
