// Usage: node --experimental-strip-types tools/verify-b012.mjs <private B-012 cases.json>
// Accepts symbolic vectors only, writes nothing to either the fixture or storage.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { dayPacket, workshop } from "./content/week.mjs";
import {
  start,
  blank,
  answer,
  advance,
  facts,
  validate,
  aggregateOnly,
} from "../src/v5/model.ts";
import { drills, next } from "../src/v5/journey.ts";
const suite = JSON.parse(readFileSync(process.argv[2], "utf8"));
const packet = dayPacket(workshop(suite.date));
assert.equal(suite.kind, "Private non-importable contract fixtures");
assert.deepEqual(
  packet.cards.map((c) => c.key),
  suite.keys,
);
assert.deepEqual(
  packet.cards.filter((c) => c.advice).map((c) => c.advice.option_id),
  Object.values(suite.scripted),
);
const cases = suite.cases.filter((v) => v.id.startsWith("S"));
assert.equal(cases.length, 12);
for (const c of cases) {
  if (c.id === "S12") {
    const { first, final } = c.initial.archive;
    assert.deepEqual(aggregateOnly(first, final), c.expected);
    continue;
  }
  const profile = blank(),
    { first, final } = c.actions[0];
  start(profile, packet);
  for (let i = 0; i < 5; i++) {
    if (i === 1) profile.active.phase = "ask";
    answer(profile.active, first[i]);
    if (profile.active.phase === "advice") answer(profile.active, final[i]);
    advance(profile);
  }
  const restored = validate(JSON.parse(JSON.stringify(profile))),
    lap = restored.history[0];
  assert.deepEqual(
    lap.lines.map((r) => r.first),
    first,
  );
  assert.deepEqual(
    lap.lines.map((r) => r.final),
    final,
  );
  const scored = facts(lap);
  let available = drills;
  if (c.initial.link === "seen")
    restored.practice.P5 = { correct: true, assisted: false };
  if (c.initial.link === "offline_missing") available = [];
  if (c.initial.link === "wrong_method")
    available = drills.map((x) => ({ ...x, method: "unrelated" }));
  const cue = next(lap, restored, available);
  const outcome = {
    initial: scored.initial,
    final: scored.final,
    changed: scored.changed.length,
    gained: scored.gained,
    lost: scored.lost,
    adopted_bad: scored.adopted.length,
    eligible_risk: scored.risk,
    skills_final: Object.fromEntries(
      Object.entries(scored.bySkill).map(([k, v]) => [k, v.join("/")]),
    ),
    home_primary: cue?.review
      ? "labelled_review"
      : (cue?.drill.id ?? "free_choice"),
    advice_slots: packet.cards.filter((x) => x.advice).map((x) => x.slot),
  };
  for (const [key, value] of Object.entries(outcome))
    assert.deepEqual(value, c.expected[key], c.id + " / " + key);
}
console.log(
  "PASS B-012 S01–S12 model outcomes and practice selection. UI and independent acceptance are separate.",
);
