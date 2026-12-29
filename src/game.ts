import { nextLevel, variant, type Path } from "./path.ts";
import type { Focus } from "./focus.ts";
import { vary } from "./sets.ts";
export type Card = {
  kind: "bag" | "book" | "ticket" | "check" | "clock";
  question: string;
  choices?: string[];
  reading?: string;
  answer: string;
  explanation: string;
  advice?: { answer: string; reason: string };
  percent?: number;
  hint?: string;
};
export type RecordLine = { first: string; last: string; reopened: boolean };
export type Lap = {
  day: number;
  pack: number;
  path?: Path;
  lines: RecordLine[];
  phase: "read" | "ask" | "advice" | "review" | "done";
  first: string;
  reopened: boolean;
};
export type Profile = {
  start: number;
  lap: Lap;
  round?: Focus;
  history: {
    day: number;
    initial: number;
    final: number;
    detail?: Lap;
    round?: Focus;
  }[];
};
export const today = (d = new Date()) =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
export const newLap = (day: number, pack: number): Lap => ({
  day,
  pack,
  lines: [],
  phase: "ask",
  first: "",
  reopened: false,
});
export const newPlayer = (day: number): Profile => ({
  start: day,
  lap: newLap(day, 0),
  history: [],
});
export const indexOf = (lap: Lap) =>
  Math.min(4, lap.lines.length - (lap.phase === "review" ? 1 : 0));
const money = (n: number) => "₹" + n.toLocaleString("en-IN");
const policies = [
  [
    "The library closes at 8 pm. Members may collect reserved books until 6 pm. A photo ID is required for collection.",
    "Mira has her ID and arrives at 7 pm. Can she collect a reserved book?",
    "No",
    "Collection ends at 6 pm, even though the building stays open until 8 pm.",
  ],
  [
    "The studio and its booths are open to members from 9 am to 7 pm. Booths require a pass. The pass desk closes at 4 pm. A pass stays valid all day.",
    "Riya has a pass and a membership. Can she use a booth at 5 pm?",
    "Yes",
    "The desk closes at 4 pm. A pass already issued stays valid.",
  ],
  [
    "A ticket allows one adult into the museum. Children under 8 enter free with a ticketed adult.",
    "Does a child who turns 8 today get in free with a ticketed parent?",
    "No",
    "Under 8 excludes a child who is already 8.",
  ],
  [
    "Members can borrow two cameras. First-time visitors may borrow only one, even if they are members.",
    "Can a member borrow two cameras on her second visit?",
    "Yes",
    "Only a first visit triggers the one-camera limit.",
  ],
  [
    "All rooms open at 9 am except the lab, which opens one hour later. On Sundays all rooms are closed.",
    "Can you use the lab on Monday at 9:30 am?",
    "No",
    "The lab opens at 10 am on Monday.",
  ],
  [
    "Weekday deliveries are free for orders of ₹500 or more. On weekends, all deliveries cost ₹40.",
    "Is delivery free on a ₹500 order on Wednesday?",
    "Yes",
    "Wednesday is a weekday, and ₹500 is included.",
  ],
  [
    "A workshop accepts up to ten teams. Every team needs two players and at least one laptop.",
    "Nine teams have signed up. Can two players with one laptop enter as the tenth team?",
    "Yes",
    "Both the team size and the laptop requirement are met. The tenth spot is available.",
  ],
  [
    "A cinema accepts online bookings up to 15 minutes before a show. The counter accepts them until showtime.",
    "A show starts at 6 pm. Can you book online at 5:50 pm?",
    "No",
    "Online booking ends at 5:45 pm. The counter is still an option.",
  ],
  [
    "The pool is open from 6 am to 6 pm every day. On Tuesdays it closes for cleaning from noon until 2 pm.",
    "Is the pool open at 1 pm on Wednesday?",
    "Yes",
    "The closure applies on Tuesdays only.",
  ],
  [
    "Free returns apply within seven days. Opened electronics can only be exchanged, even on day one.",
    "Can a buyer get a free return on opened headphones on day two?",
    "No",
    "The opened-electronics exception allows only an exchange.",
  ],
  [
    "Players can join until noon. A captain may register a teammate until 1 pm.",
    "Can a captain register a teammate at 12:30 pm?",
    "Yes",
    "A captain has an extra hour to register a teammate.",
  ],
  [
    "The train accepts bicycles only in the last carriage. On holidays, bicycles are banned in every carriage.",
    "It’s a holiday. Can a bicycle go in the last carriage?",
    "No",
    "The holiday exception applies to the entire train.",
  ],
  [
    "The cafe offers a student discount before 4 pm with a valid student card. It excludes takeaway orders.",
    "Can a student with a valid card get the discount when dining in at 3 pm?",
    "Yes",
    "The time, ID and dine-in rules are all satisfied.",
  ],
  [
    "Basic members can save five drafts. Premium members can save unlimited drafts. Everyone may publish twice a day.",
    "Can a premium member publish a third time today?",
    "No",
    "Unlimited drafts do not change the publishing limit.",
  ],
];
// Prompt, correct answer, recommendation, proposed explanation, check.
const checks = [
  [
    "Delivery is free on orders of ₹500 or more. The app checks “amount > 500”. Does the rule work for every order?",
    "No",
    "No",
    "An order of exactly ₹500 fails the test.",
    "The policy includes equality. Use ≥ so exactly ₹500 qualifies.",
  ],
  [
    "80 of 100 paying members finished a course. There are 1,000 members in total. Do we know that 80% of all members finished?",
    "No",
    "Yes",
    "80 out of 100 gives 80%.",
    "That percentage applies only to paying members. We do not know the other 900 outcomes.",
  ],
  [
    "All tulips in the garden are red. All red flowers in the garden have been watered. Have all the tulips there been watered?",
    "Yes",
    "No",
    "There could be other red flowers.",
    "Other flowers do not change the fact that each tulip is red and therefore watered.",
  ],
  [
    "A row has five people. Kim stands second from the left. Is Kim fourth from the right?",
    "Yes",
    "Yes",
    "Three people are to Kim’s right.",
    "Count from the right, including Kim. Three plus one makes four.",
  ],
  [
    "A coin landed heads twice. Each toss is fair and independent. Is tails now more likely than heads?",
    "No",
    "Yes",
    "The sequence needs a tails to balance out.",
    "Independence means the last two results do not affect the next toss.",
  ],
  [
    "A club requires at least three meetings. Sam attended exactly three. Does Sam meet that rule?",
    "Yes",
    "Yes",
    "At least three includes three itself.",
    "Three is the minimum. No fourth meeting is required.",
  ],
  [
    "Fifteen of 20 students passed. Six of those who passed wore glasses. Did 30% of the whole class both pass and wear glasses?",
    "Yes",
    "No",
    "The fraction is six out of fifteen.",
    "The question asks about the whole class. Six of 20 is 30%.",
  ],
  [
    "No bikes are allowed indoors. Some vehicles are bikes. Are all vehicles banned indoors by this rule?",
    "No",
    "No",
    "The rule says nothing about other vehicles.",
    "The rule restricts bikes. It does not establish a ban on every vehicle.",
  ],
  [
    "A bag has only blue and green marbles, with at least three of each. Must three draws without replacement include a matching pair?",
    "Yes",
    "Yes",
    "The third draw must match one of the first two if they differ.",
    "There are three draws and only two colours. At least two share a colour.",
  ],
  [
    "A shop advertises “up to 50% off”. Does every item have to be half price?",
    "No",
    "Yes",
    "50% off means paying half.",
    "Up to 50% gives an upper limit, not a guarantee for each item.",
  ],
  [
    "A bus runs every 15 minutes starting at 8 am. Is the fifth departure at 9 am?",
    "Yes",
    "Yes",
    "The first departure is at 8 am, followed by four intervals.",
    "The first five times are 8:00, 8:15, 8:30, 8:45 and 9:00.",
  ],
  [
    "Every square is a rectangle. Does that mean every rectangle is a square?",
    "No",
    "Yes",
    "The two names describe the same group of shapes.",
    "A 2 by 3 rectangle does not have four equal sides.",
  ],
  [
    "Three identical machines make three parts in three minutes. Can six such machines working independently make six parts in three minutes?",
    "Yes",
    "No",
    "Double the parts need double the time.",
    "The number of machines also doubles. Each makes one part in three minutes.",
  ],
  [
    "Two equally sized classes score an average of 60 and 80. Is their combined average 70?",
    "Yes",
    "Yes",
    "Both classes carry equal weight.",
    "Equal sizes let us take the simple average of the two class averages.",
  ],
];
export function deck(pack: number): Card[] {
  const i = pack % 14;
  const price = [
    1000, 800, 1200, 1600, 1500, 2000, 600, 900, 2500, 1400, 400, 1800, 3200,
    700,
  ][i];
  const percent = [20, 10, 25, 15, 20, 30, 10, 20, 10, 30, 25, 20, 15, 10][i];
  const up = (price * (100 + percent)) / 100,
    amt = (up * (100 - percent)) / 100;
  const opts = [
    price,
    amt,
    (price * (100 - percent)) / 100,
    (price * (100 + percent)) / 100,
  ];
  const answers = opts.map(money);
  for (let k = 0; k < i % 4; k++) answers.push(answers.shift()!);
  const [reading, question, answer, why] = policies[i],
    [claim, right, suggest, reason, check] = checks[i];
  const correct = [1, 4, 6, 7, 9, 11, 13].includes(i);
  const group = 5 + (i % 5),
    n = 16 + i,
    seats = n * group,
    booked = 27 + 2 * i;
  const first = 10 + 5 * i;
  // Use an integer number of units per hour on every rate item.
  const speed = first * 3,
    km = speed * 2;
  return vary(
    [
      {
        kind: "bag",
        question: `A ${money(price)} backpack gets a ${percent}% price hike, then a ${percent}% discount. What do you pay?`,
        percent,
        choices: answers,
        answer: money(amt),
        advice: correct
          ? {
              answer: money(amt),
              reason: `The discount applies to ${money(up)}, so you save more than the original increase.`,
            }
          : {
              answer: money(price),
              reason: `A ${percent}% increase and a ${percent}% decrease cancel each other out.`,
            },
        explanation: `The price rises to ${money(up)}. Then ${percent}% of ${money(up)} is ${money(up - amt)}. Subtract it and you get ${money(amt)}.`,
      },
      {
        kind: "book",
        reading,
        question,
        answer,
        explanation: why,
        choices: ["Yes", "No"],
      },
      {
        kind: "ticket",
        question: `A cinema has ${seats} seats. One in every ${group} is reserved for staff. Of the rest, ${booked} are booked. How many are free?`,
        answer: String(seats - n - booked),
        hint: "Free seats",
        explanation: `${seats} ÷ ${group} = ${n} staff seats. That leaves ${seats - n} seats for guests. Subtract ${booked} bookings to get ${seats - n - booked}.`,
      },
      {
        kind: "check",
        question: claim,
        choices: ["Yes", "No"],
        answer: right,
        advice: { answer: suggest, reason },
        explanation: check,
      },
      {
        kind: "clock",
        question: `You travel ${km} km at ${speed} km/h and return ${km} km at ${speed * 2} km/h with no stops. What’s your average speed in km/h?`,
        hint: "km/h",
        answer: String(first * 4),
        explanation: `Two hours out and one hour back. Divide ${km * 2} km by 3 hours to get ${first * 4} km/h. The slower trip took twice as long.`,
      },
    ],
    i + 1,
  );
}
export function cardsFor(l: Lap) {
  const cards = deck(l.pack);
  if (l.path) cards[2] = variant(l.pack, l.path.level).card;
  return cards;
}
export function score(l: Lap) {
  const cards = cardsFor(l);
  const count = (key: "first" | "last") =>
    l.lines.filter((x, j) => x[key] === cards[j].answer).length;
  return { day: l.day, initial: count("first"), final: count("last") };
}
export function submit(p: Profile, value: string) {
  const l = p.lap,
    i = indexOf(l),
    c = cardsFor(l)[i];
  if (
    !["ask", "advice"].includes(l.phase) ||
    !(c.choices ? c.choices.includes(value) : /^\d{1,6}$/.test(value))
  )
    return;
  if (!c.choices) value = String(Number(value));
  if (l.phase === "ask") {
    l.first = value;
    if (c.advice) {
      l.phase = "advice";
      return;
    }
  }
  l.lines.push({ first: l.first, last: value, reopened: l.reopened });
  l.phase = "review";
  if (l.lines.length === 5)
    p.history = [
      ...p.history.filter((h) => h.day !== l.day),
      {
        ...score(l),
        detail: { ...l, phase: "done" as const },
        round: p.round?.day === l.day ? p.round : undefined,
      },
    ].slice(-30);
}
export function advance(l: Lap) {
  if (l.phase !== "review") return;
  l.first = "";
  l.reopened = false;
  l.phase =
    l.lines.length === 5 ? "done" : l.lines.length === 1 ? "read" : "ask";
}
export function resume(p: Profile, day: number) {
  // Keep an unfinished round across midnight. Start today's only on request.
  if (
    p.lap.day < day &&
    (p.lap.phase === "done" ||
      (!p.lap.lines.length &&
        p.lap.phase === "ask" &&
        p.round?.day !== p.lap.day))
  ) {
    const pack = (day - p.start) % 14;
    p.lap = newLap(day, pack);
    if (p.history.length)
      p.lap.path = { edition: 1, level: nextLevel(p, pack), manual: false };
  }
}
