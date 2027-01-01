// Versioned local practice, separate from official laps and first Focus scores.
// Event replay recomputes evidence. Never trust a client-provided progress total.
// Version 1 fixes the operands, keys, stage order and review intervals below.
export type Technique = {
  id: string;
  title: string;
  skill: string;
  objective: string;
  prerequisites: string[];
  factor: number;
  base: number;
  split: number;
  sample: number;
  odd: number;
  notebook: number;
  mental: number;
  story: number;
  storyText: string;
  unit: string;
};
const rows: Technique[] = [
  {
    id: "times25",
    title: "Multiply by 25",
    skill: "Mental maths",
    objective: "Use a quarter of 100 to multiply by 25.",
    prerequisites: ["Halve twice"],
    factor: 25,
    base: 100,
    split: 4,
    sample: 48,
    odd: 47,
    notebook: 62,
    mental: 76,
    story: 34,
    storyText:
      "A stall sells 34 sketchbooks for ₹25 each. How many rupees came in?",
    unit: "rupees",
  },
  {
    id: "times5",
    title: "Multiply by 5",
    skill: "Mental maths",
    objective: "Use half of ten to multiply by five.",
    prerequisites: ["Halving"],
    factor: 5,
    base: 10,
    split: 2,
    sample: 28,
    odd: 27,
    notebook: 37,
    mental: 64,
    story: 43,
    storyText:
      "A volunteer sets aside five badges for each of 43 teams. How many badges are needed?",
    unit: "badges",
  },
  {
    id: "times50",
    title: "Multiply by 50",
    skill: "Mental maths",
    objective: "Use half of a hundred to scale a quantity.",
    prerequisites: ["times5"],
    factor: 50,
    base: 100,
    split: 2,
    sample: 36,
    odd: 35,
    notebook: 53,
    mental: 82,
    story: 29,
    storyText:
      "A print room has 29 bundles. Each holds 50 sheets. How many sheets are there in all?",
    unit: "sheets",
  },
  {
    id: "times99",
    title: "Multiply by 99",
    skill: "Mental maths",
    objective: "Subtract one whole group from a hundred.",
    prerequisites: ["Multiply by 100", "Subtraction"],
    factor: 99,
    base: 100,
    split: 0,
    sample: 24,
    odd: 23,
    notebook: 39,
    mental: 56,
    story: 17,
    storyText:
      "Seventeen people each buy a ₹99 ticket. How many rupees do they spend altogether?",
    unit: "rupees",
  },
];
export const lessons: readonly Technique[] = rows;
export const lesson = (id: string) => {
  const found = lessons.find((x) => x.id === id);
  if (!found) throw Error("Unavailable technique");
  return found;
};
export const reviewGaps = [1, 3, 7, 14] as const; // Product hypothesis in local calendar days.
export const eventLimit = 768;
export const issues = [
  "Arithmetic slip",
  "Choosing the method",
  "Still unsure",
] as const;
export const confidence = ["Unmarked", "Guess", "Unsure", "Confident"] as const;
export type Stage =
  | "first"
  | "pip"
  | "notebook"
  | "mental"
  | "transfer"
  | "review"
  | "practice"
  | "summary";
export type Action =
  | "begin"
  | "hint"
  | "choices"
  | "answer"
  | "retry"
  | "reflect"
  | "next"
  | "predict"
  | "reveal"
  | "step"
  | "skip"
  | "review"
  | "practice"
  | "notebook"
  | "transfer";
export type Move = [
  day: number,
  action: Action,
  value?: number,
  certainty?: number,
];
export type Book = { version: 1; tracks: Record<string, Move[]> };
export const emptyBook = (): Book => ({ version: 1, tracks: {} });
export type Attempt = {
  stage: Stage;
  day: number;
  n: number;
  answer: number;
  firstCorrect: boolean;
  assisted: boolean;
  certainty: number;
  fresh: boolean;
  independent: boolean;
  hints: number;
  choices: boolean;
  retry?: number;
  issue?: number;
};
export type State = {
  stage: Stage;
  last: number | null;
  complete: boolean;
  due: number | null;
  n: number;
  step: number;
  hints: number;
  choices: boolean;
  answer: Attempt | null;
  history: Attempt[];
  streak: number;
  extra: number;
  reviews: number;
  explanation: boolean;
};
function assert(b: unknown): asserts b {
  if (!b) throw Error("Inconsistent learning history");
}
function integer(x: unknown, max = 999999) {
  return Number.isSafeInteger(x) && Number(x) >= 0 && Number(x) <= max;
}
export function numberAnswer(value: string) {
  return /^[0-9]{1,6}$/.test(value) ? Number(value) : null;
}
// Every changed rule should carry a new version. Reserve delayed problems
// separately, including from odd examples, notebook variants and visual demos.
export function variation(
  t: Technique,
  kind: "practice" | "review",
  index: number,
  hard: boolean,
) {
  assert(integer(index, eventLimit));
  // Small operands are reserved for lesson examples. Reviews and practice never
  // share an operand. Each skill has its own progression.
  if (kind === "review") return 101 + index * 4;
  return hard ? 302 + 4 * index : 104 + 4 * index;
}
export function problem(t: Technique, n: number) {
  assert(integer(n, 3999) && n >= 4);
  const whole = n * t.base,
    key = n * t.factor;
  const term = t.split ? "÷ " + t.split : "− " + n;
  const transform = t.split
    ? t.split === 4
      ? "a quarter"
      : "half"
    : "one fewer group";
  const rule = t.split
    ? t.factor + " = " + t.base + " ÷ " + t.split
    : "99 = 100 − 1";
  const why = t.split
    ? "Each group of " +
      t.factor +
      " is " +
      transform +
      " of " +
      t.base +
      ". Scale by " +
      t.base +
      " and divide by " +
      t.split +
      "."
    : "Each of the " +
      n +
      " groups is short by one. Take away " +
      n +
      " in total, not just one.";
  const first = n + " × " + t.base + " = " + whole;
  const second = whole + " " + term + " = " + key;
  const alternate = t.split
    ? n +
      " ÷ " +
      t.split +
      " = " +
      n / t.split +
      "  →  " +
      n / t.split +
      " × " +
      t.base +
      " = " +
      key
    : n + " × 90 + " + n + " × 9 = " + n * 90 + " + " + n * 9 + " = " + key;
  const gap =
    t.factor === 25 ? 25 : t.factor === 5 ? 5 : t.factor === 50 ? 50 : n;
  const index = (n + Math.floor(n / 4) + t.factor + 1) % 4;
  const options = Array.from({ length: 4 }, (_, i) => key + (i - index) * gap);
  return { n, whole, key, term, rule, why, first, second, alternate, options };
}
export const eligible = (a: Attempt) =>
  a.stage !== "notebook" && a.fresh && !a.assisted && a.certainty !== 1;
const solves = (s: Stage) => s !== "pip" && s !== "summary";
function advance(s: State, stage: Stage, n: number) {
  Object.assign(s, {
    stage,
    n,
    hints: 0,
    step: 0,
    choices: false,
    answer: null,
  });
}
function apply(s: State, t: Technique, m: Move) {
  assert(Array.isArray(m) && m.length >= 2 && m.length <= 4);
  const [day, action, value, certain] = m;
  assert(integer(day, 100000) && day >= (s.last ?? 0));
  assert((s.last === null) === (action === "begin"));
  const count =
    action === "answer"
      ? 4
      : ["step", "retry", "reflect", "predict"].includes(action)
        ? 3
        : 2;
  assert(
    m.length === count &&
      (count < 3 || integer(value)) &&
      (count < 4 || integer(certain, 3)),
  );
  s.last = day;
  const { stage, n, answer } = s;
  const q = problem(t, n);
  const open = solves(stage) && !answer;
  switch (action) {
    case "begin":
      break;
    case "hint":
      assert(open && s.hints < 3);
      s.hints++;
      break;
    case "choices":
      assert(open && stage !== "notebook" && !s.choices);
      s.choices = true;
      break;
    case "answer": {
      assert(
        open &&
          (stage !== "notebook" || s.step === 1) &&
          (!s.choices || q.options.includes(value!)),
      );
      const a: Attempt = {
        stage,
        n,
        day,
        answer: value!,
        firstCorrect: value === q.key,
        assisted: !!(s.hints || s.choices || stage === "notebook"),
        certainty: certain!,
        fresh: !s.history.some((x) => x.n === n),
        independent: false,
        hints: s.hints,
        choices: s.choices,
      };
      a.independent = eligible(a) && a.firstCorrect;
      s.history.push(a);
      s.answer = a;
      if (stage === "transfer" && !s.complete) {
        s.complete = true;
        s.due = day + reviewGaps[0];
      }
      if (stage === "review") {
        s.streak = a.independent ? s.streak + 1 : 0;
        s.due = day + reviewGaps[Math.min(s.streak, reviewGaps.length - 1)];
        s.reviews++;
      }
      break;
    }
    case "retry":
      assert(answer && !answer.firstCorrect && answer.retry === undefined);
      answer.retry = value;
      break;
    case "reflect":
      assert(
        answer &&
          !answer.firstCorrect &&
          answer.issue === undefined &&
          integer(value, issues.length - 1),
      );
      answer.issue = value;
      break;
    case "predict":
      assert(stage === "pip" && s.step === 0 && value === t.factor);
      s.step = 1;
      s.explanation = true;
      break;
    case "reveal":
      assert(stage === "pip" && s.step >= 1 && s.step < 3);
      s.step++;
      break;
    case "step":
      assert(open && stage === "notebook" && !s.step && value === q.whole);
      s.step = 1;
      break;
    case "skip":
      assert(stage === "notebook" && !answer);
      if (s.complete) advance(s, "summary", s.n);
      else advance(s, "mental", t.mental);
      break;
    case "next":
      assert(answer || (stage === "pip" && s.step === 3));
      if (stage === "first") advance(s, "pip", t.sample);
      else if (stage === "pip") advance(s, "notebook", t.notebook);
      else if (stage === "notebook" && !s.complete)
        advance(s, "mental", t.mental);
      else if (stage === "mental") advance(s, "transfer", t.story);
      else advance(s, "summary", n);
      break;
    case "transfer": {
      assert(stage === "summary" && s.complete);
      const index = s.history.filter((x) => x.stage === "transfer").length;
      advance(s, "transfer", 103 + 4 * (index - 1));
      break;
    }
    case "review":
      assert(
        stage === "summary" && s.complete && s.due !== null && day >= s.due,
      );
      advance(s, "review", variation(t, "review", s.reviews, true));
      break;
    case "practice":
    case "notebook": {
      assert(
        stage === "summary" ||
          (stage === "notebook" && answer && action === "notebook"),
      );
      const hard =
        s.history.some((a) => a.stage === "transfer" && a.independent) &&
        action !== "notebook" &&
        s.history.at(-1)?.independent === true;
      advance(s, action, variation(t, "practice", s.extra++, hard));
      break;
    }
    default:
      throw Error("Unknown step");
  }
}
export function replay(t: Technique, events: Move[] = []): State {
  assert(Array.isArray(events) && events.length <= eventLimit);
  const s: State = {
    stage: "first",
    n: t.sample,
    last: null,
    step: 0,
    hints: 0,
    choices: false,
    answer: null,
    history: [],
    due: null,
    complete: false,
    streak: 0,
    reviews: 0,
    extra: 0,
    explanation: false,
  };
  for (const m of events) apply(s, t, m);
  return s;
}
export function validateBook(raw: unknown): Book {
  const v = raw as Book;
  assert(
    v &&
      Object.hasOwn(v, "version") &&
      v.version === 1 &&
      Object.keys(v).length === 2 &&
      Object.hasOwn(v, "tracks") &&
      v.tracks &&
      typeof v.tracks === "object" &&
      !Array.isArray(v.tracks),
  );
  for (const [id, events] of Object.entries(v.tracks)) {
    assert(Array.isArray(events) && events.length > 0);
    replay(lesson(id), events);
  }
  return v;
}
export function record(book: Book, id: string, m: Move): Book {
  const events = [...(book.tracks[id] ?? []), m];
  replay(lesson(id), events);
  return { ...book, tracks: { ...book.tracks, [id]: events } };
}
export function progress(book: Book, day: number) {
  return lessons.map((t) => {
    const s = replay(t, book.tracks[t.id]),
      a = s.history.filter((x) => x.stage !== "notebook" && x.fresh);
    const count = (fn: (x: Attempt) => boolean) => a.filter(fn).length;
    return {
      id: t.id,
      title: t.title,
      started: s.last !== null,
      complete: s.complete,
      last: s.last,
      due: s.due,
      ready: s.due !== null && s.due <= day,
      active: s.last !== null && s.stage !== "summary",
      independent: count((x) => x.independent),
      independentTried: count(eligible),
      attempted: a.length,
      assisted: count((x) => x.assisted),
      transfer: count((x) => x.stage === "transfer" && x.independent),
      recall: count((x) => x.stage === "review" && x.independent),
      transferAttempts: count((x) => x.stage === "transfer"),
      reviewAttempts: count((x) => x.stage === "review"),
      guessed: count((x) => x.certainty === 1),
      retries: count((x) => x.retry !== undefined),
      corrected: count((x) => x.retry === t.factor * x.n),
      errors: a.flatMap((x) =>
        x.issue === undefined ? [] : [issues[x.issue]],
      ),
      hints: count((x) => x.hints > 0),
      confident: count((x) => x.certainty === 3),
      confidentMisses: count((x) => x.certainty === 3 && !x.firstCorrect),
      guided: s.history.filter((x) => x.stage === "notebook").length,
      explanation: s.explanation,
    };
  });
}
export function recommend(book: Book, day: number) {
  const rows = progress(book, day),
    recent = [...rows].sort((a, b) => (b.last ?? -1) - (a.last ?? -1));
  const open = recent.find((x) => x.active);
  const due = rows.filter((x) => x.ready).sort((a, b) => a.due! - b.due!)[0];
  const recentMiss = recent.find(
    (x) => x.complete && !x.transfer && x.attempted <= 3,
  );
  const row =
    open || due || recentMiss || rows.find((x) => !x.started) || recent.at(-1)!;
  const action = open
    ? "resume"
    : due
      ? "review"
      : row.started
        ? "practise"
        : "start";
  const reason = open
    ? "Carry on from the saved step."
    : due
      ? "Try a fresh question from memory."
      : recentMiss
        ? "Practise a new example before your next review."
        : row.started
          ? "Return to an earlier technique."
          : "Try the problem first, then explore it with Pip.";
  return { id: row.id, title: row.title, action, reason } as const;
}
