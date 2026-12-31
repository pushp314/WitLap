import assert from "node:assert/strict";
import test from "node:test";
import { blank, answer, advance, start } from "../src/v5/model.ts";
import { merge, trends, verify } from "../src/rc/sync.ts";
import { archive } from "../src/rc/archive.ts";
import { workshop, dayPacket } from "../tools/content/week.mjs";
const packet = dayPacket(workshop("2026-12-31"));
function run(day = packet.date, finish = false) {
  const p = blank();
  start(p, { ...packet, date: day });
  answer(p.active, "A");
  if (finish)
    while (p.active) {
      const l = p.active;
      if (l.phase === "review") advance(p);
      else if (l.phase === "read") l.phase = "ask";
      else answer(l, l.packet.cards[l.lines.length].key);
    }
  return p;
}
test("combine a partial lap with its matching completion, never change either input", () => {
  const a = run(),
    b = run(packet.date, true);
  assert.deepEqual(merge(a, JSON.parse(JSON.stringify(b))), b);
  assert.equal(a.active.locked, "A");
  a.active.locked = "B";
  assert.throws(() => merge(a, b));
  assert.throws(() => merge(a, run()));
  assert.throws(() => merge(run(), run("2027-01-01")));
});
test("different days, repeat exclusion and conflicting histories", () => {
  const a = run(packet.date, true),
    b = run("2027-01-01", true);
  assert.equal(merge(a, b).history.length, 2);
  assert.deepEqual(trends(a), trends(merge(a, b)));
  const other = structuredClone(a);
  other.history[0].lines[0].first = "B";
  assert.throws(() => merge(a, other));
  a.focus = [{ day: 100, a: { hit: 22, extra: 1 }, b: { hit: 20, extra: 2 } }];
  b.focus = [{ ...a.focus[0], a: { hit: 23, extra: 1 } }];
  assert.throws(() => merge(a, b));
});
test("cloud extra fields and forged answer shapes fail closed", () => {
  const a = run();
  a.email = "unexpected";
  assert.throws(() => verify(a));
  delete a.email;
  a.active.inject = true;
  assert.throws(() => verify(a));
  delete a.active.inject;
  a.active.packet.cards[0].options[0].label = "<html>";
  assert.throws(() => verify(a));
});
test("legacy scores remain literal and missing detail remains unknown", () => {
  const source = { history: [{ day: 123, initial: 4, final: 2 }] };
  const view = () =>
    archive({
      getItem: (k) => {
        assert.equal(k, "witlap:lap:1");
        return JSON.stringify(source);
      },
    });
  assert.deepEqual(view(), [
    { day: 123, first: 4, final: 2, details: false, focus: false },
  ]);
  source.history[0].final = 7;
  assert.throws(view);
});
test("partial practice accepts completion and protects assistance and lesson marks", () => {
  const a = blank(),
    b = blank();
  a.practice.P1 = { correct: null, assisted: true };
  b.practice.P1 = { correct: true, assisted: true };
  assert.deepEqual(merge(a, b).practice, b.practice);
  assert.deepEqual(merge(b, a).practice, b.practice);
  b.practice.P1.assisted = false;
  assert.throws(() => merge(a, b));
  b.practice.P1.assisted = true;
  a.lessons = { R11: "revealed" };
  b.lessons = { R11: "correct" };
  assert.throws(() => merge(a, b));
  b.lessons = { Y5: "correct" };
  assert.throws(() => verify(b));
});
