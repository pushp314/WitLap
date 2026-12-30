import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { workshop, dayPacket } from "../tools/content/week.mjs";
import {
  answer,
  advance,
  blank,
  dayIndex,
  facts,
  ist,
  recordFocus,
  start,
  summary,
  validate,
  validatePacket,
  aggregateOnly,
} from "../src/v5/model.ts";
import { recall } from "../src/v5/practice.ts";
import { next, example, evaluate, choose } from "../src/v5/journey.ts";
import { focusView } from "../src/focus.ts";

const plan = workshop("2026-12-31");
const packet = dayPacket(plan);
const clone = (x) => JSON.parse(JSON.stringify(x));
const lap = (first, final, day = packet) => {
  const p = blank();
  start(p, day);
  for (let i = 0; i < 5; i++) {
    if (i === 1) p.active.phase = "ask";
    answer(p.active, first[i]);
    if (p.active.phase === "advice") answer(p.active, final[i]);
    advance(p);
  }
  return validate(clone(p)).history[0];
};
test("V5 immutable week preflight, seven complete server dates and no reserve", () => {
  assert.equal(
    plan.hash,
    "0cdba3c9d238a3acb1f8ec86ccf3b743881f405f2ebe89f7e944b067188adae3",
  );
  const seen = new Set();
  for (let i = 0; i < 14; i++) {
    const block = dayPacket(plan, i);
    if (i >= 7) {
      assert.equal(block, null);
      continue;
    }
    validatePacket(block);
    const keys = block.cards.map((c) => c.key);
    for (const c of block.cards) seen.add(c.id);
    assert.equal(facts(lap(keys, keys, block)).final, 5);
    assert.doesNotMatch(
      JSON.stringify(block),
      /reviewer|reserve|SIM-BLOCK|exposure_map/,
    );
  }
  assert.equal(seen.size, 35);
});
test("IST midnight and restored unanswered item, first, order and advice survive a new release", () => {
  const now = Date.parse("2026-12-31T18:30:00Z");
  assert.equal(ist(now - 1), "2026-12-31");
  assert.equal(ist(now), "2027-01-01");
  const p = blank();
  start(p, packet);
  assert.throws(() => start(validate(clone(p)), dayPacket(plan, 1)));
  const nextVersion = dayPacket(workshop("2026-12-31", 2));
  assert.notEqual(packet.release, nextVersion.release);
  answer(p.active, "A");
  const old = validate(clone(p));
  assert.throws(() => start(old, nextVersion));
  assert.deepEqual(
    [
      old.active.phase,
      old.active.locked,
      old.active.packet.cards[0].advice.option_id,
    ],
    ["advice", "A", "B"],
  );
  assert.deepEqual(old.active.packet, packet);
  assert.deepEqual(
    packet.cards[0].options.map((o) => o.id),
    ["A", "B", "C", "D"],
  );
});
test("storage validation rejects markup, wrong identity, duplicates, malformed keys and slot drift", () => {
  for (const change of [
    (x) => (x.date = "2026-02-30"),
    (x) => (x.synthetic = false),
    (x) => (x.release = "older"),
    (x) => x.cards.pop(),
    (x) => (x.cards[0].prompt = "<img>"),
    (x) => (x.cards[0].options[1].id = "A"),
    (x) => (x.cards[0].key = "X"),
    (x) => (x.cards[1].advice = x.cards[0].advice),
    (x) => (x.cards[2].unit = null),
    (x) => (x.cards[3].id = x.cards[1].id),
    (x) => (x.cards[4].slot = 3),
    (x) => (x.cards[3].advice.intended_correct = false),
    (x) => (x.cards[4].key = "1e3"),
  ]) {
    const q = clone(packet);
    change(q);
    assert.throws(() => validatePacket(q));
  }
  const p = blank();
  start(p, packet);
  p.active.phase = "done";
  assert.throws(() => validate(p));
  p.active.phase = "advice";
  p.active.locked = "other";
  assert.throws(() => validate(p));
});
test("reading help persists, illegal numeric input cannot consume the attempt", () => {
  const p = blank();
  start(p, packet);
  let l = p.active;
  answer(l, "A");
  answer(l, "A");
  advance(p);
  assert.throws(() => answer(l, "Yes"));
  l.phase = "ask";
  l.reread = true;
  l.help = true;
  answer(l, "No");
  advance(p);
  assert.deepEqual(validate(clone(p)).active.lines[1], {
    first: "No",
    final: "No",
    reread: true,
    help: true,
  });
  for (const bad of [
    "",
    "-1",
    "3.7",
    "1234567",
    "5e3",
    " 7",
    "  ",
    "Infinity",
    null,
    37,
  ])
    assert.throws(() => answer(l, bad));
  answer(l, "000037");
  assert.equal(l.lines[2].first, "37");
  assert.throws(() => answer(l, "9"));
});
test("3,584 full synthetic paths agree with independent scoring including wrong-to-wrong, loss and uptake", () => {
  let count = 0;
  for (let day = 0; day < 7; day++) {
    const deck = dayPacket(plan, day),
      keys = deck.cards.map((c) => c.key);
    for (const a of "ABCD")
      for (const b of "ABCD")
        for (const r of ["Yes", "No"])
          for (const m of [keys[2], "9999"])
            for (const c of ["Yes", "No"])
              for (const d of ["Yes", "No"])
                for (const t of [keys[4], "8888"]) {
                  const x = [a, r, m, c, t],
                    y = [b, r, m, d, t],
                    l = lap(x, y, deck),
                    f = facts(l);
                  const pick = (rule) =>
                    [1, 2, 3, 4, 5].filter((i) => rule(i - 1));
                  assert.equal(f.initial, pick((i) => x[i] === keys[i]).length);
                  assert.equal(f.final, pick((i) => y[i] === keys[i]).length);
                  assert.deepEqual(
                    f.gained,
                    pick((i) => x[i] !== keys[i] && y[i] === keys[i]),
                  );
                  assert.deepEqual(
                    f.lost,
                    pick((i) => x[i] === keys[i] && y[i] !== keys[i]),
                  );
                  assert.deepEqual(
                    f.changed,
                    pick((i) => x[i] !== y[i]),
                  );
                  assert.deepEqual(
                    f.adopted,
                    pick(
                      (i) =>
                        x[i] === keys[i] &&
                        y[i] !== keys[i] &&
                        y[i] === deck.cards[i].advice?.option_id,
                    ),
                  );
                  count++;
                }
  }
  assert.equal(count, 3584);
});
test("S01/R10 pinned old report ignores a changed opener key and historical expansion", () => {
  const history = lap(
    ["A", "No", "37", "Yes", "40"],
    ["B", "No", "37", "No", "40"],
  );
  const p = blank();
  p.history = [history];
  const before = summary(history);
  const future = clone(packet);
  future.cards[0].key = "C";
  future.cards[0].version++;
  future.release = "a".repeat(64);
  validatePacket(future);
  assert.throws(() => start(p, future));
  const copy = validate(clone(p)).history[0];
  assert.deepEqual(summary(copy), before);
  assert.deepEqual(
    [
      facts(copy).initial,
      facts(copy).final,
      facts(copy).gained,
      facts(copy).lost,
    ],
    [4, 4, [4], [1]],
  );
  assert.equal(copy.packet.cards[0].key, "A");
  assert.equal(aggregateOnly(4, 4).changed, null);
  assert.throws(() => aggregateOnly(6, 3));
  assert.equal(next(history, p).drill.id, "P1");
  assert.equal(next(history, p, []), null);
  p.practice.P1 = { correct: true, assisted: false };
  assert.equal(next(history, p).review, true);
});
test("Focus admits a single timed result even after stale replay", () => {
  const p = blank(),
    f = {
      day: dayIndex(packet.date),
      a: { hit: 23, extra: 1 },
      b: { hit: 22, extra: 1 },
    };
  recordFocus(p, f);
  const before = clone(p);
  assert.throws(() => recordFocus(p, { ...f, b: { hit: 24, extra: 0 } }));
  assert.deepEqual(p, before);
  const v = focusView(f);
  assert.deepEqual([v.hit, v.miss, v.extra, v.held], [45, 3, 2, 10]);
});
test("R1 never stores typed words or overwrites a first exposure", () => {
  const p = blank(),
    t = { id: "R11", key: ["one", "two", "three", "four"] };
  p.studying = { id: t.id, hidden: false, help: false };
  assert.throws(() => recall(p, t, t.key));
  p.studying.hidden = true;
  const m = recall(p, t, [" ONE ", "two", "three", "other"]);
  assert.deepEqual(m.correct, [true, true, true, false]);
  assert.equal(m.guided, false);
  p.guided = true;
  p.studying = { id: t.id, hidden: true, help: true };
  assert.equal(recall(p, t, null).revealed, true);
  assert.deepEqual(p.memory.R11, m);
  assert.doesNotMatch(JSON.stringify(validate(p)), /other|three/);
  assert.equal(p.history.length, 0);
  assert.equal(p.active, null);
});
test("V5.5 only fresh, unassisted synthetic first attempts can influence a shadow suggestion", () => {
  const p = blank(),
    before = clone(p);
  assert.equal(example(0).offer, "Gentle");
  assert.equal(example(1).varied, false);
  assert.equal(example(2).status, "Check withheld");
  assert.equal(example(3).n, 2);
  for (let i = 0; i < 4; i++) {
    const v = example(i);
    assert.equal(v.promotion, false);
    assert.equal(v.assessment, false);
    assert.ok(choose(p, "Reading", v.offer));
  }
  assert.deepEqual(p, before);
  const r = {
    skill: "Logic",
    visit: 1,
    family: "a",
    first: "Yes",
    ok: true,
    assisted: false,
    fresh: true,
    core: true,
  };
  assert.equal(evaluate([r, r, r, r, r], "Logic").full, false);
  assert.equal(
    evaluate(
      [
        r,
        { ...r, fresh: false },
        { ...r, assisted: true },
        { ...r, core: false },
        { ...r, skill: "Numbers" },
      ],
      "Logic",
    ).n,
    1,
  );
});
test("staging has its own entry, no credentials, optional pilot, no V4 backup writer", () => {
  const env = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  assert.equal(env.main, "worker/index.ts");
  assert.equal(env.env.production.main, env.main);
  assert.equal(env.env.staging.main, "worker/v5.ts");
  assert.equal(env.env.staging.preview_urls, false);
  for (const file of [
    "entry.ts",
    "model.ts",
    "store.ts",
    "journey.ts",
    "practice.ts",
    "sw.js",
  ]) {
    const s = readFileSync("src/v5/" + file, "utf8");
    assert.doesNotMatch(
      s,
      /sb_(publishable|secret)_|V5_TICKET|sendBeacon|witlap:lap:1|supabase\.co|service_role|npkqqghuqrfftumsvbkg/,
    );
  }
});
