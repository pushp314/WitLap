import { recommendation, type Lap, type Profile, type Skill } from "./model.ts";

export type Drill = {
  id: string;
  skill: Skill;
  title: string;
  prompt: string;
  key: string;
  why: string;
  level: "Gentle" | "Core" | "Stretch";
  method?: string;
};
const rows: [
  string,
  Skill,
  Drill["level"],
  string,
  string,
  string,
  string,
  string?,
][] = [
  [
    "P1",
    "Numbers",
    "Core",
    "Change the pace",
    "A kiln makes 12 cups in 4 minutes. How many minutes for 27 cups?",
    "9",
    "It makes three cups per minute. Divide 27 by three.",
    "opAA",
  ],
  [
    "P2",
    "Reading",
    "Core",
    "Find the exception",
    "A pass covers the garden and pond. Boat hire costs extra. Is a walk beside the pond included?",
    "Yes",
    "The exception concerns boats, not access on foot.",
    "opAB",
  ],
  [
    "P3",
    "Numbers",
    "Core",
    "Count the empty places",
    "There are 45 cards in a rack with six rows of eight spaces. How many places are empty?",
    "3",
    "The rack holds 48. Take away 45.",
    "opAC",
  ],
  [
    "P4",
    "Logic",
    "Core",
    "Try the reverse",
    "All river badges are green. This badge is blue. Can it be a river badge?",
    "No",
    "A river badge must be green. Blue rules that out.",
    "opAD",
  ],
  [
    "P5",
    "Rates",
    "Core",
    "Convert the clock",
    "A scooter covers 15 km in 45 minutes. How many km/h is that?",
    "20",
    "45 minutes is three quarters of an hour. Multiply 15 by four thirds.",
    "opAE",
  ],
  [
    "S",
    "Logic",
    "Stretch",
    "One possible order",
    "R precedes T. K comes after R. Must T be last?",
    "No",
    "R, T, K satisfies both rules. A single counterexample is enough.",
  ],
  [
    "N1",
    "Numbers",
    "Gentle",
    "Build a pair",
    "Two trays hold six cups each. How many cups?",
    "12",
    "Two equal groups of six make twelve.",
  ],
  [
    "N2",
    "Numbers",
    "Stretch",
    "Reconstruct the total",
    "After giving away a quarter of her beads, Mina has 27 left. How many did she start with?",
    "36",
    "Three shares are 27, so one is nine. Four shares are 36.",
  ],
  [
    "R1a",
    "Reading",
    "Gentle",
    "Spot the limit",
    "The sign says up to four guests per table. May four sit together?",
    "Yes",
    "Up to four includes four.",
  ],
  [
    "R2a",
    "Reading",
    "Stretch",
    "Follow both rules",
    "Anyone over 12 may enter. The night tour also requires an adult companion. Can a 15-year-old take that tour alone?",
    "No",
    "The additional night condition still applies.",
  ],
  [
    "L1",
    "Logic",
    "Gentle",
    "Eliminate one",
    "A marker is red or blue. It is not blue. Is it red?",
    "Yes",
    "Only red remains.",
  ],
  [
    "T1",
    "Rates",
    "Gentle",
    "One minute",
    "A tap fills a 10 litre bucket in two minutes. Litres per minute?",
    "5",
    "Divide ten litres by two minutes.",
  ],
  [
    "T2",
    "Rates",
    "Stretch",
    "Include the pause",
    "A lift travels 60 metres in 10 seconds, pauses 5 seconds, then travels 40 metres in 5 seconds. Average metres per second including the pause?",
    "5",
    "100 metres over 20 seconds is five metres per second.",
  ],
];
export const drills = rows.map(
  ([id, skill, level, title, prompt, key, why, method]): Drill => ({
    id,
    skill,
    level,
    title,
    prompt,
    key,
    why,
    method,
  }),
);
export function next(l: Lap, p: Profile, inventory = drills) {
  const slot = recommendation(l);
  const drill = inventory.find((d) =>
    slot
      ? d.method === l.packet.cards[slot - 1].method &&
        d.skill === l.packet.cards[slot - 1].skill
      : d.id === "S",
  );
  return drill ? { drill, review: Object.hasOwn(p.practice, drill.id) } : null;
}

// Shadow cases only. No device profiling, estimates of ability or level writes.
export type Evidence = {
  skill: Skill;
  visit: number;
  family: string;
  first: "Yes" | "No" | "number";
  ok: boolean;
  assisted: boolean;
  fresh: boolean;
  core: boolean;
};
export function evaluate(rows: Evidence[], skill: Skill) {
  const sample = rows
    .filter((r) => r.skill === skill && r.core && r.fresh && !r.assisted)
    .slice(-5);
  const n = sample.length,
    correct = sample.filter((x) => x.ok).length;
  const full =
    n === 5 &&
    new Set(sample.map((r) => r.visit)).size >= 2 &&
    new Set(sample.map((r) => r.family)).size >= 3;
  const varied =
    !(skill === "Reading" || skill === "Logic") ||
    (["Yes", "No"] as const).every((v) =>
      sample.some((r) => r.ok && r.first === v),
    );
  const support =
    (n >= 2 && sample.slice(-2).every((r) => !r.ok)) || (full && correct <= 2);
  return {
    n,
    correct,
    full,
    varied,
    offer: support ? "Gentle" : "Core",
    status: support
      ? "Support available"
      : !full
        ? "Insufficient evidence"
        : !varied
          ? "One-sided answers"
          : correct >= 4
            ? "Check withheld"
            : "Stay with core",
    promotion: false,
    assessment: false,
  } as const;
}
export function example(kind: number) {
  const rows: Evidence[] = [0, 1, 2, 3, 4].map((i) => ({
    skill: "Reading",
    visit: i + 1,
    family: "f" + i,
    first: kind === 1 || i % 2 === 0 ? "Yes" : "No",
    ok: kind !== 0 || i < 3,
    assisted: kind === 3 && i > 1,
    fresh: true,
    core: true,
  }));
  return evaluate(rows, "Reading");
}
export function choose(p: Profile, skill: Skill, level: Drill["level"]) {
  return (
    drills.find(
      (d) =>
        d.skill === skill &&
        d.level === level &&
        !Object.hasOwn(p.practice, d.id),
    ) ?? null
  );
}
