import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newPlayer,
  deck,
  advance,
  submit,
  resume,
  score,
  indexOf,
  today,
} from "../src/game.ts";
const third = [37, 150, 25, 120, 5, 70, 40, 97, 120, 3750, 9, 9, 96, 80];
const last = [40, 6, 12, 30, 30, 30, 80, 48, 180, 55, 5, 24, 20, 300];
const open = [
  "₹960",
  "₹1,000",
  "₹5",
  "₹1,050",
  "₹840",
  "6 L",
  "₹594",
  "₹15",
  "25%",
  "3",
  "3 kg",
  "₹240",
  "20%",
  "₹693",
];
const book = "NYNYNYYNYNYNYN",
  check = "NNYYNYYNYNYNYY";
for (let i = 0; i < 14; i++) {
  test(
    "Lap " +
      (i + 1) +
      " has 5 complete questions, two opinions and correct scoring",
    () => {
      const p = newPlayer(1000);
      p.lap.pack = i;
      const l = p.lap,
        cards = deck(i);
      assert.deepEqual(
        cards.map((c) => c.answer),
        [
          open[i],
          book[i] === "Y" ? "Yes" : "No",
          String(third[i]),
          check[i] === "Y" ? "Yes" : "No",
          String(last[i]),
        ],
      );
      assert.equal(cards.filter((c) => c.advice).length, 2);
      for (const [j, c] of cards.entries()) {
        assert.equal(indexOf(l), j);
        assert.ok(c.question && c.explanation);
        if (c.choices) {
          assert.equal(new Set(c.choices).size, c.choices.length);
          assert.ok(c.choices.includes(c.answer));
        }
        if (j === 1) {
          assert.equal(l.phase, "read");
          assert.ok(c.reading);
          l.phase = "ask";
        }
        submit(p, c.answer);
        if (c.advice) {
          assert.ok(c.choices.includes(c.advice.answer));
          assert.equal(l.phase, "advice");
          submit(p, c.answer);
        }
        assert.equal(l.phase, "review");
        assert.equal(indexOf(l), j);
        submit(p, c.answer);
        assert.equal(l.lines.length, j + 1);
        advance(l);
      }
      assert.equal(l.phase, "done");
      assert.deepEqual(score(l), { initial: 5, final: 5, day: 1000 });
      assert.deepEqual(
        p.history.map(({ day, initial, final }) => ({ day, initial, final })),
        [score(l)],
      );
      assert.deepEqual(p.history[0].detail.lines, l.lines);
      assert.equal(p.history[0].detail.phase, "done");
    },
  );
}
test("Distinct prompts with mixed advice", () => {
  const cards = Array.from({ length: 14 }, (_, i) => deck(i)).flat();
  assert.equal(new Set(cards.map((c) => c.question)).size, 70);
  for (const k of ["bag", "check"]) {
    assert.equal(
      new Set(
        cards
          .filter((c) => c.kind === k)
          .map((c) => c.advice.answer === c.answer),
      ).size,
      2,
    );
  }
});
test("Invalid answers, changed answers, reading and day boundaries", () => {
  const p = newPlayer(20);
  submit(p, "");
  assert.equal(p.lap.phase, "ask");
  submit(p, "₹960");
  resume(p, 21);
  assert.equal(p.lap.day, 20);
  submit(p, "₹1,000");
  assert.deepEqual(score(p.lap), { day: 20, initial: 1, final: 0 });
  advance(p.lap);
  submit(p, "Yes");
  assert.equal(p.lap.phase, "read");
  p.lap.phase = "ask";
  p.lap.reopened = true;
  submit(p, "No");
  assert.equal(p.lap.lines[1].reopened, true);
  advance(p.lap);
  for (const value of ["-2", "37a", "7.0", "1234567"]) submit(p, value);
  assert.equal(p.lap.lines.length, 2);
  submit(p, "037");
  assert.equal(p.lap.lines[2].last, "37");
  p.lap.phase = "done";
  resume(p, 21);
  assert.equal(p.lap.pack, 1);
  p.lap.phase = "done";
  resume(p, 34);
  assert.equal(p.lap.pack, 0);
  assert.equal(
    today(new Date(2027, 0, 1, 1)) - today(new Date(2026, 11, 31, 23)),
    1,
  );
});
