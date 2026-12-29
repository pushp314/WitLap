import {
  deck,
  cardsFor,
  newLap,
  newPlayer,
  resume,
  score,
  type Profile,
  type Lap,
} from "./game.ts";
import { validFocus, type Focus } from "./focus.ts";
import { report } from "./report.ts";

export const cues = [
  "Whenever I like",
  "After my morning drink",
  "Before I open AI",
  "Before my first scroll",
  "After I finish class",
];
export type Rating = "solo" | "help" | "again" | "reviewed";
export type Event = { id: number; day: number; rating: Rating };
export type Player = Profile & {
  sessions?: Event[];
  reviews?: { source: number; day: number; rating: Rating }[];
  cue?: number;
};
export const tracks = 5,
  size = 5;
export const total = tracks * size;
export const seen = (p: Player, id: number) =>
  p.sessions?.find((e) => e.id === id);
export function record(p: Player, id: number, rating: Rating, d: number) {
  p.sessions = [
    ...(p.sessions || []).filter((e) => e.id !== id),
    { id, rating, day: d },
  ];
}
export function recall(p: Player, d: number) {
  return p.history
    .flatMap((h) =>
      h.detail && !p.reviews?.some((r) => r.source === h.day)
        ? [{ due: h.day + 3, ready: d >= h.day + 3, card: report(h.detail) }]
        : [],
    )
    .sort((a, b) => a.due - b.due);
}
export function completeRecall(
  p: Player,
  source: number,
  rating: Rating,
  d: number,
) {
  if (!recall(p, d).some((r) => r.card.day === source && r.ready)) return;
  p.reviews = [...(p.reviews || []), { source, day: d, rating }].slice(-30);
}
// Rebuild a trusted shape. No remote object or practice text can enter markup.
function ensure(v: unknown): asserts v {
  if (!v) throw Error("Invalid WitLap progress file");
}
const number = (n: number, min: number, max: number) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const day = (d: number) => number(d, 0, 200000);
function lap(x: Lap): Lap {
  ensure(
    day(x.day) && number(x.pack, 0, 13) && typeof x.reopened === "boolean",
  );
  ensure(
    x.path === undefined ||
      (x.path &&
        x.path.edition === 1 &&
        number(x.path.level, 1, 3) &&
        typeof x.path.manual === "boolean"),
  );
  const cards = cardsFor(x);
  function answer(v: string, i: number) {
    const opts = cards[i]?.choices;
    return (
      i < 5 &&
      typeof v === "string" &&
      (opts ? opts.includes(v) : /^\d{1,6}$/.test(v))
    );
  }
  ensure(Array.isArray(x.lines) && x.lines.length <= 5);
  const lines = x.lines.map(({ first, last, reopened }, i) => {
    ensure(
      answer(first, i) &&
        answer(last, i) &&
        typeof reopened === "boolean" &&
        (cards[i].advice || first === last),
    );
    return { first, last, reopened };
  });
  const n = lines.length,
    phase = x.phase;
  ensure(
    (phase === "ask" && n < 5) ||
      (phase === "read" && n === 1) ||
      (phase === "review" && n > 0) ||
      (phase === "done" && n === 5) ||
      (phase === "advice" && answer(x.first, n) && cards[n].advice),
  );
  return {
    day: x.day,
    pack: x.pack,
    ...(x.path
      ? {
          path: {
            edition: 1 as const,
            level: x.path.level,
            manual: x.path.manual,
          },
        }
      : {}),
    lines,
    phase,
    first: phase === "advice" ? x.first : "",
    reopened: x.reopened,
  };
}
function focus(f: Focus | undefined, d: number) {
  if (!validFocus(f) || f.day !== d) return;
  return {
    day: d,
    a: { hit: f.a.hit, extra: f.a.extra },
    b: { hit: f.b.hit, extra: f.b.extra },
  };
}
export function parsePlayer(data: unknown, d: number): Player {
  const x = data as Player;
  ensure(
    x && day(x.start) && Array.isArray(x.history) && x.history.length <= 30,
  );
  const l = lap(x.lap);
  ensure(l.day >= x.start);
  const round = focus(x.round, l.day);
  const history = x.history.map((h, i) => {
    ensure(
      day(h.day) &&
        h.day <= l.day &&
        (!i || x.history[i - 1].day < h.day) &&
        number(h.initial, 0, 5) &&
        number(h.final, 0, 5),
    );
    let detail = h.detail ? lap(h.detail) : undefined;
    if (h.day === l.day && l.lines.length === 5)
      detail = { ...l, phase: "done" };
    ensure(!detail || (detail.phase === "done" && detail.day === h.day));
    return {
      ...(detail
        ? score(detail)
        : { day: h.day, initial: h.initial, final: h.final }),
      detail,
      round: h.day === l.day ? round : focus(h.round, h.day),
    };
  });
  const valid = (r: Rating) =>
    ["solo", "help", "again", "reviewed"].includes(r);
  ensure(
    !x.sessions || (Array.isArray(x.sessions) && x.sessions.length <= total),
  );
  ensure(!x.reviews || (Array.isArray(x.reviews) && x.reviews.length <= 30));
  const sessions = x.sessions?.map(({ id, day: d, rating }) => {
    ensure(number(id, 0, total - 1) && day(d) && valid(rating));
    return { id, day: d, rating };
  });
  const reviews = x.reviews?.map(({ source, day: d, rating }) => {
    ensure(day(source) && day(d) && source + 3 <= d && valid(rating));
    return { source, day: d, rating };
  });
  ensure(
    !sessions || new Set(sessions.map((e) => e.id)).size === sessions.length,
  );
  const p = {
    start: x.start,
    lap: l,
    round,
    history,
    sessions,
    reviews,
    cue: number(x.cue!, 0, cues.length - 1) ? x.cue : 0,
  };

  resume(p, d);
  return p;
}
export function example(d: number): Player {
  const p: Player = newPlayer(d - 7);
  for (let i = 0; i < 7; i++) {
    if (i === 2) continue;
    const l = newLap(d - 7 + i, i);
    l.phase = "done";
    l.lines = deck(i).map((c, j) => {
      const wrong =
        c.choices?.find((s) => s !== c.answer) ?? String(Number(c.answer) + 2);
      const first = [[0, 1, 2], [0, 4], [], [0, 3], [1, 2], [3], [0, 4]][
        i
      ].includes(j)
        ? wrong
        : c.answer;
      const last =
        c.advice && ((i + j) % 3 === 0 || i === 6) ? c.advice.answer : first;
      return { first, last, reopened: j === 1 && i === 4 };
    });
    p.history.push({ ...score(l), detail: l });
  }
  p.lap = newLap(d, 7);
  p.cue = 2;
  record(p, 0, "solo", d - 6);
  record(p, 5, "help", d - 4);
  record(p, 15, "reviewed", d - 1);
  completeRecall(p, d - 7, "solo", d - 4);
  return p;
}
export function changes(p: Player) {
  const rows = p.history.flatMap((h) =>
    h.detail ? report(h.detail).rows : [],
  );
  const useful = rows.filter(
    (r) => r.advice && !r.started && r.advice.answer === r.answer,
  );
  const risky = rows.filter(
    (r) => r.advice && r.started && r.advice.answer !== r.answer,
  );
  return {
    good: useful.filter((r) => r.correct).length,
    offered: useful.length,
    lost: risky.filter((r) => r.last === r.advice!.answer).length,
    traps: risky.length,
    decisions: rows.filter((r) => r.advice).length,
  };
}
