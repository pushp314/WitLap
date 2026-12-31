import { validFocus, type Focus } from "../focus.ts";

export const skills = [
  "Numbers",
  "Reading",
  "Numbers",
  "Logic",
  "Rates",
] as const;
export type Skill = (typeof skills)[number];
export type Card = {
  id: string;
  version: number;
  slot: number;
  skill: Skill;
  level: string;
  method: string;
  prompt: string;
  passage: string | null;
  options: { id: string; label: string }[];
  key: string;
  unit: string | null;
  why: string;
  advice: {
    option_id: string;
    explanation: string;
    intended_correct: boolean;
  } | null;
};
export type Packet = {
  edition: 1;
  date: string;
  release: string;
  synthetic: true;
  cards: Card[];
};
export type Line = {
  first: string;
  final: string;
  reread: boolean;
  help: boolean;
};
export type Lap = {
  packet: Packet;
  phase: "ask" | "read" | "advice" | "review" | "done";
  lines: Line[];
  locked: string;
  reread: boolean;
  help: boolean;
};
export type Memory = {
  guided: boolean;
  help: boolean;
  correct: boolean[];
  revealed: boolean;
};
export type Profile = {
  schema: 1;
  revision: number;
  active: Lap | null;
  history: Lap[];
  focus: Focus[];
  practice: Record<string, { correct: boolean | null; assisted: boolean }>;
  guided: boolean;
  memory: Record<string, Memory>;
  lessons?: Record<string, "correct" | "revealed" | "tried" | "assisted">;
  studying?: { id: string; hidden: boolean; help: boolean };
};
export function blank(): Profile {
  return {
    schema: 1,
    revision: 0,
    active: null,
    history: [],
    focus: [],
    practice: {},
    guided: false,
    memory: {},
  };
}
export const dayIndex = (date: string) =>
  Date.parse(date + "T00:00:00Z") / 86400000;
export function ist(now = Date.now()) {
  return new Date(now + 19800000).toISOString().slice(0, 10);
}
function ensure(v: unknown): asserts v {
  if (!v) throw Error("Invalid V5 snapshot");
}
const plain = (s: unknown, max = 1200) =>
  typeof s === "string" &&
  s.length > 0 &&
  s.length <= max &&
  !/[<>\u0000-\u001f]/.test(s);
const positive = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0;
export function normalized(c: Card, v: unknown): string | null {
  if (typeof v !== "string") return null;
  return c.options.length
    ? c.options.some((o) => o.id === v)
      ? v
      : null
    : /^[0-9]{1,6}$/.test(v)
      ? String(Number(v))
      : null;
}
function fields(value: object, allowed: string) {
  ensure(Object.keys(value).sort().join(" ") === allowed);
}
export function validatePacket(p: Packet) {
  fields(p, "cards date edition release synthetic");
  ensure(
    p?.edition === 1 &&
      p.synthetic === true &&
      typeof p.release === "string" &&
      typeof p.date === "string" &&
      /^[a-f0-9]{64}$/.test(p.release) &&
      /^\d{4}-\d\d-\d\d$/.test(p.date) &&
      new Date(dayIndex(p.date) * 86400000).toISOString().slice(0, 10) ===
        p.date,
  );
  ensure(
    Array.isArray(p.cards) &&
      p.cards.length === 5 &&
      new Set(p.cards.map((c) => c.id)).size === 5,
  );
  p.cards.forEach((c, i) => {
    fields(
      c,
      "advice id key level method options passage prompt skill slot unit version why",
    );
    ensure(
      typeof c.id === "string" &&
        /^SIM-[A-Z0-9-]{1,50}$/.test(c.id) &&
        positive(c.version) &&
        c.slot === i + 1 &&
        skills[i] === c.skill &&
        ["Foundation", "Core", "Stretch"].includes(c.level) &&
        plain(c.method, 64) &&
        plain(c.prompt) &&
        plain(c.why),
    );
    ensure(i === 1 ? plain(c.passage) : c.passage === null);
    ensure(Array.isArray(c.options) && c.options.length === [4, 2, 0, 2, 0][i]);
    for (const option of c.options) fields(option, "id label");
    ensure(
      c.options.every(
        (o) =>
          typeof o.id === "string" &&
          /^[a-zA-Z][\w-]{0,63}$/.test(o.id) &&
          plain(o.label, 120),
      ),
    );
    ensure(
      new Set(c.options.map((o) => o.id)).size === c.options.length &&
        new Set(c.options.map((o) => o.label)).size === c.options.length,
    );
    if (c.options.length === 2)
      ensure(
        ["Yes", "No"].every((v) =>
          c.options.some((o) => o.id === v && o.label === v),
        ),
      );
    ensure(
      typeof c.key === "string" &&
        normalized(c, c.key) === c.key &&
        (c.options.length ? c.unit === null : plain(c.unit, 48)),
    );
    if (i === 0 || i === 3) {
      if (c.advice) fields(c.advice, "explanation intended_correct option_id");
      ensure(
        c.advice &&
          plain(c.advice.explanation) &&
          c.options.some((o) => o.id === c.advice?.option_id) &&
          c.advice.intended_correct === (c.advice.option_id === c.key),
      );
    } else ensure(c.advice === null);
  });
  return p;
}

// RC2 staging uses a bounded recovery snapshot. Never evict an original.
export const RESULT_LIMIT = 120;
export function start(p: Profile, packet: Packet) {
  ensure(p.history.length < RESULT_LIMIT);
  validatePacket(packet);
  ensure(!p.active && !p.history.some((h) => h.packet.date >= packet.date));
  p.active = {
    packet: structuredClone(packet),
    phase: "ask",
    lines: [],
    locked: "",
    reread: false,
    help: false,
  };
}
export function answer(l: Lap, input: string) {
  const c = l.packet.cards[l.lines.length];
  ensure(c && (l.phase === "ask" || l.phase === "advice"));
  const value = normalized(c, input);
  ensure(value !== null);
  if (l.phase === "ask" && c.advice) {
    l.locked = value;
    l.phase = "advice";
    return;
  }
  l.lines.push({
    first: l.locked || value,
    final: value,
    reread: l.reread,
    help: l.help,
  });
  l.locked = "";
  l.phase = "review";
  l.reread = false;
  l.help = false;
}
export function advance(p: Profile) {
  const l = p.active;
  ensure(l && l.phase === "review");
  if (l.lines.length === 5) {
    ensure(p.history.length < RESULT_LIMIT);
    l.phase = "done";
    p.history = [l, ...p.history];
    p.active = null;
  } else l.phase = l.lines.length === 1 ? "read" : "ask";
}
export function validateLap(l: Lap, archived = false) {
  validatePacket(l.packet);
  const n = l.lines.length;
  ensure(
    Array.isArray(l.lines) &&
      n <= 5 &&
      typeof l.reread === "boolean" &&
      typeof l.help === "boolean",
  );
  ensure(
    l.lines.every((r, i) => {
      const c = l.packet.cards[i];
      return (
        typeof r.first === "string" &&
        typeof r.final === "string" &&
        normalized(c, r.first) === r.first &&
        normalized(c, r.final) === r.final &&
        (!!c.advice || r.first === r.final) &&
        typeof r.help === "boolean" &&
        typeof r.reread === "boolean" &&
        (!r.reread || (i === 1 && r.help))
      );
    }),
  );
  ensure(
    archived
      ? l.phase === "done" && n === 5
      : l.phase === "review"
        ? n >= 1
        : l.phase === "read"
          ? n === 1
          : l.phase === "ask"
            ? n < 5
            : l.phase === "advice" && (n === 0 || n === 3),
  );
  ensure(
    l.phase === "advice"
      ? typeof l.locked === "string" &&
          normalized(l.packet.cards[n], l.locked) === l.locked
      : l.locked === "",
  );
  ensure(!l.reread || (n === 1 && l.phase === "ask" && l.help));
  return l;
}
export function validate(p: Profile) {
  ensure(
    p?.schema === 1 && Number.isSafeInteger(p.revision) && p.revision >= 0,
  );
  ensure(
    Array.isArray(p.history) &&
      p.history.length + (p.active ? 1 : 0) <= RESULT_LIMIT &&
      Array.isArray(p.focus) &&
      p.focus.length <= RESULT_LIMIT,
  );
  p.history.forEach((l, i) => {
    validateLap(l, true);
    if (i) ensure(p.history[i - 1].packet.date > l.packet.date);
  });
  if (p.active !== null) {
    validateLap(p.active);
    ensure(
      !p.history.length || p.active.packet.date > p.history[0].packet.date,
    );
  }
  ensure(
    p.focus.every(validFocus) &&
      new Set(p.focus.map((f) => f.day)).size === p.focus.length,
  );
  ensure(
    typeof p.guided === "boolean" &&
      p.practice &&
      typeof p.practice === "object" &&
      !Array.isArray(p.practice) &&
      p.memory &&
      typeof p.memory === "object" &&
      !Array.isArray(p.memory) &&
      Object.keys(p.practice).length <= 80 &&
      Object.keys(p.memory).length <= 3,
  );
  for (const [id, t] of Object.entries(p.practice))
    ensure(
      /^[A-Za-z0-9-]{1,32}$/.test(id) &&
        (t.correct === null || typeof t.correct === "boolean") &&
        typeof t.assisted === "boolean",
    );
  for (const [id, m] of Object.entries(p.memory))
    ensure(
      /^R1[123]$/.test(id) &&
        [m.guided, m.help, m.revealed].every((v) => typeof v === "boolean") &&
        Array.isArray(m.correct) &&
        m.correct.length === (m.revealed ? 0 : 2 + Number(id[2]) * 2) &&
        m.correct.every((v) => typeof v === "boolean"),
    );
  if (Object.hasOwn(p, "lessons")) {
    ensure(
      !!p.lessons &&
        typeof p.lessons === "object" &&
        !Array.isArray(p.lessons) &&
        Object.keys(p.lessons).length <= 51,
    );
    for (const [id, m] of Object.entries(p.lessons))
      ensure(
        /^(?:(?:R[1-4]|G[12]|A[1-6]|C[1-3])[1-3]|X[1-6])$/.test(id) &&
          ["correct", "revealed", "tried", "assisted"].includes(m),
      );
  }
  if (p.studying)
    ensure(
      /^R1[123]$/.test(p.studying.id) &&
        typeof p.studying.hidden === "boolean" &&
        typeof p.studying.help === "boolean",
    );
  return p;
}
export function recordFocus(p: Profile, f: Focus) {
  ensure(
    p.focus.length < RESULT_LIMIT &&
      validFocus(f) &&
      !p.focus.some((x) => x.day === f.day),
  );
  p.focus = [f, ...p.focus];
}
export function facts(l: Lap) {
  ensure(l.lines.length === 5);
  const gained: number[] = [],
    lost: number[] = [],
    changed: number[] = [],
    adopted: number[] = [];
  let initial = 0,
    final = 0,
    risk = 0;
  const bySkill: Record<string, [number, number]> = {};
  l.lines.forEach((r, i) => {
    const c = l.packet.cards[i],
      a = r.first === c.key,
      b = r.final === c.key;
    initial += +a;
    final += +b;
    const pair = (bySkill[c.skill] ??= [0, 0]);
    pair[0] += +b;
    pair[1]++;
    if (!a && b) gained.push(i + 1);
    if (a && !b) lost.push(i + 1);
    if (r.first !== r.final) changed.push(i + 1);
    if (a && c.advice && c.advice.option_id !== c.key) {
      risk++;
      if (c.advice.option_id === r.final) adopted.push(i + 1);
    }
  });
  return { initial, final, changed, gained, lost, adopted, risk, bySkill };
}
export function recommendation(l: Lap) {
  const f = facts(l);
  return (
    f.lost[0] ??
    l.lines.findIndex((r, i) => r.final !== l.packet.cards[i].key) + 1
  );
}
// For older, aggregate-only records there is no safe way to infer movement.
export function aggregateOnly(first: number, final: number) {
  ensure([first, final].every((n) => Number.isInteger(n) && n >= 0 && n <= 5));
  return {
    initial: first,
    final,
    changed: null,
    gained: null,
    lost: null,
    adopted_bad: null,
    skills_final: null,
    home_primary: "free_choice",
  };
}
export const label = (c: Card, id: string) =>
  c.options.find((o) => o.id === id)?.label ?? id + " " + (c.unit ?? "");
export function summary(l: Lap) {
  const f = facts(l);
  return [
    "First try " + f.initial + "/5     Final " + f.final + "/5",
    "Changes " +
      f.changed.length +
      "     Gained " +
      f.gained.length +
      "     Lost " +
      f.lost.length,
    "Matched incorrect advice after a correct first choice " +
      f.adopted.length +
      " of " +
      f.risk +
      " opportunities",
    ...Object.entries(f.bySkill).map(([k, v]) => k + " " + v.join("/")),
  ];
}
