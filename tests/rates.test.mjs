import test from "node:test";
import assert from "node:assert/strict";
import { workshop, dayPacket } from "../tools/content/week.mjs";
import {
  answer,
  advance,
  blank,
  dayIndex,
  ist,
  start,
  validateLap,
} from "../src/v5/model.ts";
import { next } from "../src/v5/journey.ts";
import {
  LIVE_RATES_MAPPINGS,
  RATES_LESSON_ID,
  SYNTHETIC_APPLICATION_PROBLEM,
  SYNTHETIC_COACH_PROBLEM,
  SYNTHETIC_RATES_MAPPINGS,
  SYNTHETIC_REVIEW_PROBLEMS,
  advanceRatesSession,
  checkRatesEligibility,
  classifyAttemptOutcome,
  computeRateMath,
  createRatesSession,
  deriveRatesEvidence,
  deriveRatesView,
  resumeRatesSession,
} from "../src/think/rates.ts";
import {
  RATES_STORAGE_PREFIX,
  RATES_STORE_SCHEMA,
  RatesConflictError,
  RatesStore,
  ratesStorageKey,
} from "../src/think/rates-device.ts";

const clone = (v) => JSON.parse(JSON.stringify(v));
const plan1 = workshop("2026-12-31");
const packet1 = dayPacket(plan1);
const packet2 = dayPacket(workshop("2026-12-31", 2));
const packetDay2 = dayPacket(plan1, 1);

function completeLap(dayPacketValue, answers) {
  const p = blank();
  start(p, dayPacketValue);
  for (let i = 0; i < 5; i++) {
    if (i === 1) p.active.phase = "ask";
    answer(p.active, answers[i]);
    if (p.active.phase === "advice") answer(p.active, answers[i]);
    advance(p);
  }
  return validateLap(clone(p.history[0]), true);
}

function makeFakeIndexedDB() {
  const map = new Map();
  const db = {
    raw: map,
    transaction(_storeName, mode = "readonly") {
      let aborted = false;
      let pending = 0;
      let finalized = false;
      const staged = [];
      const tx = {
        error: null,
        oncomplete: null,
        onabort: null,
        abort() {
          if (aborted || finalized) return;
          aborted = true;
          finalized = true;
          queueMicrotask(() => tx.onabort?.());
        },
        objectStore() {
          return {
            get(key) {
              pending++;
              const req = { result: undefined, error: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                if (aborted) return;
                req.result = map.has(key) ? structuredClone(map.get(key)) : undefined;
                req.onsuccess?.();
                pending--;
                if (!aborted && pending === 0 && !finalized) {
                  finalized = true;
                  for (const [k, v] of staged) map.set(k, v);
                  tx.oncomplete?.();
                }
              });
              return req;
            },
            put(value, key) {
              if (mode !== "readwrite") throw Error("readonly");
              staged.push([key, structuredClone(value)]);
            },
          };
        },
      };
      return tx;
    },
  };
  return db;
}

const mustOk = (res) => {
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.session;
};

const T_DEC31_2355_IST = Date.parse("2026-12-31T18:25:00Z");
const T_DEC31_2359_IST = Date.parse("2026-12-31T18:29:59.999Z");
const T_JAN01_0000_IST = Date.parse("2026-12-31T18:30:00.000Z");
const T_JAN01_2355_IST = Date.parse("2027-01-01T18:25:00Z");
const T_JAN04_1200_IST = Date.parse("2027-01-04T06:30:00Z");
const T_JAN11_1200_IST = Date.parse("2027-01-11T06:30:00Z");

test("Arithmetic validates coach, application, all review variants, scaling up/down and rejects bad inputs", () => {
  const coach = computeRateMath(SYNTHETIC_COACH_PROBLEM);
  assert.deepEqual(
    {
      answer: coach.answer,
      direction: coach.direction,
      expectedGuess: coach.expectedGuess,
      blockMinutes: coach.blockMinutes,
      totalBlocks: coach.totalBlocks,
      hourBlocks: coach.hourBlocks,
      blockQuantity: coach.blockQuantity,
      alternativeText: coach.alternativeText,
    },
    {
      answer: 40,
      direction: "scale_down",
      expectedGuess: "smaller",
      blockMinutes: 15,
      totalBlocks: 6,
      hourBlocks: 4,
      blockQuantity: 10,
      alternativeText: "60 ÷ 1.5 = 40",
    },
  );

  const app = computeRateMath(SYNTHETIC_APPLICATION_PROBLEM);
  assert.deepEqual(
    {
      answer: app.answer,
      direction: app.direction,
      expectedGuess: app.expectedGuess,
      blockMinutes: app.blockMinutes,
      totalBlocks: app.totalBlocks,
      hourBlocks: app.hourBlocks,
      blockQuantity: app.blockQuantity,
    },
    {
      answer: 27,
      direction: "scale_up",
      expectedGuess: "larger",
      blockMinutes: 20,
      totalBlocks: 2,
      hourBlocks: 3,
      blockQuantity: 9,
    },
  );
  assert.equal(app.alternativeText, "18 ÷ (2/3) = 18 × 3 ÷ 2 = 27");

  const rev1 = computeRateMath(SYNTHETIC_REVIEW_PROBLEMS[0]);
  assert.equal(rev1.answer, 36);
  assert.equal(rev1.direction, "scale_down");
  assert.equal(rev1.blockMinutes, 10);
  assert.equal(rev1.totalBlocks, 7);
  assert.equal(rev1.hourBlocks, 6);
  assert.equal(rev1.blockQuantity, 6);

  const ids = new Set([SYNTHETIC_COACH_PROBLEM.id, SYNTHETIC_APPLICATION_PROBLEM.id]);
  let sawUp = false;
  let sawDown = false;
  for (const p of SYNTHETIC_REVIEW_PROBLEMS) {
    assert.ok(!ids.has(p.id));
    ids.add(p.id);
    assert.equal(p.synthetic, true);
    assert.equal(p.blindAssessmentSafe, false);
    const m = computeRateMath(p);
    assert.ok(Number.isSafeInteger(m.answer) && m.answer > 0 && m.answer <= 999999);
    if (m.direction === "scale_up") sawUp = true;
    if (m.direction === "scale_down") sawDown = true;
  }
  assert.equal(sawUp && sawDown, true);

  // Equal duration (60 minutes)
  const equal = computeRateMath({ ...SYNTHETIC_COACH_PROBLEM, quantity: 32, minutes: 60, blockMinutes: 15 });
  assert.equal(equal.direction, "equal");
  assert.equal(equal.expectedGuess, "equal");
  assert.equal(equal.answer, 32);

  // Invalid bounds and non-integer splits
  for (const patch of [
    { quantity: 0 },
    { quantity: -12 },
    { quantity: 12.5 },
    { quantity: 100001 },
    { minutes: 0 },
    { minutes: 361 },
    { minutes: 45, blockMinutes: 20 },
    { minutes: 70, blockMinutes: 14 },
    { quantity: 10, minutes: 70, blockMinutes: 10 },
    { quantity: 100000, minutes: 5, blockMinutes: 5 },
    { quantity: 100, minutes: 100, blockMinutes: 5 },
  ]) {
    assert.throws(() => computeRateMath({ ...SYNTHETIC_COACH_PROBLEM, ...patch }));
  }
});

test("Eligibility enforces ownership, completion, explicit mapping, version pinning and keeps P5 and Lap byte-for-byte unchanged", () => {
  const missedKeys = packet1.cards.map((c, i) => (i === 4 ? "99" : c.key));
  const missedLap = completeLap(packet1, missedKeys);
  const rawBefore = JSON.stringify(missedLap);

  // Live default mapping registry is empty — no silent promotion of opAE or SIM-Q-AE.
  assert.equal(LIVE_RATES_MAPPINGS.length, 0);
  const live = checkRatesEligibility({
    lap: missedLap,
    lapOwner: "guest",
    currentOwner: "guest",
  });
  assert.equal(live.eligible, false);
  assert.equal(live.reason, "no_reviewed_mapping");
  assert.equal(live.action, null);
  assert.deepEqual(live.alternatives, {
    p5DrillId: "P5",
    keepSingleFollowUp: true,
    allowFreePractice: true,
    allowFinish: true,
  });
  // Existing P5 recommendation remains intact.
  assert.equal(next(missedLap, blank())?.drill.id, "P5");

  // Synthetic mapping without explicit opt-in is denied.
  const noOptIn = checkRatesEligibility({
    lap: missedLap,
    lapOwner: "guest",
    currentOwner: "guest",
    mappings: SYNTHETIC_RATES_MAPPINGS,
  });
  assert.equal(noOptIn.eligible, false);
  assert.equal(noOptIn.reason, "synthetic_not_allowed");

  // Spoofed synthetic:false mapping against a synthetic packet cannot bypass the gate.
  const spoofed = SYNTHETIC_RATES_MAPPINGS.map((m) => ({ ...m, synthetic: false }));
  assert.equal(
    checkRatesEligibility({
      lap: missedLap,
      lapOwner: "guest",
      currentOwner: "guest",
      mappings: spoofed,
      allowSynthetic: false,
    }).reason,
    "no_reviewed_mapping",
  );

  // Valid synthetic opt-in succeeds and records exact packet provenance without diagnosis.
  const ok = checkRatesEligibility({
    lap: missedLap,
    lapOwner: "guest",
    currentOwner: "guest",
    mappings: SYNTHETIC_RATES_MAPPINGS,
    allowSynthetic: true,
  });
  assert.equal(ok.eligible, true);
  assert.equal(ok.lessonId, RATES_LESSON_ID);
  assert.equal(ok.action, "offer_coaching");
  assert.equal(ok.outcome, "unresolved_incorrect");
  assert.equal(ok.source?.reusesCoachItem, true);
  assert.equal(ok.source?.first, "99");
  assert.equal(ok.source?.final, "99");
  assert.equal(ok.source?.key, "40");
  assert.equal(ok.source?.corrected, false);
  assert.doesNotMatch(ok.explanation, /misunderstood|confused|careless|struggling|forgot|weak|deficit/i);

  // Exact original Lap snapshot is byte-for-byte unchanged.
  assert.equal(JSON.stringify(missedLap), rawBefore);

  // Negative cases:
  // 1) Wrong owner / invalid owner
  assert.equal(
    checkRatesEligibility({
      lap: missedLap,
      lapOwner: "account:a",
      currentOwner: "account:b",
      mappings: SYNTHETIC_RATES_MAPPINGS,
      allowSynthetic: true,
    }).reason,
    "unowned_lap",
  );
  assert.equal(
    checkRatesEligibility({
      lap: missedLap,
      lapOwner: "__proto__",
      currentOwner: "__proto__",
      mappings: SYNTHETIC_RATES_MAPPINGS,
      allowSynthetic: true,
    }).reason,
    "invalid_owner",
  );

  // 2) Incomplete Lap
  const p = blank();
  start(p, packet1);
  assert.equal(
    checkRatesEligibility({
      lap: p.active,
      lapOwner: "guest",
      currentOwner: "guest",
      mappings: SYNTHETIC_RATES_MAPPINGS,
      allowSynthetic: true,
    }).reason,
    "invalid_or_incomplete_lap",
  );

  // 3) Correct Lap is not offered remediation
  const correctLap = completeLap(packet1, packet1.cards.map((c) => c.key));
  const correctRes = checkRatesEligibility({
    lap: correctLap,
    lapOwner: "guest",
    currentOwner: "guest",
    mappings: SYNTHETIC_RATES_MAPPINGS,
    allowSynthetic: true,
  });
  assert.equal(correctRes.eligible, false);
  assert.equal(correctRes.reason, "answered_correctly");
  assert.equal(correctRes.outcome, "correct_first_and_final");

  // 4) Changed packet generation (edition 2) or different day packet (no opAE) does not match
  const lapEd2 = completeLap(packet2, packet2.cards.map((c, i) => (i === 4 ? "99" : c.key)));
  assert.equal(
    checkRatesEligibility({
      lap: lapEd2,
      lapOwner: "guest",
      currentOwner: "guest",
      mappings: SYNTHETIC_RATES_MAPPINGS,
      allowSynthetic: true,
    }).reason,
    "no_reviewed_mapping",
  );
  const lapDay2 = completeLap(packetDay2, packetDay2.cards.map((c, i) => (i === 4 ? "99" : c.key)));
  assert.equal(
    checkRatesEligibility({
      lap: lapDay2,
      lapOwner: "guest",
      currentOwner: "guest",
      mappings: SYNTHETIC_RATES_MAPPINGS,
      allowSynthetic: true,
    }).reason,
    "no_reviewed_mapping",
  );

  // 5) Version drift, unit drift, method drift, key drift all fail closed
  for (const patch of [
    { itemVersion: 2 },
    { unit: "m/s" },
    { method: "opZZ" },
    { expectedKey: "41" },
    { reviewed: false },
    { stabilityVerified: false },
  ]) {
    assert.equal(
      checkRatesEligibility({
        lap: missedLap,
        lapOwner: "guest",
        currentOwner: "guest",
        mappings: [{ ...SYNTHETIC_RATES_MAPPINGS[0], ...patch }],
        allowSynthetic: true,
      }).reason,
      "no_reviewed_mapping",
    );
  }

  // 6) Ambiguous duplicate mappings fail closed
  assert.equal(
    checkRatesEligibility({
      lap: missedLap,
      lapOwner: "guest",
      currentOwner: "guest",
      mappings: [
        SYNTHETIC_RATES_MAPPINGS[0],
        { ...SYNTHETIC_RATES_MAPPINGS[0], id: "SYNTH-MAP-DUP-2" },
      ],
      allowSynthetic: true,
    }).reason,
    "ambiguous_mapping",
  );

  // 7) Outcome classification distinguishes corrected-after-first-miss vs unresolved vs lost
  assert.equal(classifyAttemptOutcome("40", "40", "40"), "correct_first_and_final");
  assert.equal(classifyAttemptOutcome("30", "40", "40"), "corrected_after_first_miss");
  assert.equal(classifyAttemptOutcome("40", "30", "40"), "changed_to_incorrect");
  assert.equal(classifyAttemptOutcome("30", "35", "40"), "unresolved_incorrect");

  // Forged slot-5 Lap with first !== final is rejected by validateLap.
  const forged = clone(missedLap);
  forged.lines[4].final = "40";
  assert.equal(
    checkRatesEligibility({
      lap: forged,
      lapOwner: "guest",
      currentOwner: "guest",
      mappings: SYNTHETIC_RATES_MAPPINGS,
      allowSynthetic: true,
    }).reason,
    "invalid_or_incomplete_lap",
  );
});

test("Pre-answer views and accessible labels never expose answers or expected guess direction", () => {
  let s = mustOk(createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST }));

  // Guess stage: no "40", no "smaller", no "scale_down", no solution
  const vGuess = deriveRatesView(s, T_DEC31_2355_IST);
  assert.equal(vGuess.stage, "guess");
  assert.equal(vGuess.solution, null);
  assert.equal(vGuess.visual, null);
  assert.deepEqual(
    vGuess.guessOptions?.map((o) => o.id),
    ["smaller", "equal", "larger", "unsure"],
  );
  assert.doesNotMatch(JSON.stringify(vGuess), /\b40\b|scale_down|expectedGuess/);

  // Coach stage with 0, 1, 2 hints: answer 40 never exposed before reveal/answer
  s = mustOk(advanceRatesSession(s, { type: "declare_guess", value: "unsure", atMs: T_DEC31_2355_IST + 1000 }));
  for (let h = 0; h <= 2; h++) {
    const vCoach = deriveRatesView(s, T_DEC31_2355_IST + 2000 + h * 1000);
    assert.equal(vCoach.solution, null);
    assert.equal(vCoach.visual?.totalBlocks, 6);
    assert.equal(vCoach.visual?.hourBlocks, 4);
    assert.equal(vCoach.visual?.blockMinutes, 15);
    assert.equal(vCoach.visual?.blocks.every((b) => b.value === (h === 2 ? 10 : null)), true);
    assert.doesNotMatch(JSON.stringify(vCoach), /\b40\b|scale_down|expectedGuess/);
    if (h < 2) {
      s = mustOk(advanceRatesSession(s, { type: "hint", atMs: T_DEC31_2355_IST + 3000 + h * 1000 }));
    }
  }
  assert.equal(deriveRatesView(s, T_DEC31_2355_IST + 6000).canStartReview, false);

  // Wrong answer without reveal still hides 40 so learner can retry honestly
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "45", atMs: T_DEC31_2355_IST + 10000 }));
  const vCoachWrong = deriveRatesView(s, T_DEC31_2355_IST + 10000);
  assert.equal(vCoachWrong.solution, null);
  assert.equal(vCoachWrong.visual, null);
  assert.doesNotMatch(JSON.stringify(vCoachWrong), /\b40\b/);

  // Move to application (18 litres in 40 minutes -> 27): hints 0, 1, 2 never leak 27 or 9
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T_DEC31_2355_IST + 11000 }));
  for (let h = 0; h <= 2; h++) {
    const vApp = deriveRatesView(s, T_DEC31_2355_IST + 12000 + h * 1000);
    assert.equal(vApp.solution, null);
    assert.doesNotMatch(JSON.stringify(vApp), /\b27\b|\b9\b|scale_up|expectedGuess/);
    if (h === 2) assert.equal(vApp.visual?.blocks.every((b) => b.value === null), true);
    if (h < 2) s = mustOk(advanceRatesSession(s, { type: "hint", atMs: T_DEC31_2355_IST + 13000 + h * 1000 }));
  }

  // Answer application and advance to next IST calendar day for review (42 trays in 70 min -> 36)
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "27", atMs: T_DEC31_2355_IST + 20000 }));
  const vAppSolved = deriveRatesView(s, T_DEC31_2355_IST + 20000);
  assert.equal(vAppSolved.problem?.inputUnit, "litres");
  assert.equal(vAppSolved.problem?.answerKind, "amount");
  // Scale-up visual has full target row: 2 observed + 1 projected = 3 blocks
  assert.equal(vAppSolved.visual?.totalBlocks, 2);
  assert.equal(vAppSolved.visual?.hourBlocks, 3);
  assert.equal(vAppSolved.visual?.displayBlocks, 3);
  assert.equal(vAppSolved.visual?.observedBlocks, 2);
  assert.equal(vAppSolved.visual?.projectedBlocks, 1);
  assert.equal(vAppSolved.visual?.excessBlocks, 0);
  assert.deepEqual(
    vAppSolved.visual?.blocks.map((b) => b.role),
    ["observed", "observed", "projected"],
  );
  assert.match(vAppSolved.visual?.blocks[2].ariaLabel ?? "", /projected/i);
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T_DEC31_2355_IST + 21000 }));
  assert.equal(deriveRatesView(s, T_JAN01_0000_IST).canStartReview, true);
  assert.equal(deriveRatesView(mustOk(advanceRatesSession(s, { type: "pause", atMs: T_DEC31_2355_IST + 22000 })), T_JAN01_0000_IST).canStartReview, false);
  s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: T_JAN01_0000_IST }));
  // Once review is active, canStartReview MUST be false
  assert.equal(deriveRatesView(s, T_JAN01_0000_IST).canStartReview, false);
  assert.equal(deriveRatesView(s, T_JAN01_0000_IST).availableActions.includes("start_review"), false);
  for (let h = 0; h <= 2; h++) {
    const vRev = deriveRatesView(s, T_JAN01_0000_IST + h * 1000);
    assert.equal(vRev.solution, null);
    assert.doesNotMatch(JSON.stringify(vRev), /\b36\b|\b6\s+trays\b|scale_down|expectedGuess/);
    if (h === 2) {
      assert.equal(vRev.visual?.blocks.every((b) => b.value === null), true);
      assert.deepEqual(
        vRev.visual?.blocks.map((b) => b.role),
        ["observed", "observed", "observed", "observed", "observed", "observed", "excess"],
      );
    }
    if (h < 2) s = mustOk(advanceRatesSession(s, { type: "hint", atMs: T_JAN01_0000_IST + 1000 + h * 1000 }));
  }
});

test("Full journey preserves first-attempt evidence across reveal, retry, pause/resume at every stage, and excludes non-independent attempts", () => {
  const missedLap = completeLap(packet1, packet1.cards.map((c, i) => (i === 4 ? "55" : c.key)));
  const elig = checkRatesEligibility({
    lap: missedLap,
    lapOwner: "guest",
    currentOwner: "guest",
    mappings: SYNTHETIC_RATES_MAPPINGS,
    allowSynthetic: true,
  });
  let s = mustOk(
    createRatesSession({
      owner: "guest",
      atMs: T_DEC31_2355_IST,
      source: elig.source,
      allowSynthetic: true,
    }),
  );

  const checkPauseResume = (session, atMs) => {
    const stageBefore = session.stage;
    const paused = mustOk(advanceRatesSession(session, { type: "pause", atMs }));
    assert.equal(paused.paused, true);
    assert.equal(paused.resumeStage, stageBefore);
    // Reject actions while paused
    assert.equal(
      advanceRatesSession(paused, { type: "continue", atMs: atMs + 1 }).code,
      "session_paused",
    );
    assert.equal(
      advanceRatesSession(paused, { type: "pause", atMs: atMs + 1 }).code,
      "duplicate_action",
    );
    const roundTripped = mustOk(resumeRatesSession(clone(paused)));
    assert.deepEqual(roundTripped, paused);
    const resumed = mustOk(advanceRatesSession(roundTripped, { type: "resume", atMs: atMs + 2 }));
    assert.equal(resumed.paused, false);
    assert.equal(resumed.stage, stageBefore);
    assert.equal(
      advanceRatesSession(resumed, { type: "resume", atMs: atMs + 3 }).code,
      "not_paused",
    );
    return resumed;
  };

  // Stage 1: guess
  s = checkPauseResume(s, T_DEC31_2355_IST + 10);
  s = mustOk(advanceRatesSession(s, { type: "declare_guess", value: "smaller", atMs: T_DEC31_2355_IST + 20, actionId: "g1" }));
  assert.equal(advanceRatesSession(s, { type: "declare_guess", value: "larger", atMs: T_DEC31_2355_IST + 21 }).code, "wrong_stage");
  assert.equal(advanceRatesSession(s, { type: "pause", atMs: T_DEC31_2355_IST + 21, actionId: "g1" }).code, "duplicate_action");

  // Stage 2: coach (reuses SIM-Q-AE, so repeatItem is true even without hints)
  s = checkPauseResume(s, T_DEC31_2355_IST + 30);
  s = mustOk(advanceRatesSession(s, { type: "hint", atMs: T_DEC31_2355_IST + 40 }));
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "000050", atMs: T_DEC31_2355_IST + 50 }));
  assert.equal(s.coach.firstAttempt?.submitted, "50");
  assert.equal(s.coach.firstAttempt?.correct, false);
  assert.equal(s.coach.firstAttempt?.repeatItem, true);
  assert.equal(s.coach.firstAttempt?.assisted, true);
  assert.equal(s.coach.firstAttempt?.revealedBeforeAnswer, false);
  assert.equal(s.coach.firstAttempt?.independentSuccess, false);

  // Stage 3: coach_feedback — reveal + retry MUST NOT rewrite firstAttempt
  s = checkPauseResume(s, T_DEC31_2355_IST + 60);
  const firstCoachSnapshot = clone(s.coach.firstAttempt);
  s = mustOk(advanceRatesSession(s, { type: "reveal", atMs: T_DEC31_2355_IST + 70 }));
  assert.equal(advanceRatesSession(s, { type: "reveal", atMs: T_DEC31_2355_IST + 71 }).code, "already_revealed");
  s = mustOk(advanceRatesSession(s, { type: "retry", value: "40", atMs: T_DEC31_2355_IST + 80 }));
  assert.equal(advanceRatesSession(s, { type: "retry", value: "40", atMs: T_DEC31_2355_IST + 81 }).code, "duplicate_retry");
  assert.deepEqual(s.coach.firstAttempt, firstCoachSnapshot);
  assert.equal(s.coach.retry?.correct, true);
  assert.equal(s.coach.retry?.afterSolution, true);
  assert.match(deriveRatesView(s, T_DEC31_2355_IST + 80).solution?.alternativeText ?? "", /60 ÷ 1\.5 = 40/);

  // Stage 4: application (independent fresh solve of 18 L in 40 min -> 27)
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T_DEC31_2355_IST + 90 }));
  s = checkPauseResume(s, T_DEC31_2355_IST + 100);
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "27", atMs: T_DEC31_2355_IST + 110 }));
  assert.equal(s.application.firstAttempt?.independentSuccess, true);
  assert.equal(advanceRatesSession(s, { type: "retry", value: "27", atMs: T_DEC31_2355_IST + 115 }).code, "retry_unavailable");

  // Stage 5: application_feedback
  s = checkPauseResume(s, T_DEC31_2355_IST + 120);
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T_DEC31_2355_IST + 130 }));

  // Stage 6: summary — completed 2026-12-31 23:55 IST; due 2027-01-01 IST
  s = checkPauseResume(s, T_DEC31_2355_IST + 140);
  assert.equal(s.dueDay, dayIndex("2027-01-01"));
  assert.equal(advanceRatesSession(s, { type: "start_review", atMs: T_DEC31_2359_IST }).code, "review_not_due");
  const evBeforeMidnight = deriveRatesEvidence(s, T_DEC31_2359_IST);
  assert.equal(evBeforeMidnight.recall.calendarDayReady, false);
  assert.equal(evBeforeMidnight.recall.twentyFourHoursElapsed, false);
  assert.equal(evBeforeMidnight.status, "insufficient_evidence");
  assert.equal(evBeforeMidnight.totals.independentAttempts, 1);
  assert.equal(evBeforeMidnight.totals.independentSuccesses, 1);
  assert.equal(evBeforeMidnight.totals.excludedAttempts, 1);

  // At 2027-01-01 00:00 IST (only 5 min later!), IST calendar day IS ready, 24h is FALSE.
  const evAtMidnight = deriveRatesEvidence(s, T_JAN01_0000_IST);
  assert.equal(evAtMidnight.recall.calendarDayReady, true);
  assert.equal(evAtMidnight.recall.twentyFourHoursElapsed, false);
  assert.equal(evAtMidnight.recall.reviewDuePolicy, "ist_calendar_day");

  // Stage 7: review 1 (42 trays in 70 min -> 36) — declared guess must NOT count as independent
  s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: T_JAN01_0000_IST }));
  s = checkPauseResume(s, T_JAN01_0000_IST + 10);
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "36", guess: true, atMs: T_JAN01_0000_IST + 20 }));
  assert.equal(s.reviews[0].firstAttempt?.declaredGuess, true);
  assert.equal(s.reviews[0].firstAttempt?.independentEligible, false);
  assert.equal(s.reviews[0].firstAttempt?.independentSuccess, false);
  assert.equal(s.streak, 0);
  assert.equal(s.dueDay, dayIndex("2027-01-02"));
  // Stage 8: review_feedback
  s = checkPauseResume(s, T_JAN01_0000_IST + 30);
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: T_JAN01_0000_IST + 40 }));

  // Verify 24h flag is true by next evening; review 2 with reveal before answer is excluded
  const tJan02 = Date.parse("2027-01-02T12:00:00Z");
  assert.equal(deriveRatesEvidence(s, tJan02).recall.twentyFourHoursElapsed, true);
  s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: tJan02 }));
  s = mustOk(advanceRatesSession(s, { type: "reveal", atMs: tJan02 + 10 }));
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "28", atMs: tJan02 + 20 }));
  assert.equal(s.reviews[1].firstAttempt?.revealedBeforeAnswer, true);
  assert.equal(s.reviews[1].firstAttempt?.independentSuccess, false);
  assert.equal(s.streak, 0);
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: tJan02 + 30 }));
  assert.equal(deriveRatesEvidence(s, tJan02 + 40).status, "insufficient_evidence");
  assert.equal(deriveRatesEvidence(s, tJan02 + 40).recall.independentAttempts, 0);

  // Two independent delayed reviews spaced by IST schedule (1d -> 3d -> 7d)
  const tJan03 = Date.parse("2027-01-03T12:00:00Z");
  s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: tJan03 }));
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "36", atMs: tJan03 + 10 }));
  assert.equal(s.streak, 1);
  assert.equal(s.dueDay, dayIndex(ist(tJan03 + 10)) + 3);
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: tJan03 + 20 }));
  assert.equal(deriveRatesEvidence(s, tJan03 + 30).status, "insufficient_evidence");

  // Premature review before 3-day gap fails closed
  assert.equal(advanceRatesSession(s, { type: "start_review", atMs: T_JAN04_1200_IST }).code, "review_not_due");
  const tJan06 = Date.parse("2027-01-06T12:00:00Z");
  s = mustOk(advanceRatesSession(s, { type: "start_review", atMs: tJan06 }));
  s = mustOk(advanceRatesSession(s, { type: "submit_answer", value: "42", atMs: tJan06 + 10 }));
  assert.equal(s.streak, 2);
  assert.equal(s.dueDay, dayIndex(ist(tJan06 + 10)) + 7);
  s = mustOk(advanceRatesSession(s, { type: "continue", atMs: tJan06 + 20 }));
  const evFinal = deriveRatesEvidence(s, T_JAN11_1200_IST);
  assert.equal(evFinal.status, "emerging_recall");
  assert.equal(evFinal.recall.independentAttempts, 2);
  assert.equal(evFinal.recall.independentSuccesses, 2);
  assert.equal(evFinal.promotion, false);
  assert.equal(evFinal.assessment, false);
  assert.equal(evFinal.coach.countedAsIndependent, false);
});

test("Rejects invalid values, contradictory history, stale seq, backdating, replay and exhausted variants", () => {
  const s0 = mustOk(createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST }));
  const s1 = mustOk(advanceRatesSession(s0, { type: "declare_guess", value: "unsure", atMs: T_DEC31_2355_IST + 1, expectedSeq: 0 }));

  // Stale expectedSeq & duplicate replay
  assert.equal(advanceRatesSession(s1, { type: "hint", atMs: T_DEC31_2355_IST + 2, expectedSeq: 0 }).code, "stale_action_seq");
  assert.equal(advanceRatesSession(s1, { type: "hint", atMs: T_DEC31_2355_IST - 1 }).code, "clock_backdated");
  for (const bad of ["", "-4", "40.5", "1e2", " 40", "40 ", "1000000", "abc", 40, null]) {
    assert.equal(advanceRatesSession(s1, { type: "submit_answer", value: bad, atMs: T_DEC31_2355_IST + 2 }).code, "invalid_answer");
  }
  assert.equal(advanceRatesSession(s0, { type: "declare_guess", value: "maybe", atMs: T_DEC31_2355_IST + 2 }).code, "invalid_guess");

  // Extra fields (emails, reflections, notes, mastery) and forged invariants rejected by resumeRatesSession
  const sApp = mustOk(
    advanceRatesSession(
      mustOk(
        advanceRatesSession(
          mustOk(advanceRatesSession(s1, { type: "submit_answer", value: "12", atMs: T_DEC31_2355_IST + 10 })),
          { type: "continue", atMs: T_DEC31_2355_IST + 20 },
        ),
      ),
      { type: "submit_answer", value: "27", atMs: T_DEC31_2355_IST + 30 },
    ),
  );
  const forgedEmail = { ...clone(sApp), email: "user@example.invalid" };
  assert.equal(resumeRatesSession(forgedEmail).code, "invalid_session");
  const forgedNote = { ...clone(sApp), reflection: "private note" };
  assert.equal(resumeRatesSession(forgedNote).code, "invalid_session");
  const forgedVersion = { ...clone(sApp), version: 2 };
  assert.equal(resumeRatesSession(forgedVersion).code, "unsupported_version");
  const forgedCoachCorrect = clone(sApp);
  forgedCoachCorrect.coach.firstAttempt.correct = true;
  assert.equal(resumeRatesSession(forgedCoachCorrect).code, "invalid_session");
  const forgedResume = clone(sApp);
  forgedResume.resumeStage = "guess";
  assert.equal(resumeRatesSession(forgedResume).code, "invalid_session");

  // Premature review injected in saved state rejected
  const sSummary = mustOk(advanceRatesSession(sApp, { type: "continue", atMs: T_DEC31_2355_IST + 40 }));
  const forgedPremature = clone(sSummary);
  forgedPremature.stage = "review";
  forgedPremature.resumeStage = "review";
  forgedPremature.reviews.push({
    itemId: SYNTHETIC_REVIEW_PROBLEMS[0].id,
    openedDay: sSummary.completedDay,
    openedAtMs: T_DEC31_2355_IST + 50,
    hintsUsed: 0,
    revealed: false,
    firstAttempt: null,
    retry: null,
  });
  forgedPremature.lastAtMs = T_DEC31_2355_IST + 50;
  forgedPremature.lastDay = sSummary.completedDay;
  assert.equal(resumeRatesSession(forgedPremature).code, "review_not_due");

  // Exhaust all 6 fresh review variants -> never recycles an item
  let run = sSummary;
  let t = T_JAN01_2355_IST;
  const answers = ["36", "28", "36", "42", "42", "52"];
  for (let i = 0; i < SYNTHETIC_REVIEW_PROBLEMS.length; i++) {
    run = mustOk(advanceRatesSession(run, { type: "start_review", atMs: t }));
    run = mustOk(advanceRatesSession(run, { type: "submit_answer", value: answers[i], atMs: t + 10 }));
    run = mustOk(advanceRatesSession(run, { type: "continue", atMs: t + 20 }));
    t = (run.dueDay + 1) * 86400000;
  }
  assert.equal(advanceRatesSession(run, { type: "start_review", atMs: t }).code, "no_fresh_review_variant");
  assert.equal(deriveRatesView(run, t).freshReviewsRemaining, 0);
  assert.equal(deriveRatesView(run, t).canStartReview, false);

  // Status transitions: not_started -> in_progress -> insufficient_evidence -> needs_practice
  assert.equal(deriveRatesEvidence(s0, T_DEC31_2355_IST).status, "not_started");
  assert.equal(deriveRatesEvidence(s1, T_DEC31_2355_IST + 1).status, "in_progress");
  let missedRev = sSummary;
  let mt = T_JAN01_2355_IST;
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "start_review", atMs: mt }));
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "submit_answer", value: "36", atMs: mt + 10 }));
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "continue", atMs: mt + 20 }));
  mt = (missedRev.dueDay + 1) * 86400000;
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "start_review", atMs: mt }));
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "submit_answer", value: "99", atMs: mt + 10 }));
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "retry", value: "28", atMs: mt + 20 }));
  assert.equal(missedRev.reviews[1].firstAttempt?.correct, false);
  assert.equal(missedRev.reviews[1].retry?.correct, true);
  missedRev = mustOk(advanceRatesSession(missedRev, { type: "continue", atMs: mt + 30 }));
  const evNeed = deriveRatesEvidence(missedRev, mt + 40);
  assert.equal(evNeed.status, "needs_practice");
  assert.equal(evNeed.recall.independentAttempts, 2);
  assert.equal(evNeed.recall.independentSuccesses, 1);
  assert.equal(evNeed.recall.retryCorrectedCount, 1);
  assert.equal(evNeed.recall.streak, 0);

  // Source mismatch rejected on creation
  const missedLap = completeLap(packet1, packet1.cards.map((c, i) => (i === 4 ? "99" : c.key)));
  const elig = checkRatesEligibility({
    lap: missedLap,
    lapOwner: "account:one",
    currentOwner: "account:one",
    mappings: SYNTHETIC_RATES_MAPPINGS,
    allowSynthetic: true,
  });
  assert.equal(
    createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST, source: elig.source, allowSynthetic: true }).code,
    "invalid_source",
  );
  assert.equal(
    createRatesSession({ owner: "account:one", atMs: T_DEC31_2355_IST, source: elig.source }).code,
    "invalid_source",
  );
});

test("Storage adapter isolates guest and accounts, checks revisions, rejects corrupt data, and retains both copies on tab conflict", async () => {
  assert.equal(ratesStorageKey("guest"), RATES_STORAGE_PREFIX + "guest");
  assert.equal(ratesStorageKey("account:u1"), RATES_STORAGE_PREFIX + "account:u1");
  assert.notEqual(ratesStorageKey("guest"), ratesStorageKey("account:u1"));
  assert.notEqual(ratesStorageKey("account:u1"), ratesStorageKey("account:u2"));
  for (const badOwner of ["", " ", "__proto__", "constructor", "rates-v1:guest", "account:a:b"]) {
    assert.throws(() => ratesStorageKey(badOwner));
  }

  const db = makeFakeIndexedDB();
  const guestStore = new RatesStore();
  const acctStore = new RatesStore();
  await guestStore.open(db, "guest");
  await acctStore.open(db, "account:u1");

  const guestSession = mustOk(createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST }));
  const acctSession = mustOk(createRatesSession({ owner: "account:u1", atMs: T_DEC31_2355_IST }));

  const gSaved = await guestStore.save(guestSession);
  assert.equal(gSaved.revision, 1);
  // Account cannot save guest's session
  await assert.rejects(() => acctStore.save(guestSession), RatesConflictError);
  await acctStore.open(db, "account:u1");
  const aSaved = await acctStore.save(acctSession);
  assert.equal(aSaved.revision, 1);
  assert.equal(db.raw.get("rates-v1:guest").session.source.owner, "guest");
  assert.equal(db.raw.get("rates-v1:account:u1").session.source.owner, "account:u1");

  // Competing tabs on guest
  const tab1 = new RatesStore();
  const tab2 = new RatesStore();
  await tab1.open(db, "guest");
  await tab2.open(db, "guest");

  const tab1Next = mustOk(advanceRatesSession(tab1.session, { type: "declare_guess", value: "smaller", atMs: T_DEC31_2355_IST + 100 }));
  const tab2Next = mustOk(advanceRatesSession(tab2.session, { type: "declare_guess", value: "unsure", atMs: T_DEC31_2355_IST + 200 }));

  const won = await tab2.save(tab2Next);
  assert.equal(won.revision, 2);

  let caught = null;
  try {
    await tab1.save(tab1Next);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof RatesConflictError);
  assert.equal(caught.detail.reason, "stale");
  assert.equal(caught.detail.storedRevision, 2);
  assert.equal(caught.detail.local?.declaredGuess, "smaller");
  assert.equal(caught.detail.stored?.declaredGuess, "unsure");
  assert.equal(tab1.locked, true);
  // DB copy was not overwritten and both copies remain accessible.
  assert.equal(db.raw.get("rates-v1:guest").session.declaredGuess, "unsure");
  assert.equal(tab1.conflictCopies()?.local?.declaredGuess, "smaller");
  assert.equal(tab1.conflictCopies()?.stored?.declaredGuess, "unsure");
  // Further blind writes from locked tab are rejected.
  await assert.rejects(() => tab1.save(tab1Next, 2), RatesConflictError);
  // Read-only peek still reveals the winning remote copy without mutating locked tab.
  const latest = await tab1.readLatest();
  assert.equal(latest.revision, 2);
  assert.equal(latest.session?.declaredGuess, "unsure");
  assert.equal(tab1.locked, true);

  // In-memory fallback (no IndexedDB) isolates state and detects stale revision.
  const mem = new RatesStore();
  await mem.open(undefined, "guest");
  assert.equal(mem.local, true);
  assert.equal((await mem.save(guestSession)).revision, 1);
  await assert.rejects(() => mem.save(guestSession, 0), RatesConflictError);
  assert.equal(mem.locked, true);

  // Corrupt DB payload is rejected without overwriting or deleting stored bytes.
  const corruptValue = { schema: RATES_STORE_SCHEMA, owner: "guest", revision: 9, session: { broken: true } };
  db.raw.set("rates-v1:corrupt-test", corruptValue);
  const corruptStore = new RatesStore();
  await assert.rejects(() => corruptStore.open(db, "corrupt-test"), RatesConflictError);
  assert.equal(corruptStore.locked, true);
  assert.deepEqual(db.raw.get("rates-v1:corrupt-test"), corruptValue);

  // Record copied across owners fails closed on open.
  db.raw.set("rates-v1:account:other", db.raw.get("rates-v1:account:u1"));
  const stolenStore = new RatesStore();
  let mismatch = null;
  try {
    await stolenStore.open(db, "account:other");
  } catch (err) {
    mismatch = err;
  }
  assert.ok(mismatch instanceof RatesConflictError);
  assert.equal(mismatch.detail.reason, "owner_mismatch");
  assert.equal(stolenStore.locked, true);
});

test("Dept B regressions: standalone coach never gets independent credit, all scale-up/down visuals match full target axis, repeats and unknown exposure are excluded, and legacy records migrate safely", async () => {
  // 1) Clean standalone coach attempt NEVER gets independent credit anywhere
  let clean = mustOk(createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST, sessionId: "session-clean-01" }));
  clean = mustOk(advanceRatesSession(clean, { type: "declare_guess", value: "smaller", atMs: T_DEC31_2355_IST + 10 }));
  assert.equal(deriveRatesView(clean, T_DEC31_2355_IST + 10).problem?.inputUnit, "km/h");
  assert.equal(deriveRatesView(clean, T_DEC31_2355_IST + 10).problem?.answerKind, "rate");
  clean = mustOk(advanceRatesSession(clean, { type: "submit_answer", value: "40", atMs: T_DEC31_2355_IST + 20 }));
  assert.equal(clean.coach.firstAttempt?.correct, true);
  assert.equal(clean.coach.firstAttempt?.independentEligible, false);
  assert.equal(clean.coach.firstAttempt?.independentSuccess, false);
  assert.equal(deriveRatesEvidence(clean, T_DEC31_2355_IST + 20).coach.countedAsIndependent, false);
  assert.equal(deriveRatesEvidence(clean, T_DEC31_2355_IST + 20).totals.independentSuccesses, 0);

  // 2) Scale-up visuals for APP-1 (2+1=3), REV-2 (3+1=4), REV-4 (1+2=3), REV-6 (1+1=2)
  //    and scale-down visuals for COACH-1 (4+2=6), REV-1 (6+1=7), REV-3 (4+1=5), REV-5 (3+1=4)
  clean = mustOk(advanceRatesSession(clean, { type: "continue", atMs: T_DEC31_2355_IST + 30 }));
  clean = mustOk(advanceRatesSession(clean, { type: "submit_answer", value: "27", atMs: T_DEC31_2355_IST + 40 }));
  const vApp = deriveRatesView(clean, T_DEC31_2355_IST + 40);
  assert.deepEqual(
    [vApp.visual?.observedBlocks, vApp.visual?.projectedBlocks, vApp.visual?.excessBlocks, vApp.visual?.displayBlocks, vApp.visual?.blocks.length],
    [2, 1, 0, 3, 3],
  );
  clean = mustOk(advanceRatesSession(clean, { type: "continue", atMs: T_DEC31_2355_IST + 50 }));
  const expectedVisuals = [
    ["36", 7, 0, 1, 7],
    ["28", 3, 1, 0, 4],
    ["36", 5, 0, 1, 5],
    ["42", 1, 2, 0, 3],
    ["42", 4, 0, 1, 4],
    ["52", 1, 1, 0, 2],
  ];
  let rt = T_JAN01_2355_IST;
  let rRun = clean;
  for (const [ans, obs, proj, exc, disp] of expectedVisuals) {
    rRun = mustOk(advanceRatesSession(rRun, { type: "start_review", atMs: rt }));
    assert.equal(deriveRatesView(rRun, rt).canStartReview, false);
    rRun = mustOk(advanceRatesSession(rRun, { type: "submit_answer", value: ans, atMs: rt + 10 }));
    const vr = deriveRatesView(rRun, rt + 10);
    assert.equal(vr.canStartReview, false);
    assert.deepEqual(
      [vr.visual?.observedBlocks, vr.visual?.projectedBlocks, vr.visual?.excessBlocks, vr.visual?.displayBlocks, vr.visual?.blocks.length],
      [obs, proj, exc, disp, disp],
    );
    assert.equal(vr.visual?.blocks.filter((b) => b.role === "projected").length, proj);
    assert.equal(vr.visual?.blocks.filter((b) => b.role === "excess").length, exc);
    rRun = mustOk(advanceRatesSession(rRun, { type: "continue", atMs: rt + 20 }));
    rt = (rRun.dueDay + 1) * 86400000;
  }

  // 3) Owner-specific exposure history persists across restarts & second standalone sessions
  const db = makeFakeIndexedDB();
  const s1Store = new RatesStore();
  await s1Store.open(db, "guest");
  let first = mustOk(s1Store.createSession({ atMs: T_DEC31_2355_IST, sessionId: "session-first-01" }));
  first = mustOk(advanceRatesSession(first, { type: "declare_guess", value: "unsure", atMs: T_DEC31_2355_IST + 10 }));
  first = mustOk(advanceRatesSession(first, { type: "submit_answer", value: "40", atMs: T_DEC31_2355_IST + 20 }));
  first = mustOk(advanceRatesSession(first, { type: "continue", atMs: T_DEC31_2355_IST + 30 }));
  first = mustOk(advanceRatesSession(first, { type: "submit_answer", value: "27", atMs: T_DEC31_2355_IST + 40 }));
  assert.equal(first.application.firstAttempt?.independentSuccess, true);
  assert.equal(first.application.firstAttempt?.exposureStatus, "fresh");
  await s1Store.save(first);

  // Restart with a fresh RatesStore instance for the SAME owner
  const s2Store = new RatesStore();
  await s2Store.open(db, "guest");
  assert.ok(s2Store.exposureSnapshot().itemIds.includes(SYNTHETIC_APPLICATION_PROBLEM.id));

  // Attempting to smuggle a second session claiming fresh exposure MUST fail closed
  const smuggled = mustOk(createRatesSession({ owner: "guest", atMs: T_JAN01_2355_IST, sessionId: "session-smuggled-02" }));
  let expErr = null;
  try {
    await s2Store.save(smuggled);
  } catch (e) {
    expErr = e;
  }
  assert.ok(expErr instanceof RatesConflictError);
  assert.equal(expErr.detail.reason, "exposure_conflict");

  // Tampering a completed attempt in the same session MUST fail closed (history_conflict)
  await s2Store.open(db, "guest");
  const tamperedSame = clone(first);
  tamperedSame.application.firstAttempt.submitted = "99";
  tamperedSame.application.firstAttempt.correct = false;
  tamperedSame.application.firstAttempt.independentSuccess = false;
  let histErr = null;
  try {
    await s2Store.save(tamperedSame);
  } catch (e) {
    histErr = e;
  }
  assert.ok(histErr instanceof RatesConflictError);
  assert.equal(histErr.detail.reason, "history_conflict");

  // Even when stored session is null, a persisted exposureLedger still blocks fake freshness
  db.raw.set("rates-v1:ledger-only", {
    schema: RATES_STORE_SCHEMA,
    owner: "ledger-only",
    revision: 2,
    session: null,
    exposureKnown: true,
    exposureLedger: [SYNTHETIC_APPLICATION_PROBLEM.id],
  });
  const ledgerOnlyStore = new RatesStore();
  await ledgerOnlyStore.open(db, "ledger-only");
  const fakeFresh = mustOk(createRatesSession({ owner: "ledger-only", atMs: T_JAN01_2355_IST, sessionId: "session-ledgeronly-01" }));
  await assert.rejects(
    () => ledgerOnlyStore.save(fakeFresh),
    (e) => e instanceof RatesConflictError && e.detail.reason === "exposure_conflict",
  );

  // Reopen properly and create a second session seeded with the owner's exposure ledger
  await s2Store.open(db, "guest");
  let second = mustOk(s2Store.createSession({ atMs: T_JAN01_2355_IST, sessionId: "session-second-02" }));
  second = mustOk(advanceRatesSession(second, { type: "declare_guess", value: "unsure", atMs: T_JAN01_2355_IST + 10 }));
  second = mustOk(advanceRatesSession(second, { type: "submit_answer", value: "40", atMs: T_JAN01_2355_IST + 20 }));
  second = mustOk(advanceRatesSession(second, { type: "continue", atMs: T_JAN01_2355_IST + 30 }));
  second = mustOk(advanceRatesSession(second, { type: "submit_answer", value: "27", atMs: T_JAN01_2355_IST + 40 }));
  assert.equal(second.application.firstAttempt?.correct, true);
  assert.equal(second.application.firstAttempt?.repeatItem, true);
  assert.equal(second.application.firstAttempt?.exposureStatus, "repeat");
  assert.equal(second.application.firstAttempt?.independentEligible, false);
  assert.equal(second.application.firstAttempt?.independentSuccess, false);

  // Separate owner account:other has NO exposure leakage from guest
  const otherStore = new RatesStore();
  await otherStore.open(db, "account:other");
  assert.deepEqual(otherStore.exposureSnapshot().itemIds, []);

  // 4) Unknown exposure excludes attempts from independent evidence
  let unk = mustOk(
    createRatesSession({
      owner: "guest",
      atMs: T_DEC31_2355_IST,
      sessionId: "session-unknown-01",
      priorExposure: { status: "unknown" },
    }),
  );
  unk = mustOk(advanceRatesSession(unk, { type: "declare_guess", value: "smaller", atMs: T_DEC31_2355_IST + 10 }));
  unk = mustOk(advanceRatesSession(unk, { type: "submit_answer", value: "40", atMs: T_DEC31_2355_IST + 20 }));
  unk = mustOk(advanceRatesSession(unk, { type: "continue", atMs: T_DEC31_2355_IST + 30 }));
  unk = mustOk(advanceRatesSession(unk, { type: "submit_answer", value: "27", atMs: T_DEC31_2355_IST + 40 }));
  assert.equal(unk.application.firstAttempt?.exposureStatus, "unknown");
  assert.equal(unk.application.firstAttempt?.independentEligible, false);
  assert.equal(unk.application.firstAttempt?.independentSuccess, false);
  unk = mustOk(advanceRatesSession(unk, { type: "continue", atMs: T_DEC31_2355_IST + 50 }));
  const unkView = deriveRatesView(unk, T_JAN01_2355_IST);
  assert.equal(unkView.freshReviewsRemaining, 0);
  assert.equal(unkView.canStartReview, false);
  assert.equal(unkView.reviewAvailability, "unknown_exposure");
  assert.equal(unkView.canStartPracticeReview, true);
  assert.equal(advanceRatesSession(unk, { type: "start_review", atMs: T_JAN01_2355_IST }).code, "no_fresh_review_variant");
  unk = mustOk(advanceRatesSession(unk, { type: "start_practice_review", atMs: T_JAN01_2355_IST }));
  assert.match(deriveRatesView(unk, T_JAN01_2355_IST).accessibleLabel, /unknown/i);
  unk = mustOk(advanceRatesSession(unk, { type: "submit_answer", value: "36", atMs: T_JAN01_2355_IST + 10 }));
  const unkEv = deriveRatesEvidence(unk, T_JAN01_2355_IST + 20);
  assert.equal(unkEv.recall.unknownExposureAttempts, 1);
  assert.equal(unkEv.totals.independentAttempts, 0);
  assert.equal(unkEv.totals.independentSuccesses, 0);

  // 5) Legacy 25ba44c/dfea0b0 session and store record upgrade safely with unknown exposure
  const legacySession = clone(first);
  delete legacySession.sessionId;
  delete legacySession.exposure;
  delete legacySession.coach.firstAttempt.exposureStatus;
  delete legacySession.application.firstAttempt.exposureStatus;
  const legacyRes = mustOk(resumeRatesSession(legacySession));
  assert.equal(legacyRes.exposure.status, "unknown");
  assert.equal(legacyRes.application.firstAttempt?.submitted, "27");
  assert.equal(legacyRes.application.firstAttempt?.exposureStatus, "unknown");
  assert.equal(legacyRes.application.firstAttempt?.independentSuccess, false);

  db.raw.set("rates-v1:legacy-user", {
    schema: RATES_STORE_SCHEMA,
    owner: "legacy-user",
    revision: 3,
    session: { ...legacySession, source: { kind: "standalone", owner: "legacy-user", synthetic: true } },
  });
  const legacyStore = new RatesStore();
  await legacyStore.open(db, "legacy-user");
  assert.equal(legacyStore.revision, 3);
  assert.equal(legacyStore.exposureKnown, false);
  assert.ok(legacyStore.exposureSnapshot().itemIds.includes(SYNTHETIC_APPLICATION_PROBLEM.id));
});

test("RC4.2 regressions: all 64 exposure subsets select unseen fresh variants, match remaining counts, handle unknown/exhausted/practice states, restore non-sequentially, and enforce unit contracts", async () => {
  const reviewIds = SYNTHETIC_REVIEW_PROBLEMS.map((p) => p.id);
  const answerById = Object.fromEntries(
    SYNTHETIC_REVIEW_PROBLEMS.map((p) => [p.id, String(computeRateMath(p).answer)]),
  );
  const reachSummary = (seed, at = T_DEC31_2355_IST) => {
    let x = mustOk(advanceRatesSession(seed, { type: "declare_guess", value: "unsure", atMs: at + 10 }));
    x = mustOk(advanceRatesSession(x, { type: "submit_answer", value: "40", atMs: at + 20 }));
    x = mustOk(advanceRatesSession(x, { type: "continue", atMs: at + 30 }));
    x = mustOk(advanceRatesSession(x, { type: "submit_answer", value: "27", atMs: at + 40 }));
    return mustOk(advanceRatesSession(x, { type: "continue", atMs: at + 50 }));
  };

  // 1) Exhaustive 64-mask verification (masks 0..63, explicitly including 0, 1, 62, 63)
  let freshCountOk = 0;
  let selectionOk = 0;
  let creditBlockOk = 0;
  for (let mask = 0; mask < 64; mask++) {
    const priorItemIds = reviewIds.filter((_, i) => (mask & (1 << i)) !== 0);
    const expectedFresh = reviewIds.filter((id) => !priorItemIds.includes(id));
    const seed = mustOk(
      createRatesSession({
        owner: "guest",
        atMs: T_DEC31_2355_IST,
        sessionId: `mask-check-${String(mask).padStart(2, "0")}`,
        priorExposure: { status: "known", itemIds: priorItemIds },
      }),
    );
    const summary = reachSummary(seed);
    const view = deriveRatesView(summary, T_JAN01_0000_IST);
    const ev = deriveRatesEvidence(summary, T_JAN01_0000_IST);

    if (view.freshReviewsRemaining === expectedFresh.length && ev.recall.freshVariantsRemaining === expectedFresh.length) {
      freshCountOk++;
    }
    assert.equal(view.freshReviewsRemaining, expectedFresh.length, `mask ${mask} view count`);
    assert.equal(ev.recall.freshVariantsRemaining, expectedFresh.length, `mask ${mask} evidence count`);
    assert.equal(view.canStartReview, expectedFresh.length > 0, `mask ${mask} canStartReview`);
    assert.equal(view.availableActions.includes("start_review"), view.canStartReview, `mask ${mask} action parity`);
    assert.equal(
      view.reviewAvailability,
      expectedFresh.length > 0 ? "fresh_available" : "exhausted",
      `mask ${mask} reviewAvailability`,
    );

    const started = advanceRatesSession(summary, { type: "start_review", atMs: T_JAN01_0000_IST });
    if (expectedFresh.length > 0) {
      assert.equal(started.ok, true, `mask ${mask} start_review should succeed`);
      const offeredId = deriveRatesView(started.session, T_JAN01_0000_IST).problem?.id;
      assert.equal(offeredId, expectedFresh[0], `mask ${mask} deterministic first unseen item`);
      assert.equal(priorItemIds.includes(offeredId), false, `mask ${mask} never offers prior item`);
      // Active review hides start_review and deducts the opened item from remaining fresh count
      const inRevView = deriveRatesView(started.session, T_JAN01_0000_IST);
      assert.equal(inRevView.canStartReview, false, `mask ${mask} active review blocks new start`);
      assert.equal(inRevView.freshReviewsRemaining, expectedFresh.length - 1, `mask ${mask} active review deducted`);
      assert.equal(inRevView.reviewAvailability, "in_review");
      // Restoring non-sequential active review round-trips cleanly
      assert.deepEqual(mustOk(resumeRatesSession(clone(started.session))), started.session);
      selectionOk++;
    } else {
      assert.equal(started.ok, false, `mask ${mask} start_review must reject when exhausted`);
      assert.equal(started.code, "no_fresh_review_variant");
      assert.equal(view.canStartPracticeReview, true);
      assert.equal(view.availableActions.includes("start_practice_review"), true);
      selectionOk++;
    }

    // Voluntary repeat check (for known seen items) never earns independent credit
    if (priorItemIds.length > 0 && mask === 63) {
      const prac = mustOk(advanceRatesSession(summary, { type: "start_practice_review", atMs: T_JAN01_0000_IST }));
      const pracId = prac.reviews[0].itemId;
      const ans = mustOk(advanceRatesSession(prac, { type: "submit_answer", value: answerById[pracId], atMs: T_JAN01_0000_IST + 10 }));
      assert.equal(ans.reviews[0].firstAttempt?.exposureStatus, "repeat");
      assert.equal(ans.reviews[0].firstAttempt?.repeatItem, true);
      assert.equal(ans.reviews[0].firstAttempt?.independentEligible, false);
      assert.equal(ans.reviews[0].firstAttempt?.independentSuccess, false);
      assert.match(deriveRatesView(prac, T_JAN01_0000_IST).accessibleLabel, /repeat/i);
      creditBlockOk++;
    }
  }
  assert.equal(freshCountOk, 64);
  assert.equal(selectionOk, 64);
  assert.equal(creditBlockOk, 1);

  // 2) Full cross-session non-sequential sequence: Session 1 leaves REV-1 unfinished;
  //    Session 2 sees 5 fresh (REV-2..REV-6), exhausts them, then takes REV-1 as voluntary repeat.
  const db = makeFakeIndexedDB();
  const s1Store = new RatesStore();
  await s1Store.open(db, "guest");
  let s1 = reachSummary(mustOk(s1Store.createSession({ atMs: T_DEC31_2355_IST, sessionId: "seq-s1-unfinished" })));
  s1 = mustOk(advanceRatesSession(s1, { type: "start_review", atMs: T_JAN01_0000_IST }));
  assert.equal(s1.reviews[0].itemId, "SYNTH-RATE-REV-1");
  assert.equal(s1.reviews[0].firstAttempt, null);
  await s1Store.save(s1);

  const s2Store = new RatesStore();
  await s2Store.open(db, "guest");
  let s2 = reachSummary(
    mustOk(s2Store.createSession({ atMs: T_JAN01_2355_IST, sessionId: "seq-s2-nonseq01" })),
    T_JAN01_2355_IST,
  );
  let t = (s2.dueDay + 1) * 86400000;
  const seenInS2 = [];
  for (let i = 0; i < 5; i++) {
    const v = deriveRatesView(s2, t);
    assert.equal(v.freshReviewsRemaining, 5 - i);
    assert.equal(v.canStartReview, true);
    s2 = mustOk(advanceRatesSession(s2, { type: "start_review", atMs: t }));
    const id = s2.reviews.at(-1).itemId;
    seenInS2.push(id);
    // Reject start_practice_review while fresh reviews exist
    s2 = mustOk(advanceRatesSession(s2, { type: "submit_answer", value: answerById[id], atMs: t + 10 }));
    s2 = mustOk(advanceRatesSession(s2, { type: "continue", atMs: t + 20 }));
    s2 = mustOk(resumeRatesSession(clone(s2)));
    await s2Store.save(s2);
    t = (s2.dueDay + 1) * 86400000;
  }
  assert.deepEqual(seenInS2, [
    "SYNTH-RATE-REV-2",
    "SYNTH-RATE-REV-3",
    "SYNTH-RATE-REV-4",
    "SYNTH-RATE-REV-5",
    "SYNTH-RATE-REV-6",
  ]);
  const vExhausted = deriveRatesView(s2, t);
  assert.equal(vExhausted.freshReviewsRemaining, 0);
  assert.equal(vExhausted.canStartReview, false);
  assert.equal(vExhausted.reviewAvailability, "exhausted");
  assert.equal(advanceRatesSession(s2, { type: "start_review", atMs: t }).code, "no_fresh_review_variant");
  assert.equal(vExhausted.canStartPracticeReview, true);

  // Voluntary repeat on the final unseen-in-this-session (but previously opened) REV-1
  s2 = mustOk(advanceRatesSession(s2, { type: "start_practice_review", atMs: t }));
  assert.equal(s2.reviews.at(-1).itemId, "SYNTH-RATE-REV-1");
  s2 = mustOk(advanceRatesSession(s2, { type: "submit_answer", value: answerById["SYNTH-RATE-REV-1"], atMs: t + 10 }));
  assert.equal(s2.reviews.at(-1).firstAttempt?.exposureStatus, "repeat");
  assert.equal(s2.reviews.at(-1).firstAttempt?.independentEligible, false);
  s2 = mustOk(advanceRatesSession(s2, { type: "continue", atMs: t + 20 }));
  assert.equal(deriveRatesView(s2, (s2.dueDay + 1) * 86400000).canStartPracticeReview, false);
  assert.equal(advanceRatesSession(s2, { type: "start_practice_review", atMs: (s2.dueDay + 1) * 86400000 }).code, "no_fresh_review_variant");
  await s2Store.save(s2);

  // Duplicate and unknown review IDs rejected by resumeRatesSession
  const dupRev = clone(s2);
  dupRev.reviews = [dupRev.reviews[0], clone(dupRev.reviews[0])];
  assert.equal(resumeRatesSession(dupRev).ok, false);
  const badRev = clone(s2);
  badRev.reviews = [{ ...badRev.reviews[0], itemId: "SYNTH-RATE-REV-99" }];
  assert.equal(resumeRatesSession(badRev).ok, false);

  // 3) Legacy unknown-exposure store preserves known ledger on createSession and save
  const legDb = makeFakeIndexedDB();
  const legBase = reachSummary(mustOk(createRatesSession({ owner: "leg-u", atMs: T_DEC31_2355_IST, sessionId: "leg-base-0001" })));
  const legOld = clone(legBase);
  delete legOld.sessionId;
  delete legOld.exposure;
  delete legOld.coach.firstAttempt.exposureStatus;
  delete legOld.application.firstAttempt.exposureStatus;
  legDb.raw.set("rates-v1:leg-u", {
    schema: RATES_STORE_SCHEMA,
    owner: "leg-u",
    revision: 1,
    session: legOld,
  });
  const legStore = new RatesStore();
  await legStore.open(legDb, "leg-u");
  assert.equal(legStore.exposureKnown, false);
  assert.ok(legStore.exposureSnapshot().itemIds.includes(SYNTHETIC_APPLICATION_PROBLEM.id));
  const legNext = mustOk(legStore.createSession({ atMs: T_JAN01_2355_IST, sessionId: "leg-next-0002" }));
  assert.equal(legNext.exposure.status, "unknown");
  assert.ok(legNext.exposure.priorItemIds.includes(SYNTHETIC_APPLICATION_PROBLEM.id));
  await legStore.save(legNext);
  const legSum = reachSummary(legNext, T_JAN01_2355_IST);
  const legView = deriveRatesView(legSum, T_JAN04_1200_IST);
  assert.equal(legView.freshReviewsRemaining, 0);
  assert.equal(legView.canStartReview, false);
  assert.equal(legView.reviewAvailability, "unknown_exposure");
  assert.equal(legView.canStartPracticeReview, true);
  assert.equal(advanceRatesSession(legSum, { type: "start_review", atMs: T_JAN04_1200_IST }).code, "no_fresh_review_variant");

  // Key-order invariant monotonic check in RatesStore (simulating Postgres jsonb round-trip)
  const reverseObj = (v) =>
    Array.isArray(v)
      ? v.map(reverseObj)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v).reverse().map(([k, val]) => [k, reverseObj(val)]))
        : v;
  const reorderedSum = reverseObj(legSum);
  await legStore.save(reorderedSum);

  // 4) Engine answer unit contract on all 8 problems (prompt, feedback, retry)
  let unitRun = mustOk(createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST, sessionId: "unit-check-0001" }));
  unitRun = mustOk(advanceRatesSession(unitRun, { type: "declare_guess", value: "unsure", atMs: T_DEC31_2355_IST + 10 }));
  // Coach expects rate (km/h)
  const vCoachPre = deriveRatesView(unitRun, T_DEC31_2355_IST + 10);
  assert.equal(vCoachPre.problem?.inputUnit, "km/h");
  assert.equal(vCoachPre.problem?.answerKind, "rate");
  assert.match(vCoachPre.accessibleLabel, /km\/h/);
  unitRun = mustOk(advanceRatesSession(unitRun, { type: "submit_answer", value: "40", atMs: T_DEC31_2355_IST + 20 }));
  assert.match(deriveRatesView(unitRun, T_DEC31_2355_IST + 20).plainText, /First answer recorded: 40 km\/h\./);
  unitRun = mustOk(advanceRatesSession(unitRun, { type: "continue", atMs: T_DEC31_2355_IST + 30 }));

  // Application expects amount (litres, NOT litres/h)
  const vAppPre = deriveRatesView(unitRun, T_DEC31_2355_IST + 30);
  assert.equal(vAppPre.problem?.inputUnit, "litres");
  assert.equal(vAppPre.problem?.answerKind, "amount");
  assert.doesNotMatch(vAppPre.accessibleLabel, /litres\/h/);
  assert.match(vAppPre.accessibleLabel, /\blitres\b/);
  unitRun = mustOk(advanceRatesSession(unitRun, { type: "submit_answer", value: "10", atMs: T_DEC31_2355_IST + 40 }));
  unitRun = mustOk(advanceRatesSession(unitRun, { type: "retry", value: "27", atMs: T_DEC31_2355_IST + 50 }));
  const vAppFb = deriveRatesView(unitRun, T_DEC31_2355_IST + 50);
  assert.match(vAppFb.plainText, /First answer recorded: 10 litres\./);
  assert.match(vAppFb.plainText, /Retry recorded: 27 litres\./);
  assert.doesNotMatch(vAppFb.accessibleLabel, /litres\/h/);
  unitRun = mustOk(advanceRatesSession(unitRun, { type: "continue", atMs: T_DEC31_2355_IST + 60 }));

  // All 6 reviews expect amount (quantityUnit, NOT rateUnit)
  let ut = T_JAN01_2355_IST;
  for (const p of SYNTHETIC_REVIEW_PROBLEMS) {
    unitRun = mustOk(advanceRatesSession(unitRun, { type: "start_review", atMs: ut }));
    const vPre = deriveRatesView(unitRun, ut);
    assert.equal(vPre.problem?.inputUnit, p.quantityUnit);
    assert.equal(vPre.problem?.answerKind, "amount");
    assert.equal(vPre.accessibleLabel.includes(p.rateUnit), false, `${p.id} pre accessibleLabel leaked rateUnit`);
    assert.equal(vPre.accessibleLabel.includes(p.quantityUnit), true);
    unitRun = mustOk(advanceRatesSession(unitRun, { type: "submit_answer", value: "1", atMs: ut + 10 }));
    unitRun = mustOk(advanceRatesSession(unitRun, { type: "retry", value: answerById[p.id], atMs: ut + 20 }));
    const vFb = deriveRatesView(unitRun, ut + 20);
    assert.ok(vFb.plainText.includes(`First answer recorded: 1 ${p.quantityUnit}.`));
    assert.ok(vFb.plainText.includes(`Retry recorded: ${answerById[p.id]} ${p.quantityUnit}.`));
    assert.equal(vFb.accessibleLabel.includes(p.rateUnit), false, `${p.id} feedback accessibleLabel leaked rateUnit`);
    unitRun = mustOk(advanceRatesSession(unitRun, { type: "continue", atMs: ut + 30 }));
    ut = (unitRun.dueDay + 1) * 86400000;
  }

  // Paused summary reports reviewAvailability === "paused"
  const pausedSum = mustOk(advanceRatesSession(reachSummary(mustOk(createRatesSession({ owner: "guest", atMs: T_DEC31_2355_IST, sessionId: "paused-sum-0001" }))), { type: "pause", atMs: T_DEC31_2355_IST + 60 }));
  const vPaused = deriveRatesView(pausedSum, T_JAN01_0000_IST);
  assert.equal(vPaused.reviewAvailability, "paused");
  assert.equal(vPaused.canStartReview, false);
  assert.deepEqual(vPaused.availableActions, ["resume"]);
});
