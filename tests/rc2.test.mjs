import test from "node:test";
import assert from "node:assert/strict";
import {
  blank,
  answer,
  start,
  recordFocus,
  advance,
  facts,
  validate,
} from "../src/v5/model.ts";
import { merge, verify, sameSnapshot } from "../src/rc/sync.ts";
import { workshop, dayPacket } from "../tools/content/week.mjs";
const packet = dayPacket(workshop("2026-12-30"));
const date = (i) =>
  new Date(Date.UTC(2026, 11, 30 + i)).toISOString().slice(0, 10);
function fill(state, first, count) {
  for (let i = first; i < first + count; i++) {
    start(state, { ...packet, date: date(i) });
    for (const [j, key] of ["A", "No", "37", "Yes", "40"].entries()) {
      const lap = state.active;
      if (j === 1) {
        lap.phase = "ask";
        lap.help = lap.reread = i % 2 === 0;
      }
      answer(lap, key);
      if (lap.phase === "advice") answer(lap, j ? "No" : "B");
      advance(state);
    }
    recordFocus(state, {
      day: 20817 + i,
      a: { hit: 23, extra: 1 },
      b: { hit: 22, extra: 1 },
    });
  }
  return state;
}
test("31st result survives merging with day 30 device, including original Focus and reread", () => {
  const a = fill(blank(), 0, 30),
    old = structuredClone(a),
    b = fill(a, 30, 1);
  assert.equal(b.history.length, 31);
  assert.equal(b.focus.length, 31);
  const merged = merge(b, old);
  assert.deepEqual(merged, b);
  assert.equal(merged.history.at(-1).lines[1].reread, true);
  assert.deepEqual(merged.history.at(-1), old.history.at(-1));
});
test("120 days round trip, split devices, at capacity reject new attempts before any history can be lost", () => {
  const a = fill(blank(), 0, 60),
    b = fill(blank(), 60, 60),
    s = merge(a, b);
  assert.equal(s.history.length, 120);
  assert.equal(s.focus.length, 120);
  const backup = verify(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(backup, s);
  assert.throws(() => start(s, { ...packet, date: date(120) }));
  assert.throws(() => recordFocus(s, { ...s.focus[0], day: 23000 }));
  assert.deepEqual(s, backup);
  assert.deepEqual(facts(s.history[119]).lost, [1]);
  assert.throws(() => merge(s, fill(blank(), 120, 1)));
});
test("revision and advice lock survive reopening and conflict with another key on same day", () => {
  const a = fill(blank(), 0, 1),
    b = structuredClone(a);
  const q = b.history[0].packet.cards[0];
  q.key = "D";
  q.version++;
  assert.throws(() => merge(a, b));
  assert.equal(validate(a).history[0].packet.cards[0].key, "A");
  assert.deepEqual(facts(a.history[0]).gained, [4]);
  const x = blank();
  start(x, packet);
  answer(x.active, "A");
  const y = structuredClone(x);
  y.active.locked = "C";
  assert.throws(() => merge(x, y));
  assert.equal(x.active.locked, "A");
});
test("reject contradictory help and synthetic formats before combining", () => {
  const a = fill(blank(), 0, 1);
  a.history[0].lines[1].help = false;
  assert.throws(() => verify(a));
  for (const key of ["practice", "memory"])
    assert.throws(() => verify({ ...blank(), [key]: [] }));
});
test("save acknowledgement accepts reordered JSON but never a different answer", () => {
  const submitted = fill(blank(), 0, 1);
  const received = Object.fromEntries(
    Object.entries(structuredClone(submitted)).reverse(),
  );
  assert.ok(sameSnapshot(received, submitted));
  received.history[0].lines[0].final = "C";
  assert.equal(sameSnapshot(received, submitted), false);
});
