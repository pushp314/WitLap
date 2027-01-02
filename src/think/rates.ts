// Versioned pure domain logic for "Scale to one hour" (rates-hour-v1).
// Independent of rendering, device storage, existing multiplication lessons,
// official Daily Lap records, recommendations and signed-in backup formats.
import {
  dayIndex,
  ist,
  validateLap,
  type Lap,
  type Skill,
} from "../v5/model.ts";
import { numberAnswer, reviewGaps } from "./engine.ts";

export const RATES_LESSON_ID = "rates-hour-v1" as const;
export const RATES_SCHEMA = "witlap-rates-session/1" as const;
export const RATES_SESSION_VERSION = 1 as const;
export const RATES_MAX_ANSWER = 999999;
export const RATES_MAX_QUANTITY = 100000;
export const RATES_MAX_MINUTES = 360;
export const RATES_MAX_BLOCKS = 12;
export const RATES_MAX_ACTION_IDS = 64;
export const RATES_MAX_EXPOSURE_ITEMS = 256;
const MS_PER_HOUR = 3600000;
const MAX_SAFE_MS = 8640000000000000;

export type RatesExposureStatus = "fresh" | "repeat" | "unknown";
export type RatesExposureContext = {
  status: "known" | "unknown";
  priorItemIds: string[];
};
export type RatesBlockRole = "observed" | "projected" | "excess";

export type RateDirection = "scale_down" | "equal" | "scale_up";
export type RateGuess = "smaller" | "equal" | "larger" | "unsure";
export type RateExpectedGuess = Exclude<RateGuess, "unsure">;

export type RateProblem = {
  id: string;
  role: "coach" | "application" | "review";
  version: 1;
  synthetic: true;
  blindAssessmentSafe: false;
  quantity: number;
  quantityUnit: string;
  minutes: number;
  rateUnit: string;
  blockMinutes: number;
  context: string;
  prompt: string;
};

export type RateMath = {
  direction: RateDirection;
  expectedGuess: RateExpectedGuess;
  blockMinutes: number;
  totalBlocks: number;
  hourBlocks: number;
  blockQuantity: number;
  answer: number;
  blockSumText: string;
  alternativeText: string;
  rateText: string;
};

export type RatesItemMapping = {
  id: string;
  lessonId: typeof RATES_LESSON_ID;
  mappingVersion: 1;
  reviewed: true;
  stabilityVerified: true;
  synthetic: boolean;
  release: string;
  itemId: string;
  itemVersion: number;
  method: string;
  skill: Skill;
  unit: string;
  expectedKey: string;
  reusesCoachItem: boolean;
};

export type RatesAttemptOutcome =
  | "correct_first_and_final"
  | "corrected_after_first_miss"
  | "changed_to_incorrect"
  | "unresolved_incorrect";

export type RatesSource =
  | {
      kind: "standalone";
      owner: string;
      synthetic: true;
    }
  | {
      kind: "lap";
      owner: string;
      synthetic: boolean;
      date: string;
      release: string;
      itemId: string;
      itemVersion: number;
      method: string;
      slot: number;
      mappingId: string;
      reusesCoachItem: boolean;
      outcome: Exclude<RatesAttemptOutcome, "correct_first_and_final">;
      first: string;
      final: string;
      key: string;
      corrected: boolean;
      help: boolean;
      reread: boolean;
    };

export type RatesStage =
  | "guess"
  | "coach"
  | "coach_feedback"
  | "application"
  | "application_feedback"
  | "summary"
  | "review"
  | "review_feedback";

export type RatesAttemptRecord = {
  itemId: string;
  itemVersion: 1;
  day: number;
  atMs: number;
  submitted: string;
  correct: boolean;
  assisted: boolean;
  hintsUsed: 0 | 1 | 2;
  revealedBeforeAnswer: boolean;
  declaredGuess: boolean;
  repeatItem: boolean;
  exposureStatus: RatesExposureStatus;
  independentEligible: boolean;
  independentSuccess: boolean;
};

export type RatesRetryRecord = {
  day: number;
  atMs: number;
  submitted: string;
  correct: boolean;
  afterSolution: boolean;
};

export type RatesPracticeSlot = {
  itemId: string;
  openedDay: number | null;
  openedAtMs: number | null;
  hintsUsed: 0 | 1 | 2;
  revealed: boolean;
  firstAttempt: RatesAttemptRecord | null;
  retry: RatesRetryRecord | null;
};

export type RatesSession = {
  schema: typeof RATES_SCHEMA;
  version: typeof RATES_SESSION_VERSION;
  lessonId: typeof RATES_LESSON_ID;
  sessionId: string;
  exposure: RatesExposureContext;
  seq: number;
  stage: RatesStage;
  paused: boolean;
  resumeStage: RatesStage;
  source: RatesSource;
  startedDay: number;
  startedAtMs: number;
  lastDay: number;
  lastAtMs: number;
  declaredGuess: RateGuess | null;
  coach: RatesPracticeSlot;
  application: RatesPracticeSlot;
  reviews: RatesPracticeSlot[];
  streak: number;
  completedDay: number | null;
  completedAtMs: number | null;
  dueDay: number | null;
  seenActionIds: string[];
};

export type RatesActionMeta = {
  atMs: number;
  expectedSeq?: number;
  actionId?: string;
};

export type RatesAction =
  | (RatesActionMeta & { type: "declare_guess"; value: RateGuess })
  | (RatesActionMeta & { type: "hint" })
  | (RatesActionMeta & { type: "reveal" })
  | (RatesActionMeta & { type: "submit_answer"; value: string; guess?: boolean })
  | (RatesActionMeta & { type: "retry"; value: string })
  | (RatesActionMeta & { type: "continue" })
  | (RatesActionMeta & { type: "start_review" })
  | (RatesActionMeta & { type: "start_practice_review" })
  | (RatesActionMeta & { type: "pause" })
  | (RatesActionMeta & { type: "resume" });

export type RatesReviewAvailability =
  | "not_ready"
  | "paused"
  | "in_review"
  | "not_due"
  | "fresh_available"
  | "exhausted"
  | "unknown_exposure"
  | "unresolved_conflict";

export type RatesChronologyStatus =
  | "known_reveal_first"
  | "known_answer_first"
  | "known_unrevealed"
  | "historical_ambiguous"
  | "disputed_unresolved";

export type RatesDisputeInfo = {
  status: "unresolved";
  slots: string[];
  itemIds: string[];
  kinds?: string[];
};

export type RatesViewOptions = {
  dispute?: RatesDisputeInfo | null;
};

export type RatesErrorCode =
  | "invalid_owner"
  | "invalid_time"
  | "clock_backdated"
  | "invalid_source"
  | "invalid_session"
  | "unsupported_version"
  | "invalid_action"
  | "wrong_stage"
  | "session_paused"
  | "not_paused"
  | "stale_action_seq"
  | "duplicate_action"
  | "invalid_guess"
  | "invalid_answer"
  | "max_help_reached"
  | "already_revealed"
  | "retry_unavailable"
  | "duplicate_retry"
  | "review_not_due"
  | "no_fresh_review_variant";

export type RatesActionResult =
  | { ok: true; session: RatesSession }
  | { ok: false; code: RatesErrorCode; message: string };

export type RatesResumeResult =
  | { ok: true; session: RatesSession }
  | { ok: false; code: RatesErrorCode; message: string };

export type RatesEligibilityReason =
  | "eligible"
  | "invalid_owner"
  | "unowned_lap"
  | "invalid_or_incomplete_lap"
  | "no_reviewed_mapping"
  | "ambiguous_mapping"
  | "synthetic_not_allowed"
  | "answered_correctly";

export type RatesEligibilityInput = {
  lap: Lap;
  lapOwner: string;
  currentOwner: string;
  mappings?: readonly RatesItemMapping[];
  allowSynthetic?: boolean;
};

export type RatesEligibility = {
  eligible: boolean;
  lessonId: typeof RATES_LESSON_ID;
  action: "offer_coaching" | null;
  reason: RatesEligibilityReason;
  outcome: RatesAttemptOutcome | null;
  explanation: string;
  source: Extract<RatesSource, { kind: "lap" }> | null;
  alternatives: {
    p5DrillId: "P5";
    keepSingleFollowUp: true;
    allowFreePractice: true;
    allowFinish: true;
  };
};

export type CreateRatesSessionInput = {
  owner: string;
  atMs: number;
  source?: "standalone" | Extract<RatesSource, { kind: "lap" }>;
  allowSynthetic?: boolean;
  sessionId?: string;
  priorExposure?:
    | { status: "known"; itemIds: readonly string[] }
    | { status: "unknown"; itemIds?: readonly string[] };
};

export type RatesVisualBlock = {
  index: number;
  label: string;
  role: RatesBlockRole;
  minutesStart: number;
  minutesEnd: number;
  minutes: number;
  inOneHour: boolean;
  value: number | null;
  unit: string;
  text: string;
  ariaLabel: string;
};

export type RatesVisual = {
  totalBlocks: number;
  hourBlocks: number;
  displayBlocks: number;
  observedBlocks: number;
  projectedBlocks: number;
  excessBlocks: number;
  blockMinutes: number;
  scaleLabel: string;
  keyboardNote: string;
  summaryText: string;
  blocks: RatesVisualBlock[];
};

export type RatesSolution = {
  answer: number;
  rateText: string;
  blockSumText: string;
  alternativeText: string;
  direction: RateDirection;
  expectedGuess: RateExpectedGuess;
  plainText: string;
};

export type RatesDueInfo = {
  policy: "ist_calendar_day";
  dueDay: number | null;
  dueDateIst: string | null;
  todayDay: number;
  todayDateIst: string;
  calendarDayReady: boolean;
  twentyFourHoursElapsed: boolean | null;
  hoursElapsed: number | null;
};

export type RatesView = {
  lessonId: typeof RATES_LESSON_ID;
  schema: typeof RATES_SCHEMA;
  version: typeof RATES_SESSION_VERSION;
  seq: number;
  stage: RatesStage;
  paused: boolean;
  resumeStage: RatesStage;
  synthetic: true;
  blindAssessmentSafe: false;
  problem: {
    id: string;
    role: RateProblem["role"];
    quantity: number;
    quantityUnit: string;
    minutes: number;
    rateUnit: string;
    inputUnit: string;
    answerKind: "rate" | "amount";
    context: string;
    prompt: string;
  } | null;
  guessOptions: { id: RateGuess; label: string; ariaLabel: string }[] | null;
  declaredGuess: RateGuess | null;
  helpLevel: 0 | 1 | 2;
  hints: string[];
  revealed: boolean;
  visual: RatesVisual | null;
  solution: RatesSolution | null;
  firstAttempt: RatesAttemptRecord | null;
  retry: RatesRetryRecord | null;
  due: RatesDueInfo | null;
  freshReviewsRemaining: number;
  canStartReview: boolean;
  canStartPracticeReview: boolean;
  reviewAvailability: RatesReviewAvailability;
  activeExposure: RatesExposureStatus | null;
  activeReviewKind: RatesExposureStatus | null;
  dispute: RatesDisputeInfo | null;
  evidence: RatesEvidence | null;
  plainText: string;
  accessibleLabel: string;
  availableActions: RatesAction["type"][];
};

export type RatesEvidence = {
  lessonId: typeof RATES_LESSON_ID;
  sourceKind: RatesSource["kind"];
  synthetic: true;
  blindAssessmentSafe: false;
  coach: {
    guess: RateGuess | null;
    attempted: boolean;
    firstCorrect: boolean | null;
    assisted: boolean;
    revealedBeforeAnswer: boolean;
    declaredGuess: boolean;
    repeatItem: boolean;
    retried: boolean;
    retryCorrected: boolean;
    retryAfterSolution: boolean;
    countedAsIndependent: false;
  };
  application: {
    attempted: boolean;
    firstCorrect: boolean | null;
    exposureStatus: RatesExposureStatus;
    independentEligible: boolean;
    independentSuccess: boolean;
    assisted: boolean;
    revealedBeforeAnswer: boolean;
    declaredGuess: boolean;
    disputed: boolean;
    retried: boolean;
    retryCorrected: boolean;
    retryAfterSolution: boolean;
  };
  recall: {
    totalAttempts: number;
    independentAttempts: number;
    independentSuccesses: number;
    assistedAttempts: number;
    revealedBeforeAnswerAttempts: number;
    declaredGuessAttempts: number;
    repeatAttempts: number;
    unknownExposureAttempts: number;
    disputedAttempts: number;
    retriedCount: number;
    retryCorrectedCount: number;
    streak: number;
    nextDueDay: number | null;
    nextDueDateIst: string | null;
    reviewDuePolicy: "ist_calendar_day";
    calendarDayReady: boolean;
    twentyFourHoursElapsed: boolean | null;
    freshVariantsRemaining: number;
    reviewAvailability: RatesReviewAvailability;
  };
  totals: {
    independentAttempts: number;
    independentSuccesses: number;
    excludedAttempts: number;
    disputedAttempts: number;
  };
  disputed: boolean;
  unresolvedSlots: string[];
  disputedItemIds: string[];
  chronology: {
    coach: RatesChronologyStatus;
    application: RatesChronologyStatus;
    reviews: { itemId: string; status: RatesChronologyStatus }[];
  };
  status:
    | "not_started"
    | "in_progress"
    | "insufficient_evidence"
    | "needs_practice"
    | "emerging_recall"
    | "unresolved_conflict";
  summaryText: string;
  promotion: false;
  assessment: false;
};

// Disclosed synthetic fixtures for local verification only.
// Unsuitable as blind assessment items and never part of the official bank.
export const SYNTHETIC_COACH_PROBLEM: RateProblem = Object.freeze({
  id: "SYNTH-RATE-COACH-1",
  role: "coach",
  version: 1,
  synthetic: true,
  blindAssessmentSafe: false,
  quantity: 60,
  quantityUnit: "km",
  minutes: 90,
  rateUnit: "km/h",
  blockMinutes: 15,
  context: "Synthetic example: a cart covers 60 km in 90 minutes at a constant rate.",
  prompt: "At that steady rate, how many km/h is that?",
});

export const SYNTHETIC_APPLICATION_PROBLEM: RateProblem = Object.freeze({
  id: "SYNTH-RATE-APP-1",
  role: "application",
  version: 1,
  synthetic: true,
  blindAssessmentSafe: false,
  quantity: 18,
  quantityUnit: "litres",
  minutes: 40,
  rateUnit: "litres/h",
  blockMinutes: 20,
  context: "Synthetic example: a tank fills 18 litres in 40 minutes at a constant rate.",
  prompt: "At that constant rate, how many litres in one hour?",
});

export const SYNTHETIC_REVIEW_PROBLEMS: readonly RateProblem[] = Object.freeze([
  Object.freeze({
    id: "SYNTH-RATE-REV-1",
    role: "review",
    version: 1,
    synthetic: true,
    blindAssessmentSafe: false,
    quantity: 42,
    quantityUnit: "trays",
    minutes: 70,
    rateUnit: "trays/h",
    blockMinutes: 10,
    context: "Synthetic review: a bakery packs 42 trays in 70 minutes at a steady rate.",
    prompt: "At that steady rate, how many trays in one hour?",
  }),
  Object.freeze({
    id: "SYNTH-RATE-REV-2",
    role: "review",
    version: 1,
    synthetic: true,
    blindAssessmentSafe: false,
    quantity: 21,
    quantityUnit: "metres",
    minutes: 45,
    rateUnit: "metres/h",
    blockMinutes: 15,
    context: "Synthetic review: a tape feed prints 21 metres in 45 minutes at a steady rate.",
    prompt: "At that steady rate, how many metres in one hour?",
  }),
  Object.freeze({
    id: "SYNTH-RATE-REV-3",
    role: "review",
    version: 1,
    synthetic: true,
    blindAssessmentSafe: false,
    quantity: 45,
    quantityUnit: "boxes",
    minutes: 75,
    rateUnit: "boxes/h",
    blockMinutes: 15,
    context: "Synthetic review: a belt seals 45 boxes in 75 minutes at a steady rate.",
    prompt: "At that steady rate, how many boxes in one hour?",
  }),
  Object.freeze({
    id: "SYNTH-RATE-REV-4",
    role: "review",
    version: 1,
    synthetic: true,
    blindAssessmentSafe: false,
    quantity: 14,
    quantityUnit: "pages",
    minutes: 20,
    rateUnit: "pages/h",
    blockMinutes: 20,
    context: "Synthetic review: a binder stitches 14 pages in 20 minutes at a steady rate.",
    prompt: "At that steady rate, how many pages in one hour?",
  }),
  Object.freeze({
    id: "SYNTH-RATE-REV-5",
    role: "review",
    version: 1,
    synthetic: true,
    blindAssessmentSafe: false,
    quantity: 56,
    quantityUnit: "packets",
    minutes: 80,
    rateUnit: "packets/h",
    blockMinutes: 20,
    context: "Synthetic review: a hopper fills 56 packets in 80 minutes at a steady rate.",
    prompt: "At that steady rate, how many packets in one hour?",
  }),
  Object.freeze({
    id: "SYNTH-RATE-REV-6",
    role: "review",
    version: 1,
    synthetic: true,
    blindAssessmentSafe: false,
    quantity: 26,
    quantityUnit: "jars",
    minutes: 30,
    rateUnit: "jars/h",
    blockMinutes: 30,
    context: "Synthetic review: a line caps 26 jars in 30 minutes at a steady rate.",
    prompt: "At that steady rate, how many jars in one hour?",
  }),
]);

// Live mappings remain intentionally empty until item metadata carries a
// reviewed, cross-generation stable rate-conversion taxonomy (see report).
export const LIVE_RATES_MAPPINGS: readonly RatesItemMapping[] = Object.freeze([]);

// Exact local synthetic fixture mapping pinned to workshop("2026-12-31") day 1.
// Never enabled by default; callers must pass both this array and allowSynthetic: true.
export const SYNTHETIC_RATES_MAPPINGS: readonly RatesItemMapping[] = Object.freeze([
  Object.freeze({
    id: "SYNTH-MAP-WORKSHOP-AE-1",
    lessonId: RATES_LESSON_ID,
    mappingVersion: 1,
    reviewed: true,
    stabilityVerified: true,
    synthetic: true,
    release: "0cdba3c9d238a3acb1f8ec86ccf3b743881f405f2ebe89f7e944b067188adae3",
    itemId: "SIM-Q-AE",
    itemVersion: 1,
    method: "opAE",
    skill: "Rates",
    unit: "km/h",
    expectedKey: "40",
    reusesCoachItem: true,
  }),
]);

const OWNER_RE = /^(?:guest|account:[A-Za-z0-9_-]{1,128}|[A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;
const ACTION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HEX64_RE = /^[a-f0-9]{64}$/;
const DATE_RE = /^\d{4}-\d\d-\d\d$/;
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_GUESSES: readonly RateGuess[] = ["smaller", "equal", "larger", "unsure"];
const VALID_EXPOSURE_STATUSES: readonly RatesExposureStatus[] = ["fresh", "repeat", "unknown"];
const VALID_STAGES: readonly RatesStage[] = [
  "guess",
  "coach",
  "coach_feedback",
  "application",
  "application_feedback",
  "summary",
  "review",
  "review_feedback",
];
const VALID_NON_CORRECT_OUTCOMES = new Set<
  Exclude<RatesAttemptOutcome, "correct_first_and_final">
>([
  "corrected_after_first_miss",
  "changed_to_incorrect",
  "unresolved_incorrect",
]);

const SESSION_KEYS_LEGACY =
  "application coach completedAtMs completedDay declaredGuess dueDay lastAtMs lastDay lessonId paused resumeStage reviews schema seenActionIds seq source stage startedAtMs startedDay streak version";
const SESSION_KEYS =
  "application coach completedAtMs completedDay declaredGuess dueDay exposure lastAtMs lastDay lessonId paused resumeStage reviews schema seenActionIds seq sessionId source stage startedAtMs startedDay streak version";
const EXPOSURE_KEYS = "priorItemIds status";
const STANDALONE_SOURCE_KEYS = "kind owner synthetic";
const LAP_SOURCE_KEYS =
  "corrected date final first help itemId itemVersion key kind mappingId method outcome owner release reread reusesCoachItem slot synthetic";
const SLOT_KEYS = "firstAttempt hintsUsed itemId openedAtMs openedDay retry revealed";
const ATTEMPT_KEYS_LEGACY =
  "assisted atMs correct day declaredGuess hintsUsed independentEligible independentSuccess itemId itemVersion repeatItem revealedBeforeAnswer submitted";
const ATTEMPT_KEYS =
  "assisted atMs correct day declaredGuess exposureStatus hintsUsed independentEligible independentSuccess itemId itemVersion repeatItem revealedBeforeAnswer submitted";
const RETRY_KEYS = "afterSolution atMs correct day submitted";

const DEFAULT_ALTERNATIVES = Object.freeze({
  p5DrillId: "P5" as const,
  keepSingleFollowUp: true as const,
  allowFreePractice: true as const,
  allowFinish: true as const,
});

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

function hasExactKeys(v: unknown, allowedSorted: string): v is Record<string, unknown> {
  if (!isPlainRecord(v)) return false;
  const keys = Object.keys(v);
  if (keys.some((k) => RESERVED_KEYS.has(k))) return false;
  return keys.sort().join(" ") === allowedSorted;
}

function isSafeOwner(owner: unknown): owner is string {
  return typeof owner === "string" && !RESERVED_KEYS.has(owner) && OWNER_RE.test(owner);
}

function isSafeMs(ms: unknown): ms is number {
  return Number.isSafeInteger(ms) && Number(ms) >= 0 && Number(ms) <= MAX_SAFE_MS;
}

function isPositiveInt(n: unknown, max = RATES_MAX_ANSWER): n is number {
  return Number.isSafeInteger(n) && Number(n) >= 1 && Number(n) <= max;
}

function isValidDateString(date: unknown): date is string {
  if (typeof date !== "string" || !DATE_RE.test(date)) return false;
  const idx = dayIndex(date);
  return Number.isSafeInteger(idx) && new Date(idx * 86400000).toISOString().slice(0, 10) === date;
}

function dateFromDay(day: number): string {
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a),
    y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function exactDecimalRatio(numerator: number, denominator: number): string | null {
  const g = gcd(numerator, denominator);
  const num = numerator / g;
  const den = denominator / g;
  let d = den;
  while (d % 2 === 0) d /= 2;
  while (d % 5 === 0) d /= 5;
  if (d !== 1) return null;
  const whole = Math.floor(num / den);
  let rem = num % den;
  if (rem === 0) return String(whole);
  let frac = "";
  for (let i = 0; i < 6 && rem !== 0; i++) {
    rem *= 10;
    frac += Math.floor(rem / den);
    rem %= den;
  }
  if (rem !== 0) return null;
  return whole + "." + frac;
}

export function computeRateMath(problem: RateProblem): RateMath {
  if (
    !problem ||
    problem.version !== 1 ||
    !isPositiveInt(problem.quantity, RATES_MAX_QUANTITY) ||
    !isPositiveInt(problem.minutes, RATES_MAX_MINUTES) ||
    !isPositiveInt(problem.blockMinutes, 60)
  ) {
    throw Error("Invalid rate problem bounds");
  }
  if (problem.minutes % problem.blockMinutes !== 0 || 60 % problem.blockMinutes !== 0) {
    throw Error("Block size must evenly divide both minutes and 60");
  }
  const totalBlocks = problem.minutes / problem.blockMinutes;
  const hourBlocks = 60 / problem.blockMinutes;
  if (totalBlocks > RATES_MAX_BLOCKS || hourBlocks > RATES_MAX_BLOCKS) {
    throw Error("Block count exceeds visual bound");
  }
  if (problem.quantity % totalBlocks !== 0) {
    throw Error("Quantity must divide evenly into integer blocks");
  }
  const blockQuantity = problem.quantity / totalBlocks;
  if (!isPositiveInt(blockQuantity, RATES_MAX_ANSWER)) {
    throw Error("Block quantity out of bounds");
  }
  if (blockQuantity > Math.floor(RATES_MAX_ANSWER / hourBlocks)) {
    throw Error("Computed one-hour rate exceeds bound");
  }
  const answer = blockQuantity * hourBlocks;
  const direction: RateDirection =
    problem.minutes > 60 ? "scale_down" : problem.minutes < 60 ? "scale_up" : "equal";
  const expectedGuess: RateExpectedGuess =
    direction === "scale_down" ? "smaller" : direction === "scale_up" ? "larger" : "equal";
  const dec = exactDecimalRatio(problem.minutes, 60);
  const g = gcd(problem.minutes, 60);
  const num = problem.minutes / g;
  const den = 60 / g;
  const alternativeText =
    dec !== null
      ? `${problem.quantity} ÷ ${dec} = ${answer}`
      : `${problem.quantity} ÷ (${num}/${den}) = ${problem.quantity} × ${den} ÷ ${num} = ${answer}`;
  const blockSumText = `${hourBlocks} × ${blockQuantity} ${problem.quantityUnit} = ${answer} ${problem.quantityUnit}`;
  const rateText = `${answer} ${problem.rateUnit}`;
  return {
    direction,
    expectedGuess,
    blockMinutes: problem.blockMinutes,
    totalBlocks,
    hourBlocks,
    blockQuantity,
    answer,
    blockSumText,
    alternativeText,
    rateText,
  };
}

function problemById(id: string): RateProblem | null {
  if (id === SYNTHETIC_COACH_PROBLEM.id) return SYNTHETIC_COACH_PROBLEM;
  if (id === SYNTHETIC_APPLICATION_PROBLEM.id) return SYNTHETIC_APPLICATION_PROBLEM;
  return SYNTHETIC_REVIEW_PROBLEMS.find((p) => p.id === id) ?? null;
}

function activeProblem(session: RatesSession): RateProblem | null {
  if (session.stage === "guess" || session.stage === "coach" || session.stage === "coach_feedback")
    return SYNTHETIC_COACH_PROBLEM;
  if (session.stage === "application" || session.stage === "application_feedback")
    return SYNTHETIC_APPLICATION_PROBLEM;
  if (session.stage === "review" || session.stage === "review_feedback")
    return session.reviews.length ? problemById(session.reviews.at(-1)!.itemId) : null;
  return null;
}

function activeSlot(session: RatesSession): RatesPracticeSlot | null {
  if (session.stage === "coach" || session.stage === "coach_feedback") return session.coach;
  if (session.stage === "application" || session.stage === "application_feedback")
    return session.application;
  if (session.stage === "review" || session.stage === "review_feedback")
    return session.reviews.at(-1) ?? null;
  return null;
}

function fail(code: RatesErrorCode, message: string): { ok: false; code: RatesErrorCode; message: string } {
  return { ok: false, code, message };
}

function emptySlot(itemId: string, openedDay: number | null = null, openedAtMs: number | null = null): RatesPracticeSlot {
  return {
    itemId,
    openedDay,
    openedAtMs,
    hintsUsed: 0,
    revealed: false,
    firstAttempt: null,
    retry: null,
  };
}

function canonicalAnswer(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const parsed = numberAnswer(raw);
  if (parsed === null || parsed < 0 || parsed > RATES_MAX_ANSWER) return null;
  return String(parsed);
}

export function classifyAttemptOutcome(
  first: string,
  final: string,
  key: string,
): RatesAttemptOutcome {
  const firstOk = first === key;
  const finalOk = final === key;
  if (firstOk && finalOk) return "correct_first_and_final";
  if (!firstOk && finalOk) return "corrected_after_first_miss";
  if (firstOk && !finalOk) return "changed_to_incorrect";
  return "unresolved_incorrect";
}

function validMapping(m: RatesItemMapping): boolean {
  return (
    !!m &&
    m.lessonId === RATES_LESSON_ID &&
    m.mappingVersion === 1 &&
    m.reviewed === true &&
    m.stabilityVerified === true &&
    typeof m.synthetic === "boolean" &&
    typeof m.id === "string" &&
    ACTION_ID_RE.test(m.id) &&
    typeof m.release === "string" &&
    HEX64_RE.test(m.release) &&
    typeof m.itemId === "string" &&
    m.itemId.length > 0 &&
    isPositiveInt(m.itemVersion) &&
    typeof m.method === "string" &&
    m.method.length > 0 &&
    m.skill === "Rates" &&
    typeof m.unit === "string" &&
    m.unit.length > 0 &&
    typeof m.expectedKey === "string" &&
    canonicalAnswer(m.expectedKey) === m.expectedKey &&
    typeof m.reusesCoachItem === "boolean"
  );
}

export function checkRatesEligibility(input: RatesEligibilityInput): RatesEligibility {
  const base = {
    lessonId: RATES_LESSON_ID,
    action: null as null,
    outcome: null as RatesAttemptOutcome | null,
    source: null as Extract<RatesSource, { kind: "lap" }> | null,
    alternatives: DEFAULT_ALTERNATIVES,
  };
  if (!isSafeOwner(input.currentOwner) || !isSafeOwner(input.lapOwner)) {
    return {
      ...base,
      eligible: false,
      reason: "invalid_owner",
      explanation: "No valid owner identity was provided for this lap. Free practice remains available.",
    };
  }
  if (input.lapOwner !== input.currentOwner) {
    return {
      ...base,
      eligible: false,
      reason: "unowned_lap",
      explanation: "This lap belongs to a different profile. No targeted coaching was offered.",
    };
  }
  try {
    validateLap(input.lap, true);
  } catch {
    return {
      ...base,
      eligible: false,
      reason: "invalid_or_incomplete_lap",
      explanation: "Complete the lap before targeted suggestions are checked. Free practice remains open.",
    };
  }
  const mappings = input.mappings ?? LIVE_RATES_MAPPINGS;
  const allowSynthetic = input.allowSynthetic === true;
  const matches: { index: number; mapping: RatesItemMapping }[] = [];
  for (let i = 0; i < input.lap.packet.cards.length; i++) {
    const card = input.lap.packet.cards[i];
    for (const mapping of mappings) {
      if (!validMapping(mapping)) continue;
      if (mapping.synthetic !== input.lap.packet.synthetic) continue;
      if (
        mapping.release === input.lap.packet.release &&
        mapping.itemId === card.id &&
        mapping.itemVersion === card.version &&
        mapping.method === card.method &&
        mapping.skill === card.skill &&
        mapping.unit === card.unit &&
        mapping.expectedKey === card.key
      ) {
        matches.push({ index: i, mapping });
      }
    }
  }
  if (matches.length === 0) {
    return {
      ...base,
      eligible: false,
      reason: "no_reviewed_mapping",
      explanation: "No reviewed mapping links an item in this lap to this lesson. You can use P5, free practice, or finish here.",
    };
  }
  if (matches.length > 1) {
    return {
      ...base,
      eligible: false,
      reason: "ambiguous_mapping",
      explanation: "Multiple conflicting mappings matched this lap, so no targeted lesson was offered. Free practice remains open.",
    };
  }
  const { index, mapping } = matches[0];
  if ((mapping.synthetic || input.lap.packet.synthetic) && !allowSynthetic) {
    return {
      ...base,
      eligible: false,
      reason: "synthetic_not_allowed",
      explanation: "Only synthetic demo mappings matched this lap. Demo material is not promoted to live suggestions.",
    };
  }
  const card = input.lap.packet.cards[index];
  const line = input.lap.lines[index];
  const outcome = classifyAttemptOutcome(line.first, line.final, card.key);
  if (outcome === "correct_first_and_final") {
    return {
      ...base,
      eligible: false,
      reason: "answered_correctly",
      outcome,
      explanation: "Both the recorded first and final answers matched the key for this item. You can still open standalone practice or finish.",
    };
  }
  const explanation =
    outcome === "corrected_after_first_miss"
      ? "Your recorded first answer did not match the key, and your recorded final answer did match. Optional one-hour rate practice is available, along with P5 or finishing here."
      : outcome === "changed_to_incorrect"
        ? "Your recorded first answer matched the key, and your recorded final answer did not match. Optional one-hour rate practice is available, along with P5 or finishing here."
        : "Your recorded answer did not match the key for this item. Optional one-hour rate practice is available, along with P5 or finishing here.";
  return {
    eligible: true,
    lessonId: RATES_LESSON_ID,
    action: "offer_coaching",
    reason: "eligible",
    outcome,
    explanation,
    source: {
      kind: "lap",
      owner: input.currentOwner,
      synthetic: mapping.synthetic,
      date: input.lap.packet.date,
      release: input.lap.packet.release,
      itemId: card.id,
      itemVersion: card.version,
      method: card.method,
      slot: card.slot,
      mappingId: mapping.id,
      reusesCoachItem: mapping.reusesCoachItem,
      outcome,
      first: line.first,
      final: line.final,
      key: card.key,
      corrected: outcome === "corrected_after_first_miss",
      help: line.help,
      reread: line.reread,
    },
    alternatives: DEFAULT_ALTERNATIVES,
  };
}

function validateSource(raw: unknown): RatesSource | null {
  if (!isPlainRecord(raw)) return null;
  if (raw.kind === "standalone") {
    if (!hasExactKeys(raw, STANDALONE_SOURCE_KEYS)) return null;
    if (!isSafeOwner(raw.owner) || raw.synthetic !== true) return null;
    return { kind: "standalone", owner: raw.owner, synthetic: true };
  }
  if (raw.kind === "lap") {
    if (!hasExactKeys(raw, LAP_SOURCE_KEYS)) return null;
    if (
      !isSafeOwner(raw.owner) ||
      typeof raw.synthetic !== "boolean" ||
      !isValidDateString(raw.date) ||
      typeof raw.release !== "string" ||
      !HEX64_RE.test(raw.release) ||
      typeof raw.itemId !== "string" ||
      !/^SIM-[A-Z0-9-]{1,50}$|^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(raw.itemId) ||
      !isPositiveInt(raw.itemVersion) ||
      typeof raw.method !== "string" ||
      raw.method.length === 0 ||
      raw.method.length > 64 ||
      !isPositiveInt(raw.slot, 5) ||
      typeof raw.mappingId !== "string" ||
      !ACTION_ID_RE.test(raw.mappingId) ||
      typeof raw.reusesCoachItem !== "boolean" ||
      typeof raw.outcome !== "string" ||
      !VALID_NON_CORRECT_OUTCOMES.has(
        raw.outcome as Exclude<RatesAttemptOutcome, "correct_first_and_final">,
      ) ||
      typeof raw.first !== "string" ||
      typeof raw.final !== "string" ||
      typeof raw.key !== "string" ||
      canonicalAnswer(raw.first) !== raw.first ||
      canonicalAnswer(raw.final) !== raw.final ||
      canonicalAnswer(raw.key) !== raw.key ||
      typeof raw.corrected !== "boolean" ||
      typeof raw.help !== "boolean" ||
      typeof raw.reread !== "boolean"
    ) {
      return null;
    }
    const recomputed = classifyAttemptOutcome(raw.first, raw.final, raw.key);
    if (recomputed !== raw.outcome || recomputed === "correct_first_and_final") return null;
    if (raw.corrected !== (recomputed === "corrected_after_first_miss")) return null;
    return {
      kind: "lap",
      owner: raw.owner,
      synthetic: raw.synthetic,
      date: raw.date,
      release: raw.release,
      itemId: raw.itemId,
      itemVersion: raw.itemVersion,
      method: raw.method,
      slot: raw.slot,
      mappingId: raw.mappingId,
      reusesCoachItem: raw.reusesCoachItem,
      outcome: recomputed,
      first: raw.first,
      final: raw.final,
      key: raw.key,
      corrected: raw.corrected,
      help: raw.help,
      reread: raw.reread,
    };
  }
  return null;
}

function generateSessionId(atMs: number): string {
  const rand = globalThis.crypto?.randomUUID?.();
  if (typeof rand === "string" && SESSION_ID_RE.test(rand)) return rand;
  return `rates-${atMs.toString(36)}-${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
}

function normalizePriorItems(items: readonly string[]): string[] | null {
  if (!Array.isArray(items) || items.length > RATES_MAX_EXPOSURE_ITEMS) return null;
  const set = new Set<string>();
  for (const id of items) {
    if (typeof id !== "string" || !ITEM_ID_RE.test(id)) return null;
    set.add(id);
  }
  return [...set].sort();
}

function validateExposureContext(raw: unknown): RatesExposureContext | null {
  if (!hasExactKeys(raw, EXPOSURE_KEYS)) return null;
  if (raw.status !== "known" && raw.status !== "unknown") return null;
  const priorItemIds = normalizePriorItems(raw.priorItemIds as string[]);
  if (!priorItemIds) return null;
  return { status: raw.status, priorItemIds };
}

export function collectExposedItemIds(session: RatesSession): string[] {
  const set = new Set<string>(session.exposure?.priorItemIds ?? []);
  const slots = [session.coach, session.application, ...session.reviews];
  for (const slot of slots) {
    if (slot.openedAtMs !== null || slot.hintsUsed > 0 || slot.revealed || slot.firstAttempt !== null) {
      set.add(slot.itemId);
    }
  }
  if (session.source.kind === "lap" && session.source.reusesCoachItem) {
    set.add(SYNTHETIC_COACH_PROBLEM.id);
  }
  return [...set].sort();
}

function resolveExposureStatus(
  role: RateProblem["role"],
  itemId: string,
  source: RatesSource,
  exposure: RatesExposureContext,
): RatesExposureStatus {
  if (role === "coach" && source.kind === "lap" && source.reusesCoachItem) return "repeat";
  if (exposure.status === "unknown") return "unknown";
  if (exposure.priorItemIds.includes(itemId)) return "repeat";
  return "fresh";
}

function inputMeta(p: RateProblem): { inputUnit: string; answerKind: "rate" | "amount" } {
  if (p.role === "coach") return { inputUnit: p.rateUnit, answerKind: "rate" };
  return { inputUnit: p.quantityUnit, answerKind: "amount" };
}

export function createRatesSession(input: CreateRatesSessionInput): RatesActionResult {
  if (!isSafeOwner(input.owner)) return fail("invalid_owner", "Invalid profile owner.");
  if (!isSafeMs(input.atMs)) return fail("invalid_time", "Invalid timestamp.");
  let sessionId: string;
  if (input.sessionId !== undefined) {
    if (typeof input.sessionId !== "string" || !SESSION_ID_RE.test(input.sessionId)) {
      return fail("invalid_session", "Invalid session identifier.");
    }
    sessionId = input.sessionId;
  } else {
    sessionId = generateSessionId(input.atMs);
  }
  let exposure: RatesExposureContext = { status: "known", priorItemIds: [] };
  if (input.priorExposure !== undefined) {
    if (input.priorExposure.status === "unknown") {
      const priorItemIds =
        input.priorExposure.itemIds === undefined
          ? []
          : normalizePriorItems(input.priorExposure.itemIds);
      if (!priorItemIds) return fail("invalid_session", "Invalid prior exposure history.");
      exposure = { status: "unknown", priorItemIds };
    } else if (input.priorExposure.status === "known") {
      const priorItemIds = normalizePriorItems(input.priorExposure.itemIds);
      if (!priorItemIds) return fail("invalid_session", "Invalid prior exposure history.");
      exposure = { status: "known", priorItemIds };
    } else {
      return fail("invalid_session", "Invalid prior exposure status.");
    }
  }
  let source: RatesSource;
  if (!input.source || input.source === "standalone") {
    source = { kind: "standalone", owner: input.owner, synthetic: true };
  } else {
    const validated = validateSource(input.source);
    if (!validated || validated.kind !== "lap" || validated.owner !== input.owner) {
      return fail("invalid_source", "Lap source reference is invalid or owned by a different profile.");
    }
    if (validated.synthetic && input.allowSynthetic !== true) {
      return fail("invalid_source", "Synthetic lap source requires explicit local synthetic opt-in.");
    }
    source = validated;
  }
  const day = dayIndex(ist(input.atMs));
  return {
    ok: true,
    session: {
      schema: RATES_SCHEMA,
      version: RATES_SESSION_VERSION,
      lessonId: RATES_LESSON_ID,
      sessionId,
      exposure,
      seq: 0,
      stage: "guess",
      paused: false,
      resumeStage: "guess",
      source,
      startedDay: day,
      startedAtMs: input.atMs,
      lastDay: day,
      lastAtMs: input.atMs,
      declaredGuess: null,
      coach: emptySlot(SYNTHETIC_COACH_PROBLEM.id, day, input.atMs),
      application: emptySlot(SYNTHETIC_APPLICATION_PROBLEM.id),
      reviews: [],
      streak: 0,
      completedDay: null,
      completedAtMs: null,
      dueDay: null,
      seenActionIds: [],
    },
  };
}

function nextDueDay(completedDay: number, streak: number): number {
  const gap = reviewGaps[Math.min(streak, reviewGaps.length - 1)];
  return completedDay + gap;
}

function validateRetry(
  raw: unknown,
  problem: RateProblem,
  attempt: RatesAttemptRecord,
  slot: RatesPracticeSlot,
): RatesRetryRecord | null {
  if (raw === null) return null;
  if (!hasExactKeys(raw, RETRY_KEYS)) return null;
  if (
    !isSafeMs(raw.atMs) ||
    !Number.isSafeInteger(raw.day) ||
    raw.day !== dayIndex(ist(raw.atMs)) ||
    raw.atMs < attempt.atMs ||
    typeof raw.submitted !== "string" ||
    canonicalAnswer(raw.submitted) !== raw.submitted ||
    typeof raw.correct !== "boolean" ||
    typeof raw.afterSolution !== "boolean"
  ) {
    return null;
  }
  if (attempt.correct) return null;
  if (raw.afterSolution && !slot.revealed) return null;
  const math = computeRateMath(problem);
  if (raw.correct !== (Number(raw.submitted) === math.answer)) return null;
  return {
    day: raw.day,
    atMs: raw.atMs,
    submitted: raw.submitted,
    correct: raw.correct,
    afterSolution: raw.afterSolution,
  };
}

function validateAttempt(
  raw: unknown,
  problem: RateProblem,
  slot: RatesPracticeSlot,
  expectedExposure: RatesExposureStatus,
  legacyMode: boolean,
): RatesAttemptRecord | null {
  if (raw === null) return null;
  if (!hasExactKeys(raw, legacyMode ? ATTEMPT_KEYS_LEGACY : ATTEMPT_KEYS)) return null;
  if (
    raw.itemId !== problem.id ||
    raw.itemVersion !== 1 ||
    !isSafeMs(raw.atMs) ||
    !Number.isSafeInteger(raw.day) ||
    raw.day !== dayIndex(ist(raw.atMs)) ||
    typeof raw.submitted !== "string" ||
    canonicalAnswer(raw.submitted) !== raw.submitted ||
    typeof raw.correct !== "boolean" ||
    typeof raw.assisted !== "boolean" ||
    !Number.isSafeInteger(raw.hintsUsed) ||
    (raw.hintsUsed !== 0 && raw.hintsUsed !== 1 && raw.hintsUsed !== 2) ||
    typeof raw.revealedBeforeAnswer !== "boolean" ||
    typeof raw.declaredGuess !== "boolean" ||
    typeof raw.repeatItem !== "boolean" ||
    typeof raw.independentEligible !== "boolean" ||
    typeof raw.independentSuccess !== "boolean"
  ) {
    return null;
  }
  if (slot.openedAtMs !== null && raw.atMs < slot.openedAtMs) return null;
  if (raw.hintsUsed !== slot.hintsUsed) return null;
  if (raw.revealedBeforeAnswer && !slot.revealed) return null;
  const math = computeRateMath(problem);
  const expectedCorrect = Number(raw.submitted) === math.answer;
  const expectedAssisted = raw.hintsUsed > 0 || raw.revealedBeforeAnswer;
  if (raw.correct !== expectedCorrect || raw.assisted !== expectedAssisted) return null;

  if (legacyMode) {
    const exposureStatus: RatesExposureStatus = raw.repeatItem ? "repeat" : "unknown";
    return {
      itemId: raw.itemId,
      itemVersion: 1,
      day: raw.day,
      atMs: raw.atMs,
      submitted: raw.submitted,
      correct: raw.correct,
      assisted: raw.assisted,
      hintsUsed: raw.hintsUsed,
      revealedBeforeAnswer: raw.revealedBeforeAnswer,
      declaredGuess: raw.declaredGuess,
      repeatItem: raw.repeatItem,
      exposureStatus,
      independentEligible: false,
      independentSuccess: false,
    };
  }

  if (
    typeof raw.exposureStatus !== "string" ||
    !VALID_EXPOSURE_STATUSES.includes(raw.exposureStatus as RatesExposureStatus)
  ) {
    return null;
  }
  const expectedRepeat = expectedExposure === "repeat";
  const expectedEligible =
    problem.role !== "coach" &&
    !expectedAssisted &&
    !raw.declaredGuess &&
    expectedExposure === "fresh";
  const expectedIndependent = expectedEligible && expectedCorrect;
  if (
    raw.exposureStatus !== expectedExposure ||
    raw.repeatItem !== expectedRepeat ||
    raw.independentEligible !== expectedEligible ||
    raw.independentSuccess !== expectedIndependent
  ) {
    return null;
  }
  return {
    itemId: raw.itemId,
    itemVersion: 1,
    day: raw.day,
    atMs: raw.atMs,
    submitted: raw.submitted,
    correct: raw.correct,
    assisted: raw.assisted,
    hintsUsed: raw.hintsUsed,
    revealedBeforeAnswer: raw.revealedBeforeAnswer,
    declaredGuess: raw.declaredGuess,
    repeatItem: raw.repeatItem,
    exposureStatus: expectedExposure,
    independentEligible: raw.independentEligible,
    independentSuccess: raw.independentSuccess,
  };
}

function validateSlot(
  raw: unknown,
  problem: RateProblem,
  expectedExposure: RatesExposureStatus,
  maxAtMs: number,
  minOpenedAtMs: number,
  legacyMode: boolean,
): RatesPracticeSlot | null {
  if (!hasExactKeys(raw, SLOT_KEYS)) return null;
  if (
    raw.itemId !== problem.id ||
    !Number.isSafeInteger(raw.hintsUsed) ||
    (raw.hintsUsed !== 0 && raw.hintsUsed !== 1 && raw.hintsUsed !== 2) ||
    typeof raw.revealed !== "boolean"
  ) {
    return null;
  }
  let openedDay: number | null = null;
  let openedAtMs: number | null = null;
  if (raw.openedAtMs !== null || raw.openedDay !== null) {
    if (
      !isSafeMs(raw.openedAtMs) ||
      !Number.isSafeInteger(raw.openedDay) ||
      raw.openedDay !== dayIndex(ist(raw.openedAtMs)) ||
      raw.openedAtMs < minOpenedAtMs ||
      raw.openedAtMs > maxAtMs
    ) {
      return null;
    }
    openedDay = raw.openedDay;
    openedAtMs = raw.openedAtMs;
  } else if (raw.hintsUsed > 0 || raw.revealed || raw.firstAttempt !== null || raw.retry !== null) {
    return null;
  }
  const provisional: RatesPracticeSlot = {
    itemId: problem.id,
    openedDay,
    openedAtMs,
    hintsUsed: raw.hintsUsed,
    revealed: raw.revealed,
    firstAttempt: null,
    retry: null,
  };
  const firstAttempt = validateAttempt(raw.firstAttempt, problem, provisional, expectedExposure, legacyMode);
  if (raw.firstAttempt !== null && !firstAttempt) return null;
  if (firstAttempt && firstAttempt.atMs > maxAtMs) return null;
  if (raw.retry !== null && !firstAttempt) return null;
  const retry = firstAttempt ? validateRetry(raw.retry, problem, firstAttempt, provisional) : null;
  if (raw.retry !== null && !retry) return null;
  if (retry && retry.atMs > maxAtMs) return null;
  provisional.firstAttempt = firstAttempt;
  provisional.retry = retry;
  return provisional;
}

export function resumeRatesSession(rawInput: unknown): RatesResumeResult {
  if (!isPlainRecord(rawInput)) return fail("invalid_session", "Saved rates session is not an object.");
  const raw = rawInput as Record<string, unknown>;
  if (raw.version !== RATES_SESSION_VERSION || raw.schema !== RATES_SCHEMA) {
    return fail("unsupported_version", "Unsupported rates session version.");
  }
  const isCurrent = hasExactKeys(raw, SESSION_KEYS);
  const isLegacy = !isCurrent && hasExactKeys(raw, SESSION_KEYS_LEGACY);
  if (!isCurrent && !isLegacy) {
    return fail("invalid_session", "Saved rates session has missing or unexpected fields.");
  }
  if (raw.lessonId !== RATES_LESSON_ID) {
    return fail("invalid_session", "Unexpected lesson identifier.");
  }
  if (!Number.isSafeInteger(raw.seq) || Number(raw.seq) < 0) {
    return fail("invalid_session", "Invalid sequence number.");
  }
  if (
    !VALID_STAGES.includes(raw.stage as RatesStage) ||
    !VALID_STAGES.includes(raw.resumeStage as RatesStage) ||
    raw.stage !== raw.resumeStage ||
    typeof raw.paused !== "boolean"
  ) {
    return fail("invalid_session", "Invalid resume stage or pause flag.");
  }
  if (
    !isSafeMs(raw.startedAtMs) ||
    !isSafeMs(raw.lastAtMs) ||
    raw.lastAtMs < raw.startedAtMs ||
    !Number.isSafeInteger(raw.startedDay) ||
    !Number.isSafeInteger(raw.lastDay) ||
    raw.startedDay !== dayIndex(ist(raw.startedAtMs)) ||
    raw.lastDay !== dayIndex(ist(raw.lastAtMs))
  ) {
    return fail("invalid_session", "Invalid session timestamps.");
  }
  const source = validateSource(raw.source);
  if (!source) return fail("invalid_source", "Invalid session source reference.");
  if (
    raw.declaredGuess !== null &&
    !VALID_GUESSES.includes(raw.declaredGuess as RateGuess)
  ) {
    return fail("invalid_guess", "Invalid declared guess.");
  }
  if (!Array.isArray(raw.seenActionIds) || raw.seenActionIds.length > RATES_MAX_ACTION_IDS) {
    return fail("invalid_session", "Invalid action history.");
  }
  const seenIds = new Set<string>();
  for (const id of raw.seenActionIds) {
    if (typeof id !== "string" || !ACTION_ID_RE.test(id) || seenIds.has(id)) {
      return fail("invalid_session", "Invalid or duplicate action id.");
    }
    seenIds.add(id);
  }
  let sessionId: string;
  let exposure: RatesExposureContext;
  if (isCurrent) {
    if (typeof raw.sessionId !== "string" || !SESSION_ID_RE.test(raw.sessionId)) {
      return fail("invalid_session", "Invalid session identifier.");
    }
    sessionId = raw.sessionId;
    const validatedExposure = validateExposureContext(raw.exposure);
    if (!validatedExposure) {
      return fail("invalid_session", "Invalid session exposure history.");
    }
    exposure = validatedExposure;
  } else {
    const rec = rawInput as Record<string, unknown>;
    sessionId = `legacy-${Number(rec.startedAtMs).toString(36)}-${Number(rec.seq)}`;
    exposure = { status: "unknown", priorItemIds: [] };
  }
  const coachExposure = resolveExposureStatus("coach", SYNTHETIC_COACH_PROBLEM.id, source, exposure);
  const coach = validateSlot(raw.coach, SYNTHETIC_COACH_PROBLEM, coachExposure, raw.lastAtMs, raw.startedAtMs, isLegacy);
  if (!coach || coach.openedAtMs === null) {
    return fail("invalid_session", "Invalid coach practice state.");
  }
  const appMinMs = coach.firstAttempt ? coach.firstAttempt.atMs : raw.startedAtMs;
  const appExposure = resolveExposureStatus("application", SYNTHETIC_APPLICATION_PROBLEM.id, source, exposure);
  const application = validateSlot(
    raw.application,
    SYNTHETIC_APPLICATION_PROBLEM,
    appExposure,
    raw.lastAtMs,
    appMinMs,
    isLegacy,
  );
  if (!application) {
    return fail("invalid_session", "Invalid application practice state.");
  }
  if (!Array.isArray(raw.reviews) || raw.reviews.length > SYNTHETIC_REVIEW_PROBLEMS.length) {
    return fail("invalid_session", "Invalid review history.");
  }
  const stage = raw.stage as RatesStage;
  const guess = raw.declaredGuess as RateGuess | null;
  if (stage === "guess") {
    if (
      guess !== null ||
      coach.hintsUsed !== 0 ||
      coach.revealed ||
      coach.firstAttempt !== null ||
      coach.retry !== null ||
      application.openedAtMs !== null ||
      raw.reviews.length !== 0 ||
      raw.completedDay !== null ||
      raw.completedAtMs !== null ||
      raw.dueDay !== null ||
      raw.streak !== 0
    ) {
      return fail("invalid_session", "Contradictory state for guess stage.");
    }
  } else {
    if (guess === null) return fail("invalid_session", "Missing declared guess after guess stage.");
  }
  if (stage === "coach") {
    if (
      coach.firstAttempt !== null ||
      coach.retry !== null ||
      application.openedAtMs !== null ||
      raw.reviews.length !== 0 ||
      raw.completedDay !== null ||
      raw.completedAtMs !== null ||
      raw.dueDay !== null ||
      raw.streak !== 0
    ) {
      return fail("invalid_session", "Contradictory state for coach stage.");
    }
  }
  if (stage === "coach_feedback") {
    if (
      coach.firstAttempt === null ||
      application.openedAtMs !== null ||
      raw.reviews.length !== 0 ||
      raw.completedDay !== null ||
      raw.completedAtMs !== null ||
      raw.dueDay !== null ||
      raw.streak !== 0
    ) {
      return fail("invalid_session", "Contradictory state for coach feedback stage.");
    }
  }
  if (stage === "application") {
    if (
      coach.firstAttempt === null ||
      application.openedAtMs === null ||
      application.firstAttempt !== null ||
      application.retry !== null ||
      raw.reviews.length !== 0 ||
      raw.completedDay !== null ||
      raw.completedAtMs !== null ||
      raw.dueDay !== null ||
      raw.streak !== 0
    ) {
      return fail("invalid_session", "Contradictory state for application stage.");
    }
  }
  if (stage === "application_feedback") {
    if (
      coach.firstAttempt === null ||
      application.firstAttempt === null ||
      raw.reviews.length !== 0 ||
      raw.completedDay !== null ||
      raw.completedAtMs !== null ||
      raw.dueDay !== null ||
      raw.streak !== 0
    ) {
      return fail("invalid_session", "Contradictory state for application feedback stage.");
    }
  }
  let completedDay: number | null = null;
  let completedAtMs: number | null = null;
  let expectedStreak = 0;
  let expectedDueDay: number | null = null;
  const reviews: RatesPracticeSlot[] = [];
  if (stage === "summary" || stage === "review" || stage === "review_feedback") {
    if (coach.firstAttempt === null || application.firstAttempt === null) {
      return fail("invalid_session", "Completed summary requires coach and application attempts.");
    }
    if (
      !isSafeMs(raw.completedAtMs) ||
      !Number.isSafeInteger(raw.completedDay) ||
      raw.completedDay !== dayIndex(ist(raw.completedAtMs)) ||
      raw.completedAtMs < application.firstAttempt.atMs ||
      raw.completedAtMs > raw.lastAtMs
    ) {
      return fail("invalid_session", "Invalid completion timestamp.");
    }
    completedDay = raw.completedDay;
    completedAtMs = raw.completedAtMs;
    expectedDueDay = nextDueDay(completedDay, 0);
    let minMs = completedAtMs;
    const seenReviewIds = new Set<string>();
    for (let i = 0; i < raw.reviews.length; i++) {
      const rawSlot = raw.reviews[i];
      if (!isPlainRecord(rawSlot) || typeof rawSlot.itemId !== "string") {
        return fail("invalid_session", "Invalid review slot.");
      }
      const problem = SYNTHETIC_REVIEW_PROBLEMS.find((p) => p.id === rawSlot.itemId);
      if (!problem || seenReviewIds.has(problem.id)) {
        return fail("invalid_session", "Unknown or duplicate review item.");
      }
      seenReviewIds.add(problem.id);
      const revExposure = resolveExposureStatus("review", problem.id, source, exposure);
      const slot = validateSlot(rawSlot, problem, revExposure, raw.lastAtMs, minMs, isLegacy);
      if (!slot || slot.openedAtMs === null || slot.openedDay === null) {
        return fail("invalid_session", "Invalid review slot.");
      }
      if (slot.openedDay < expectedDueDay) {
        return fail("review_not_due", "Persisted review opened before its IST due date.");
      }
      const isLast = i === raw.reviews.length - 1;
      if (isLast && stage === "review") {
        if (slot.firstAttempt !== null || slot.retry !== null) {
          return fail("invalid_session", "Unanswered review stage already has an attempt.");
        }
      } else if (slot.firstAttempt === null) {
        return fail("invalid_session", "Completed review slot is missing its first attempt.");
      } else {
        expectedStreak = slot.firstAttempt.independentSuccess ? expectedStreak + 1 : 0;
        expectedDueDay = nextDueDay(slot.firstAttempt.day, expectedStreak);
        minMs = slot.retry ? slot.retry.atMs : slot.firstAttempt.atMs;
      }
      reviews.push(slot);
    }
    if (stage === "review" && reviews.length === 0) {
      return fail("invalid_session", "Review stage requires an active review slot.");
    }
    if (stage === "review_feedback" && (reviews.length === 0 || reviews.at(-1)!.firstAttempt === null)) {
      return fail("invalid_session", "Review feedback requires an attempted review.");
    }
    if (!isLegacy && (raw.streak !== expectedStreak || raw.dueDay !== expectedDueDay)) {
      return fail("invalid_session", "Persisted streak or due date disagrees with replayed history.");
    }
  }
  const session: RatesSession = {
    schema: RATES_SCHEMA,
    version: RATES_SESSION_VERSION,
    lessonId: RATES_LESSON_ID,
    sessionId,
    exposure,
    seq: Number(raw.seq),
    stage,
    paused: raw.paused,
    resumeStage: stage,
    source,
    startedDay: Number(raw.startedDay),
    startedAtMs: raw.startedAtMs,
    lastDay: Number(raw.lastDay),
    lastAtMs: raw.lastAtMs,
    declaredGuess: guess,
    coach,
    application,
    reviews,
    streak: expectedStreak,
    completedDay,
    completedAtMs,
    dueDay: expectedDueDay,
    seenActionIds: [...raw.seenActionIds],
  };
  return { ok: true, session };
}

function recordActionMeta(session: RatesSession, action: RatesAction, day: number) {
  session.seq++;
  session.lastAtMs = action.atMs;
  session.lastDay = day;
  if (action.actionId !== undefined) {
    session.seenActionIds = [...session.seenActionIds.slice(-(RATES_MAX_ACTION_IDS - 1)), action.actionId];
  }
}

export function advanceRatesSession(
  current: RatesSession,
  action: RatesAction,
): RatesActionResult {
  const checked = resumeRatesSession(current);
  if (!checked.ok) return checked;
  if (!isPlainRecord(action) || typeof action.type !== "string") {
    return fail("invalid_action", "Action must be an object with a type.");
  }
  if (!isSafeMs(action.atMs)) {
    return fail("invalid_time", "Action timestamp is invalid.");
  }
  if (action.expectedSeq !== undefined) {
    if (!Number.isSafeInteger(action.expectedSeq) || action.expectedSeq !== checked.session.seq) {
      return fail("stale_action_seq", "Action sequence number is stale.");
    }
  }
  if (action.actionId !== undefined) {
    if (typeof action.actionId !== "string" || !ACTION_ID_RE.test(action.actionId)) {
      return fail("invalid_action", "Invalid action identifier.");
    }
    if (checked.session.seenActionIds.includes(action.actionId)) {
      return fail("duplicate_action", "This action has already been applied.");
    }
  }
  const s = structuredClone(checked.session);
  if (action.atMs < s.lastAtMs) {
    return fail("clock_backdated", "Action timestamp is earlier than the last recorded event.");
  }
  const day = dayIndex(ist(action.atMs));

  if (action.type === "pause") {
    if (s.paused) return fail("duplicate_action", "Session is already paused.");
    s.paused = true;
    s.resumeStage = s.stage;
    recordActionMeta(s, action, day);
    return { ok: true, session: s };
  }
  if (action.type === "resume") {
    if (!s.paused) return fail("not_paused", "Session is not paused.");
    s.paused = false;
    s.stage = s.resumeStage;
    recordActionMeta(s, action, day);
    return { ok: true, session: s };
  }
  if (s.paused) {
    return fail("session_paused", "Resume the session before advancing.");
  }

  switch (action.type) {
    case "declare_guess": {
      if (s.stage !== "guess") return fail("wrong_stage", "Guess can only be declared before coaching.");
      if (!VALID_GUESSES.includes(action.value)) {
        return fail("invalid_guess", "Choose smaller, equal, larger or unsure.");
      }
      s.declaredGuess = action.value;
      s.stage = "coach";
      s.resumeStage = "coach";
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "hint": {
      if (s.stage !== "coach" && s.stage !== "application" && s.stage !== "review") {
        return fail("wrong_stage", "Hints are only available before submitting an answer.");
      }
      const slot = activeSlot(s)!;
      if (slot.hintsUsed >= 2) return fail("max_help_reached", "All hints for this step are already shown.");
      slot.hintsUsed = (slot.hintsUsed + 1) as 1 | 2;
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "reveal": {
      if (
        s.stage !== "coach" &&
        s.stage !== "coach_feedback" &&
        s.stage !== "application" &&
        s.stage !== "application_feedback" &&
        s.stage !== "review" &&
        s.stage !== "review_feedback"
      ) {
        return fail("wrong_stage", "Worked solution is not available at this stage.");
      }
      const slot = activeSlot(s)!;
      if (slot.revealed) return fail("already_revealed", "Worked solution is already revealed.");
      slot.revealed = true;
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "submit_answer": {
      if (s.stage !== "coach" && s.stage !== "application" && s.stage !== "review") {
        return fail("wrong_stage", "An answer has already been recorded for this step.");
      }
      if (action.guess !== undefined && typeof action.guess !== "boolean") {
        return fail("invalid_action", "Guess flag must be boolean.");
      }
      const submitted = canonicalAnswer(action.value);
      if (submitted === null) {
        return fail("invalid_answer", "Enter a whole number from 0 to 999999.");
      }
      const problem = activeProblem(s)!;
      const slot = activeSlot(s)!;
      const math = computeRateMath(problem);
      const declaredGuess = action.guess === true;
      const exposureStatus = resolveExposureStatus(problem.role, problem.id, s.source, s.exposure);
      const repeatItem = exposureStatus === "repeat";
      const assisted = slot.hintsUsed > 0 || slot.revealed;
      const independentEligible =
        problem.role !== "coach" && !assisted && !declaredGuess && exposureStatus === "fresh";
      const correct = Number(submitted) === math.answer;
      slot.firstAttempt = {
        itemId: problem.id,
        itemVersion: 1,
        day,
        atMs: action.atMs,
        submitted,
        correct,
        assisted,
        hintsUsed: slot.hintsUsed,
        revealedBeforeAnswer: slot.revealed,
        declaredGuess,
        repeatItem,
        exposureStatus,
        independentEligible,
        independentSuccess: independentEligible && correct,
      };
      if (s.stage === "coach") s.stage = "coach_feedback";
      else if (s.stage === "application") s.stage = "application_feedback";
      else {
        s.streak = slot.firstAttempt.independentSuccess ? s.streak + 1 : 0;
        s.dueDay = nextDueDay(day, s.streak);
        s.stage = "review_feedback";
      }
      s.resumeStage = s.stage;
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "retry": {
      if (
        s.stage !== "coach_feedback" &&
        s.stage !== "application_feedback" &&
        s.stage !== "review_feedback"
      ) {
        return fail("wrong_stage", "Retry is only available after a first attempt.");
      }
      const slot = activeSlot(s)!;
      const attempt = slot.firstAttempt!;
      if (attempt.correct) return fail("retry_unavailable", "First attempt already matched the key.");
      if (slot.retry !== null) return fail("duplicate_retry", "A retry has already been recorded.");
      const submitted = canonicalAnswer(action.value);
      if (submitted === null) {
        return fail("invalid_answer", "Enter a whole number from 0 to 999999.");
      }
      const math = computeRateMath(activeProblem(s)!);
      slot.retry = {
        day,
        atMs: action.atMs,
        submitted,
        correct: Number(submitted) === math.answer,
        afterSolution: slot.revealed,
      };
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "continue": {
      if (s.stage === "coach_feedback") {
        s.stage = "application";
        s.resumeStage = "application";
        s.application.openedDay = day;
        s.application.openedAtMs = action.atMs;
      } else if (s.stage === "application_feedback") {
        s.stage = "summary";
        s.resumeStage = "summary";
        s.completedDay = day;
        s.completedAtMs = action.atMs;
        s.dueDay = nextDueDay(day, 0);
      } else if (s.stage === "review_feedback") {
        s.stage = "summary";
        s.resumeStage = "summary";
      } else {
        return fail("wrong_stage", "Cannot continue from this stage.");
      }
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "start_review": {
      if (s.stage !== "summary") {
        return fail("wrong_stage", "Reviews can only start from the summary stage.");
      }
      if (s.dueDay === null || day < s.dueDay) {
        return fail("review_not_due", "This review is not due yet under the IST calendar-day schedule.");
      }
      const pool = evaluateReviewPool(s, true);
      if (!pool.nextFreshProblem) {
        return fail(
          "no_fresh_review_variant",
          s.exposure.status === "unknown"
            ? "Prior exposure is unknown, so no review variant can be offered as fresh."
            : "All fresh synthetic review variants have been used.",
        );
      }
      s.reviews.push(emptySlot(pool.nextFreshProblem.id, day, action.atMs));
      s.stage = "review";
      s.resumeStage = "review";
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    case "start_practice_review": {
      if (s.stage !== "summary") {
        return fail("wrong_stage", "Practice reviews can only start from the summary stage.");
      }
      if (s.dueDay === null || day < s.dueDay) {
        return fail("review_not_due", "This review is not due yet under the IST calendar-day schedule.");
      }
      const pool = evaluateReviewPool(s, true);
      if (pool.nextFreshProblem) {
        return fail("wrong_stage", "Fresh review variants remain; use start_review.");
      }
      if (!pool.nextRepeatProblem) {
        return fail("no_fresh_review_variant", "All synthetic review variants have already been used in this session.");
      }
      s.reviews.push(emptySlot(pool.nextRepeatProblem.id, day, action.atMs));
      s.stage = "review";
      s.resumeStage = "review";
      recordActionMeta(s, action, day);
      return { ok: true, session: s };
    }
    default:
      return fail("invalid_action", "Unknown rates lesson action.");
  }
}

function buildDueInfo(session: RatesSession, atMs: number): RatesDueInfo {
  const todayDay = dayIndex(ist(atMs));
  const todayDateIst = ist(atMs);
  const lastCompletedReview = [...session.reviews]
    .reverse()
    .find((r) => r.firstAttempt !== null)?.firstAttempt;
  const referenceMs = lastCompletedReview?.atMs ?? session.completedAtMs;
  const hoursElapsed =
    referenceMs === null ? null : Math.max(0, Math.floor((atMs - referenceMs) / MS_PER_HOUR));
  const twentyFourHoursElapsed = referenceMs === null ? null : atMs - referenceMs >= 24 * MS_PER_HOUR;
  return {
    policy: "ist_calendar_day",
    dueDay: session.dueDay,
    dueDateIst: session.dueDay === null ? null : dateFromDay(session.dueDay),
    todayDay,
    todayDateIst,
    calendarDayReady: session.dueDay !== null && todayDay >= session.dueDay,
    twentyFourHoursElapsed,
    hoursElapsed,
  };
}

function buildVisual(problem: RateProblem, showBlockValues: boolean): RatesVisual {
  const math = computeRateMath(problem);
  const displayBlocks = Math.max(math.totalBlocks, math.hourBlocks);
  const projectedBlocks = Math.max(0, math.hourBlocks - math.totalBlocks);
  const excessBlocks = Math.max(0, math.totalBlocks - math.hourBlocks);
  const blocks: RatesVisualBlock[] = Array.from({ length: displayBlocks }, (_, i) => {
    const index = i + 1;
    const minutesStart = i * math.blockMinutes;
    const minutesEnd = index * math.blockMinutes;
    const inOneHour = index <= math.hourBlocks;
    const role: RatesBlockRole =
      index > math.totalBlocks ? "projected" : inOneHour ? "observed" : "excess";
    const value = showBlockValues ? math.blockQuantity : null;
    const text = showBlockValues ? `${math.blockQuantity} ${problem.quantityUnit}` : "?";
    const roleText =
      role === "projected"
        ? "projected to complete one hour"
        : role === "excess"
          ? "observed, outside one-hour target"
          : "observed, inside one-hour target";
    const ariaLabel = showBlockValues
      ? `Block ${index} of ${displayBlocks}, ${minutesStart} to ${minutesEnd} minutes, ${math.blockQuantity} ${problem.quantityUnit}, ${roleText}`
      : `Block ${index} of ${displayBlocks}, ${minutesStart} to ${minutesEnd} minutes, ${roleText}, value hidden`;
    return {
      index,
      label: `Block ${index} of ${displayBlocks}`,
      role,
      minutesStart,
      minutesEnd,
      minutes: math.blockMinutes,
      inOneHour,
      value,
      unit: problem.quantityUnit,
      text,
      ariaLabel,
    };
  });
  const scaleLabel =
    projectedBlocks > 0
      ? `${displayBlocks} equal ${math.blockMinutes}-minute blocks (${math.totalBlocks} observed plus ${projectedBlocks} projected to make 1 hour)`
      : excessBlocks > 0
        ? `${displayBlocks} equal ${math.blockMinutes}-minute blocks (${math.hourBlocks} inside 1 hour, ${excessBlocks} excess beyond 1 hour)`
        : `${displayBlocks} equal ${math.blockMinutes}-minute blocks (${math.hourBlocks} observed = 1 hour)`;
  const summaryText = showBlockValues
    ? `${scaleLabel}. Each ${math.blockMinutes}-minute block is ${math.blockQuantity} ${problem.quantityUnit}. One hour uses ${math.hourBlocks} blocks.`
    : `${scaleLabel}. Values are hidden until revealed.`;
  return {
    totalBlocks: math.totalBlocks,
    hourBlocks: math.hourBlocks,
    displayBlocks,
    observedBlocks: math.totalBlocks,
    projectedBlocks,
    excessBlocks,
    blockMinutes: math.blockMinutes,
    scaleLabel,
    keyboardNote: `Use Tab or arrow keys to move through the ${displayBlocks} equal ${math.blockMinutes}-minute blocks. The first ${math.hourBlocks} blocks make one hour.`,
    summaryText,
    blocks,
  };
}

function buildSolution(problem: RateProblem): RatesSolution {
  const math = computeRateMath(problem);
  const plainText = `${math.blockSumText} (${math.rateText}). Alternative: ${math.alternativeText}.`;
  return {
    answer: math.answer,
    rateText: math.rateText,
    blockSumText: math.blockSumText,
    alternativeText: math.alternativeText,
    direction: math.direction,
    expectedGuess: math.expectedGuess,
    plainText,
  };
}

export function classifyRevealChronology(
  slot: RatesPracticeSlot,
  opts?: { disputed?: boolean },
): RatesChronologyStatus {
  if (opts?.disputed) return "disputed_unresolved";
  if (!slot.firstAttempt) return slot.revealed ? "known_reveal_first" : "known_unrevealed";
  if (slot.firstAttempt.revealedBeforeAnswer) return "known_reveal_first";
  if (slot.revealed) return "historical_ambiguous";
  return "known_answer_first";
}

function isSlotDisputed(
  dispute: RatesDisputeInfo | null,
  slotKey: string,
  itemId: string,
): boolean {
  if (!dispute || dispute.status !== "unresolved") return false;
  return (
    dispute.slots.includes(slotKey) ||
    (slotKey.startsWith("review:") && dispute.slots.includes("review")) ||
    dispute.itemIds.includes(itemId)
  );
}

function evaluateReviewPool(
  session: RatesSession,
  calendarDayReady: boolean,
  dispute: RatesDisputeInfo | null = null,
) {
  const exposedIds = new Set<string>([
    ...session.exposure.priorItemIds,
    session.coach.itemId,
    session.application.itemId,
    ...session.reviews.map((r) => r.itemId),
    ...(session.source.kind === "lap" && session.source.reusesCoachItem
      ? [SYNTHETIC_COACH_PROBLEM.id]
      : []),
  ]);
  const inSessionIds = new Set(session.reviews.map((r) => r.itemId));
  const freshEligible =
    session.exposure.status === "known"
      ? SYNTHETIC_REVIEW_PROBLEMS.filter((p) => !exposedIds.has(p.id))
      : [];
  const nextFreshProblem = freshEligible[0] ?? null;
  const nextRepeatProblem =
    SYNTHETIC_REVIEW_PROBLEMS.find((p) => !inSessionIds.has(p.id)) ?? null;
  const freshReviewsRemaining = freshEligible.length;
  let reviewAvailability: RatesReviewAvailability;
  if (dispute?.status === "unresolved") reviewAvailability = "unresolved_conflict";
  else if (session.completedDay === null) reviewAvailability = "not_ready";
  else if (session.paused) reviewAvailability = "paused";
  else if (session.stage === "review" || session.stage === "review_feedback")
    reviewAvailability = "in_review";
  else if (session.exposure.status === "unknown")
    reviewAvailability = "unknown_exposure";
  else if (freshReviewsRemaining === 0) reviewAvailability = "exhausted";
  else if (!calendarDayReady) reviewAvailability = "not_due";
  else reviewAvailability = "fresh_available";
  const atSummary =
    dispute?.status !== "unresolved" &&
    session.stage === "summary" &&
    !session.paused &&
    calendarDayReady;
  const canStartReview = atSummary && nextFreshProblem !== null;
  const canStartPracticeReview =
    atSummary && nextFreshProblem === null && nextRepeatProblem !== null;
  return {
    freshEligible,
    freshReviewsRemaining,
    nextFreshProblem,
    nextRepeatProblem,
    reviewAvailability,
    canStartReview,
    canStartPracticeReview,
  };
}

export function deriveRatesEvidence(
  session: RatesSession,
  atMs = Date.now(),
  options?: RatesViewOptions,
): RatesEvidence {
  const dispute = options?.dispute?.status === "unresolved" ? options.dispute : null;
  const safeNow = isSafeMs(atMs) ? Math.max(atMs, session.lastAtMs) : session.lastAtMs;
  const due = buildDueInfo(session, safeNow);
  const pool = evaluateReviewPool(session, due.calendarDayReady, dispute);
  const coachDisputed = isSlotDisputed(dispute, "coach", session.coach.itemId);
  const appDisputed = isSlotDisputed(dispute, "application", session.application.itemId);
  const coachAttempt = session.coach.firstAttempt;
  const appAttempt = session.application.firstAttempt;
  const reviewAttempts = session.reviews
    .map((r) => ({
      slot: r,
      attempt: r.firstAttempt,
      disputed: isSlotDisputed(dispute, `review:${r.itemId}`, r.itemId),
    }))
    .filter(
      (x): x is { slot: RatesPracticeSlot; attempt: RatesAttemptRecord; disputed: boolean } =>
        x.attempt !== null,
    );
  const recallDisputedCount = reviewAttempts.filter((x) => x.disputed).length;
  const recallIndependent = reviewAttempts.filter(
    (x) => !x.disputed && x.attempt.independentEligible,
  );
  const recallSuccesses = recallIndependent.filter((x) => x.attempt.independentSuccess);
  const appIndependent = !appDisputed && appAttempt?.independentEligible ? 1 : 0;
  const appSuccess = !appDisputed && appAttempt?.independentSuccess ? 1 : 0;
  const disputedAttempts = (appDisputed && appAttempt ? 1 : 0) + (coachDisputed && coachAttempt ? 1 : 0) + recallDisputedCount;
  const totalAttemptsRecorded =
    (coachAttempt ? 1 : 0) + (appAttempt ? 1 : 0) + reviewAttempts.length;
  const independentAttempts = appIndependent + recallIndependent.length;
  const independentSuccesses = appSuccess + recallSuccesses.length;
  const excludedAttempts = totalAttemptsRecorded - independentAttempts;

  // Recompute conservative streak & dueDay when any slot is disputed so disputed
  // answer-first credit never inflates streak or schedules a 3/7/14-day jump.
  let effectiveStreak = session.streak;
  let effectiveDueDay = session.dueDay;
  if (dispute) {
    effectiveStreak = 0;
    effectiveDueDay = session.completedDay === null ? null : nextDueDay(session.completedDay, 0);
    for (const r of reviewAttempts) {
      effectiveStreak = !r.disputed && r.attempt.independentSuccess ? effectiveStreak + 1 : 0;
      effectiveDueDay = nextDueDay(r.attempt.day, effectiveStreak);
    }
    if (reviewAttempts.length === 0 && session.reviews.some((r) => isSlotDisputed(dispute, `review:${r.itemId}`, r.itemId))) {
      effectiveStreak = 0;
      effectiveDueDay = session.lastDay;
    }
  }
  const effectiveDueDateIst = effectiveDueDay === null ? null : dateFromDay(effectiveDueDay);
  const effectiveCalendarReady =
    !dispute && effectiveDueDay !== null && due.todayDay >= effectiveDueDay;

  let status: RatesEvidence["status"];
  let summaryText: string;
  if (dispute) {
    status = "unresolved_conflict";
    summaryText =
      "Unresolved sync conflict detected. Disputed credit is withheld from score, streak, recall and scheduling until resolved. Both copies are preserved.";
  } else if (session.stage === "guess" && session.declaredGuess === null && !coachAttempt) {
    status = "not_started";
    summaryText = "No attempt recorded yet. Synthetic local practice only.";
  } else if (!appAttempt) {
    status = "in_progress";
    summaryText = "Guided practice is in progress. No independent application or recall evidence yet.";
  } else if (recallIndependent.length < 2) {
    status = "insufficient_evidence";
    summaryText =
      "Too little independent delayed-recall evidence yet. Repeats, hints, revealed answers, declared guesses and unknown exposure stay excluded.";
  } else {
    const lastTwo = recallIndependent.slice(-2);
    if (lastTwo.every((x) => x.attempt.independentSuccess)) {
      status = "emerging_recall";
      summaryText =
        "Last two independent delayed reviews matched the key. This synthetic local record does not diagnose ability or grant mastery.";
    } else {
      status = "needs_practice";
      summaryText =
        "At least one of the last two independent delayed reviews missed the key. Additional unassisted practice can help.";
    }
  }

  return {
    lessonId: RATES_LESSON_ID,
    sourceKind: session.source.kind,
    synthetic: true,
    blindAssessmentSafe: false,
    coach: {
      guess: session.declaredGuess,
      attempted: coachAttempt !== null,
      firstCorrect: coachAttempt?.correct ?? null,
      assisted: coachAttempt?.assisted ?? (session.coach.hintsUsed > 0 || session.coach.revealed),
      revealedBeforeAnswer: coachAttempt?.revealedBeforeAnswer ?? false,
      declaredGuess: coachAttempt?.declaredGuess ?? false,
      repeatItem: coachAttempt?.repeatItem ?? (session.source.kind === "lap" && session.source.reusesCoachItem),
      retried: session.coach.retry !== null,
      retryCorrected: session.coach.retry?.correct === true,
      retryAfterSolution: session.coach.retry?.afterSolution === true,
      countedAsIndependent: false,
    },
    application: {
      attempted: appAttempt !== null,
      firstCorrect: appAttempt?.correct ?? null,
      exposureStatus:
        appAttempt?.exposureStatus ??
        resolveExposureStatus("application", SYNTHETIC_APPLICATION_PROBLEM.id, session.source, session.exposure),
      independentEligible: !appDisputed && (appAttempt?.independentEligible ?? false),
      independentSuccess: !appDisputed && (appAttempt?.independentSuccess ?? false),
      assisted: appAttempt?.assisted ?? (session.application.hintsUsed > 0 || session.application.revealed),
      revealedBeforeAnswer: appAttempt?.revealedBeforeAnswer ?? false,
      declaredGuess: appAttempt?.declaredGuess ?? false,
      disputed: appDisputed,
      retried: session.application.retry !== null,
      retryCorrected: session.application.retry?.correct === true,
      retryAfterSolution: session.application.retry?.afterSolution === true,
    },
    recall: {
      totalAttempts: reviewAttempts.length,
      independentAttempts: recallIndependent.length,
      independentSuccesses: recallSuccesses.length,
      assistedAttempts: reviewAttempts.filter((x) => x.attempt.assisted).length,
      revealedBeforeAnswerAttempts: reviewAttempts.filter((x) => x.attempt.revealedBeforeAnswer).length,
      declaredGuessAttempts: reviewAttempts.filter((x) => x.attempt.declaredGuess).length,
      repeatAttempts: reviewAttempts.filter((x) => x.attempt.repeatItem).length,
      unknownExposureAttempts: reviewAttempts.filter((x) => x.attempt.exposureStatus === "unknown").length,
      disputedAttempts: recallDisputedCount,
      retriedCount: reviewAttempts.filter((x) => x.slot.retry !== null).length,
      retryCorrectedCount: reviewAttempts.filter((x) => x.slot.retry?.correct === true).length,
      streak: effectiveStreak,
      nextDueDay: effectiveDueDay,
      nextDueDateIst: effectiveDueDateIst,
      reviewDuePolicy: "ist_calendar_day",
      calendarDayReady: effectiveCalendarReady,
      twentyFourHoursElapsed: due.twentyFourHoursElapsed,
      freshVariantsRemaining: pool.freshReviewsRemaining,
      reviewAvailability: pool.reviewAvailability,
    },
    totals: {
      independentAttempts,
      independentSuccesses,
      excludedAttempts,
      disputedAttempts,
    },
    disputed: dispute !== null,
    unresolvedSlots: dispute ? [...dispute.slots] : [],
    disputedItemIds: dispute ? [...dispute.itemIds] : [],
    chronology: {
      coach: classifyRevealChronology(session.coach, { disputed: coachDisputed }),
      application: classifyRevealChronology(session.application, { disputed: appDisputed }),
      reviews: session.reviews.map((r) => ({
        itemId: r.itemId,
        status: classifyRevealChronology(r, {
          disputed: isSlotDisputed(dispute, `review:${r.itemId}`, r.itemId),
        }),
      })),
    },
    status,
    summaryText,
    promotion: false,
    assessment: false,
  };
}

export function deriveRatesView(
  session: RatesSession,
  atMs = Date.now(),
  options?: RatesViewOptions,
): RatesView {
  const dispute = options?.dispute?.status === "unresolved" ? options.dispute : null;
  const safeNow = isSafeMs(atMs) ? Math.max(atMs, session.lastAtMs) : session.lastAtMs;
  const rawDue = session.completedDay === null ? null : buildDueInfo(session, safeNow);
  const pool = evaluateReviewPool(session, Boolean(rawDue?.calendarDayReady), dispute);
  const {
    freshReviewsRemaining,
    canStartReview,
    canStartPracticeReview,
    reviewAvailability,
  } = pool;
  const baseEv = dispute ? deriveRatesEvidence(session, safeNow, { dispute }) : null;
  const due =
    rawDue && dispute && baseEv
      ? {
          ...rawDue,
          dueDay: baseEv.recall.nextDueDay,
          dueDateIst: baseEv.recall.nextDueDateIst,
          calendarDayReady: false,
        }
      : rawDue;
  const base = {
    lessonId: RATES_LESSON_ID,
    schema: RATES_SCHEMA,
    version: RATES_SESSION_VERSION,
    seq: session.seq,
    stage: session.stage,
    paused: session.paused,
    resumeStage: session.resumeStage,
    synthetic: true as const,
    blindAssessmentSafe: false as const,
    declaredGuess: session.declaredGuess,
    due,
    freshReviewsRemaining,
    canStartReview,
    canStartPracticeReview,
    reviewAvailability,
    dispute,
  };

  if (session.stage === "guess") {
    const p = SYNTHETIC_COACH_PROBLEM;
    const prompt = `In one hour at this steady rate, will the distance be smaller, equal to, or larger than ${p.quantity} ${p.quantityUnit}?`;
    return {
      ...base,
      problem: {
        id: p.id,
        role: p.role,
        quantity: p.quantity,
        quantityUnit: p.quantityUnit,
        minutes: p.minutes,
        rateUnit: p.rateUnit,
        ...inputMeta(p),
        context: p.context,
        prompt,
      },
      guessOptions: [
        { id: "smaller", label: "Smaller", ariaLabel: `Smaller than ${p.quantity} ${p.quantityUnit}` },
        { id: "equal", label: "Equal", ariaLabel: `Equal to ${p.quantity} ${p.quantityUnit}` },
        { id: "larger", label: "Larger", ariaLabel: `Larger than ${p.quantity} ${p.quantityUnit}` },
        { id: "unsure", label: "Unsure", ariaLabel: "Unsure — show the time blocks next" },
      ],
      helpLevel: 0,
      hints: [],
      revealed: false,
      visual: null,
      solution: null,
      firstAttempt: null,
      retry: null,
      activeExposure: null,
      activeReviewKind: null,
      evidence: null,
      plainText: `${p.context} ${prompt} Choose smaller, equal, larger, or unsure.`,
      accessibleLabel: `Prediction step for ${p.quantity} ${p.quantityUnit} in ${p.minutes} minutes. Choose smaller, equal, larger, or unsure.`,
      availableActions: session.paused ? ["resume"] : ["declare_guess", "pause"],
    };
  }

  if (session.stage === "summary") {
    const evidence = baseEv ?? deriveRatesEvidence(session, safeNow, { dispute });
    const availableActions: RatesAction["type"][] = session.paused
      ? ["resume"]
      : dispute
        ? ["pause"]
        : canStartReview
          ? ["start_review", "pause"]
          : canStartPracticeReview
            ? ["start_practice_review", "pause"]
            : ["pause"];
    return {
      ...base,
      problem: null,
      guessOptions: null,
      helpLevel: 0,
      hints: [],
      revealed: false,
      visual: null,
      solution: null,
      firstAttempt: null,
      retry: null,
      activeExposure: null,
      activeReviewKind: null,
      evidence,
      plainText: (session.paused ? "Paused. " : "") + evidence.summaryText + (due?.dueDateIst ? ` Next review date: ${due.dueDateIst} IST.` : ""),
      accessibleLabel: `Scale to one hour summary. ${evidence.summaryText}`,
      availableActions,
    };
  }

  const p = activeProblem(session)!;
  const slot = activeSlot(session)!;
  const math = computeRateMath(p);
  const inFeedback =
    session.stage === "coach_feedback" ||
    session.stage === "application_feedback" ||
    session.stage === "review_feedback";

  const hints: string[] = [];
  if (session.stage === "coach" || session.stage === "coach_feedback") {
    if (slot.hintsUsed >= 1) {
      hints.push(
        `Split ${p.minutes} minutes into ${math.totalBlocks} equal ${math.blockMinutes}-minute blocks. One hour is ${math.hourBlocks} of those blocks. Divide ${p.quantity} ${p.quantityUnit} equally across the ${math.totalBlocks} blocks.`,
      );
    }
    if (slot.hintsUsed >= 2) {
      hints.push(
        `Each ${math.blockMinutes}-minute block represents ${math.blockQuantity} ${p.quantityUnit}. Combine the ${math.hourBlocks} blocks that make up one hour.`,
      );
    }
  } else {
    if (slot.hintsUsed >= 1) {
      hints.push(
        `Break ${p.minutes} minutes into equal chunks that also divide 60 minutes evenly.`,
      );
    }
    if (slot.hintsUsed >= 2) {
      hints.push(
        `${p.minutes} minutes is ${math.totalBlocks} equal ${math.blockMinutes}-minute blocks. One hour is ${math.hourBlocks} blocks. First find one block from ${p.quantity} ${p.quantityUnit}.`,
      );
    }
  }

  const showSolution =
    slot.revealed ||
    (inFeedback && (slot.firstAttempt?.correct === true || slot.retry !== null));
  const visual =
    session.stage === "coach"
      ? buildVisual(p, slot.hintsUsed >= 2 || slot.revealed)
      : showSolution
        ? buildVisual(p, true)
        : !inFeedback && slot.hintsUsed >= 2
          ? buildVisual(p, false)
          : null;
  const solution = showSolution ? buildSolution(p) : null;

  const availableActions: RatesAction["type"][] = session.paused
    ? ["resume"]
    : inFeedback
      ? [
          ...(!slot.firstAttempt!.correct && slot.retry === null ? (["retry"] as const) : []),
          ...(!slot.revealed ? (["reveal"] as const) : []),
          "continue",
          "pause",
        ]
      : [
          "submit_answer",
          ...(slot.hintsUsed < 2 ? (["hint"] as const) : []),
          ...(!slot.revealed ? (["reveal"] as const) : []),
          "pause",
        ];

  const meta = inputMeta(p);
  const activeExposure =
    slot.firstAttempt?.exposureStatus ??
    resolveExposureStatus(p.role, p.id, session.source, session.exposure);
  const activeReviewKind = p.role === "review" ? activeExposure : null;
  const roleLabel =
    p.role === "coach"
      ? "Guided example"
      : p.role === "application"
        ? activeExposure === "repeat"
          ? "Repeat practice application"
          : activeExposure === "unknown"
            ? "Practice application (prior exposure unknown)"
            : "Fresh application"
        : activeReviewKind === "repeat"
          ? "Repeat practice review"
          : activeReviewKind === "unknown"
            ? "Practice review (prior exposure unknown)"
            : "Delayed review";

  const plainText = inFeedback
    ? slot.firstAttempt!.correct
      ? `First answer recorded: ${slot.firstAttempt!.submitted} ${meta.inputUnit}. Matched the key.${solution ? " " + solution.plainText : ""}`
      : `First answer recorded: ${slot.firstAttempt!.submitted} ${meta.inputUnit}. Did not match the key.${slot.retry ? ` Retry recorded: ${slot.retry.submitted} ${meta.inputUnit}.` : " You can retry or reveal the worked solution."}${solution ? " " + solution.plainText : ""}`
    : `${p.context} ${p.prompt}${hints.length ? " " + hints.join(" ") : ""}`;

  const accessibleLabel = inFeedback
    ? `Feedback for ${p.quantity} ${p.quantityUnit} in ${p.minutes} minutes. First answer ${slot.firstAttempt!.submitted} ${meta.inputUnit}.`
    : `${roleLabel}: ${p.quantity} ${p.quantityUnit} in ${p.minutes} minutes. Enter a whole number for ${meta.inputUnit}.`;

  return {
    ...base,
    problem: {
      id: p.id,
      role: p.role,
      quantity: p.quantity,
      quantityUnit: p.quantityUnit,
      minutes: p.minutes,
      rateUnit: p.rateUnit,
      ...meta,
      context: p.context,
      prompt: p.prompt,
    },
    guessOptions: null,
    helpLevel: slot.hintsUsed,
    hints,
    revealed: slot.revealed,
    visual,
    solution,
    firstAttempt: slot.firstAttempt ? structuredClone(slot.firstAttempt) : null,
    retry: slot.retry ? structuredClone(slot.retry) : null,
    activeExposure,
    activeReviewKind,
    evidence: null,
    plainText,
    accessibleLabel,
    availableActions,
  };
}
