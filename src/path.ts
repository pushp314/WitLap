import type { Card, Profile, Lap } from "./game.ts";

// Frozen v4 content, edition 1. Introduce a new edition for changes to grading.
export type Level = 1 | 2 | 3;
export type Path = { edition: 1; level: Level; manual: boolean };
export const levels = ["", "Gentle", "Standard", "Stretch"];
export const skillNames = ["Counting ranges", "Equal groups", "Work rates"];
export function nextLevel(p: Profile, pack: number): Level {
  let level: Level = 2,
    window: boolean[] = [];
  for (const { detail: l } of p.history) {
    if (
      !l?.path ||
      l.path.manual ||
      l.pack % 3 !== pack % 3 ||
      l.lines.length !== 5
    )
      continue;
    if (l.path.level !== level) {
      level = l.path.level;
      window = [];
    }
    const ok = l.lines[2].first === variant(l.pack, l.path.level).card.answer;
    window.push(ok);
    window = window.slice(-4);
    if (level > 1 && window.length >= 2 && !window.at(-1) && !window.at(-2)) {
      level = level === 3 ? 2 : 1;
      window = [];
    } else if (
      level < 3 &&
      window.length === 4 &&
      ok &&
      window.filter(Boolean).length >= 3
    ) {
      level = level === 1 ? 2 : 3;
      window = [];
    }
  }
  return level;
}
export function variant(pack: number, level: Level) {
  const i = pack % 3,
    t = pack + 2,
    a = 4 * t + 1,
    b = a + 9 + 2 * t,
    n = b - a + 1,
    k = 3 + (t % 4);
  const kind = "ticket" as const;
  let q: string, answer: number, why: string, hint: string, follow: string[];
  if (i === 0) {
    hint = "Tickets";
    q = `A roll has tickets ${a} through ${b}, including both ends. ${level === 1 ? "How many tickets are there?" : level === 2 ? `You sell ${t}. How many are left?` : `Tickets ${a + 1} through ${a + 3} are damaged. You sell ${t} undamaged tickets. How many usable tickets remain?`}`;
    answer = n - (level === 1 ? 0 : t) - (level === 3 ? 3 : 0);
    why =
      `Count both ends. ${b} − ${a} + 1 = ${n} tickets.` +
      (level > 1
        ? ` Subtract ${t} sold${level === 3 ? " and 3 damaged" : ""} to get ${answer}.`
        : "");
    follow = [
      "Count the gaps and add one.",
      `How many seats are numbered ${t} to ${2 * t + 4}, inclusive?`,
      `${t + 5}. There are ${t + 4} gaps plus the first seat.`,
    ];
  } else if (i === 1) {
    hint = "Badges";
    q = `There are ${t} boxes of ${k} badges each. ${level === 1 ? "How many badges in total?" : level === 2 ? `You give away ${t - 1} badges. How many remain?` : `Set aside one box. Give away two badges from each remaining box. How many are left outside the set-aside box?`}`;
    answer = [0, t * k, t * k - t + 1, (t - 1) * (k - 2)][level];
    why =
      level === 3
        ? `${t - 1} open boxes with ${k - 2} badges left in each give ${answer}.`
        : `${t} × ${k} = ${t * k} badges.` +
          (level === 2 ? ` Subtract ${t - 1} to get ${answer}.` : "");
    follow = [
      "Count groups and items per group separately.",
      `Each of ${t + 1} bags held 6 pears. One pear is removed from each. How many remain?`,
      `${(t + 1) * 5}. There are ${t + 1} groups of five.`,
    ];
  } else {
    hint = "Labels";
    q =
      level === 1
        ? `A printer makes ${t} labels per minute. How many in ${k} minutes?`
        : `Two printers each make ${t} labels per minute. ${level === 2 ? `Both run for ${k} minutes.` : `The first runs for ${k} minutes and the other for one minute less.`} How many labels in total?`;
    const m = level === 1 ? k : level === 2 ? k * 2 : k * 2 - 1;
    answer = t * m;
    why = `The total is ${m} printer-minutes. Multiply by ${t} labels per minute to get ${answer}.`;
    follow = [
      "Add the working time of identical machines.",
      `Two taps each fill ${t + 1} litres per minute. One runs for 2 minutes, the other for 3. Total litres?`,
      `${5 * (t + 1)} litres. Five tap-minutes at ${t + 1} litres per minute.`,
    ];
  }
  const card: Card = {
    kind,
    question: q,
    answer: String(answer),
    explanation: why,
    hint,
  };
  return { card, follow, title: skillNames[i] };
}
export function readingCheck(l: Lap) {
  const end = 12 + (l.pack % 8),
    now = end + (l.pack % 2 ? 1 : -1);
  return [
    "Separate the general rule from its exception.",
    `Desk ${l.pack + 1} closes at 21:00. Saturday collection ends at ${end}:00. Can you collect on Saturday at ${now}:00?`,
    `${now < end ? "Yes" : "No"}. The specific collection deadline is ${end}:00.`,
  ];
}
