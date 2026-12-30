// Offline only. No live answers, tracking, due dates, sealed questions or state changes.
import assert from "node:assert/strict";
import { evaluate } from "../src/v5/journey.ts";

const hour = 3600000;
function replay(fixture, clock) {
  if (!/^SIM-[A-Z]+$/.test(fixture.id)) throw Error("Synthetic only");
  const evidence = [],
    retired = new Set();
  let due = null,
    stretch = false,
    prior = -1,
    review = null,
    invitation = false;
  for (const row of fixture.rows) {
    if (!Number.isSafeInteger(row.at) || row.at < prior || row.at > clock)
      throw Error("Uncertain clock");
    prior = row.at;
    if (row.kind === "study") {
      review = row.at + 24 * hour;
      continue;
    }
    if (row.kind === "recall") {
      if (review === null || row.at < review)
        throw Error("Not a scheduled review");
      review = row.at + (!row.assisted && row.firstCorrect ? 72 : 24) * hour;
      continue;
    }
    if (row.kind === "decline") continue;
    if (row.kind === "check") {
      if (
        !/^SIM-FORM-[A-Z]+$/.test(row.form) ||
        retired.has(row.form) ||
        due === null ||
        row.at < due
      )
        throw Error("Form unavailable");
      retired.add(row.form);
      stretch =
        row.fresh === true &&
        row.assisted === false &&
        row.firstCorrect === true &&
        row.reasonCorrect === true &&
        row.answerBeforeReason === true;
      due = stretch ? null : row.at + 72 * hour;
      continue;
    }
    if (row.kind !== "first" || row.skill !== fixture.skill)
      throw Error("Unknown event");
    if (
      row.skipped ||
      row.assisted !== false ||
      row.fresh !== true ||
      !row.core ||
      typeof row.ok !== "boolean"
    )
      continue;
    evidence.push(row);
    const v = evaluate(evidence, fixture.skill);
    if (!row.ok) stretch = false;
    if (!v.full || !v.varied || v.correct < 4) due = null;
    else if (!stretch && (due === null || !row.ok)) due = row.at + 72 * hour;
  }
  invitation = due !== null && clock >= due;
  return {
    window: evaluate(evidence, fixture.skill),
    due,
    invitation,
    stretch,
    review,
    retired: [...retired],
    promotion: false,
  };
}
const rows = Array.from({ length: 5 }, (_, i) => ({
  kind: "first",
  skill: "Reading",
  at: i * hour,
  visit: i + 1,
  family: "SIM-" + i,
  first: i % 2 ? "Yes" : "No",
  ok: true,
  fresh: true,
  assisted: false,
  core: true,
}));
const run = (events = [], h = 80) =>
  replay(
    { id: "SIM-READ", skill: "Reading", rows: [...rows, ...events] },
    h * hour,
  );
const check = {
  kind: "check",
  form: "SIM-FORM-A",
  at: 76 * hour,
  assisted: false,
  fresh: true,
  firstCorrect: true,
  reasonCorrect: true,
  answerBeforeReason: true,
};
assert.equal(run([], 75).invitation, false);
assert.equal(run([], 76).invitation, true);
assert.equal(run([{ ...rows[0], at: 6 * hour }]).due, 76 * hour);
assert.equal(run([{ ...rows[0], at: 6 * hour, ok: false }]).due, 78 * hour);
assert.equal(run([{ kind: "decline", at: 76 * hour }]).retired.length, 0);
assert.throws(() => run([{ ...check, at: 75 * hour }]));
assert.throws(() => run([{ ...check, form: "REAL" }]));
assert.throws(() => run([check, { ...check, at: 151 * hour }], 160));
assert.throws(() => run([{ ...check, at: 2 * hour }]));
for (const part of [
  { fresh: false },
  { fresh: null },
  { assisted: true },
  { firstCorrect: false },
  { reasonCorrect: false },
  { answerBeforeReason: false },
]) {
  const failed = run([{ ...check, ...part }]);
  assert.equal(failed.stretch, false);
  assert.equal(failed.due, 148 * hour);
  assert.equal(failed.retired.length, 1);
}
assert.equal(run([check]).stretch, true);
assert.equal(run([check]).promotion, false);
assert.equal(
  run([check, { ...rows[2], at: 77 * hour, ok: false }]).stretch,
  false,
);
for (const part of [
  { assisted: true },
  { fresh: null },
  { skipped: true },
  { core: false },
]) {
  assert.deepEqual(
    run([{ ...rows[4], ...part, at: 5 * hour, ok: false }]),
    run(),
  );
}
const study = run([
  { kind: "study", at: 5 * hour },
  { kind: "recall", at: 29 * hour, firstCorrect: true, assisted: false },
]);
assert.equal(study.review, 101 * hour);
assert.equal(study.due, 76 * hour);
assert.deepEqual(
  replay(
    {
      id: "SIM-READ",
      skill: "Reading",
      rows: rows.map((x) => ({ ...x, final: "No" })),
    },
    80 * hour,
  ),
  run(),
);
console.log(
  "PASS synthetic shadow only | clock, skips, help, unknown, declines, one-use forms, reason lock, separate review and no promotion",
);
