import { variant, readingCheck } from "./path.ts";
import { cardsFor, score, type Lap } from "./game.ts";
import { byCard, limits, help } from "./evidence.ts";
import { focusResult, type Focus } from "./focus.ts";

export const dateLabel = (d: number) =>
  new Date(d * 86400000).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const titles = [
  [
    "Changing percentages",
    "Reverse a discount",
    "Price difference",
    "Voucher maths",
    "Tax and cost",
    "Remaining capacity",
    "Changing percentages",
    "Compare offers",
    "Profit on cost",
    "Stay in budget",
    "Mean weight",
    "Split a total",
    "Reverse a markup",
    "Changing percentages",
  ],
  Array(14).fill("Read the exception") as string[],
  [
    "Available seats",
    "Ticket prices",
    "Inclusive counting",
    "Closed rows",
    "Paid bookings",
    "Sharing a cost",
    "Occupied seats",
    "Available seats",
    "Recover a total",
    "Ticket refunds",
    "Inclusive counting",
    "Rows needed",
    "VIP seats",
    "Net sales",
  ],
  [
    "Delivery threshold",
    "Check the denominator",
    "Follow the logic",
    "Position in a row",
    "Independent events",
    "Minimum attendance",
    "Pick the right group",
    "Scope of a rule",
    "Matching colours",
    "A discount claim",
    "Count the first bus",
    "Reverse a claim",
    "Parallel machines",
    "Combine averages",
  ],
  [
    "Average speed",
    "Count departures",
    "Combined rates",
    "Playback speed",
    "Clock drift",
    "Average speed",
    "Working time",
    "Processing rate",
    "Printer output",
    "Playback and pauses",
    "Average pace",
    "Repeating intervals",
    "Parallel jobs",
    "Average speed",
  ],
];
const tips = [
  [
    "Start with the amount each percentage acts on. Write the new price before applying the discount.",
    "One day a price rises by 25%, then falls by 20%. What happens to ₹400?",
    "₹400. The price reaches ₹500, then loses ₹100.",
  ],
  [
    "Name the general rule and the exception separately. Hide the text and apply both to a new case.",
    "Members may enter until 8 pm. On Sundays, entry ends at 5 pm. Can a member enter at 6 pm on Sunday?",
    "No. The Sunday cutoff is 5 pm.",
  ],
  [
    "List the starting total. Subtract each group just once and check the units before answering.",
    "A workshop needs 30 paid places. It has 32 reservations, including 4 unpaid places. How many paid places are missing?",
    "2. Only 28 places are paid.",
  ],
  [
    "Look for one case that breaks a claim. For a threshold, test the exact boundary.",
    "A rule says “at least 8”. The code checks n > 8. Give the smallest whole number the code wrongly rejects.",
    "8. The rule includes equality. Use n ≥ 8.",
  ],
  [
    "Write the total work and the total elapsed time separately. Check which unit the answer asks for.",
    "Import 60 rows at 30 per minute, then 60 at 60 per minute. What is the overall rate?",
    "40 rows per minute. Divide 120 rows by three minutes.",
  ],
] as const;
const custom = [
  [
    "Discounts need a base. Divide the reduced price by the fraction of the price that remains.",
    "A bag sells for ₹600 after 25% off. What was the original price?",
    "₹800. Divide ₹600 by 0.75.",
  ],
  [
    "If one item costs more, remove the difference before splitting the rest into two equal shares.",
    "A notebook and pen total ₹90. The book costs ₹70 more. What is the pen price?",
    "₹10. Split the remaining ₹20 in half.",
  ],
  [
    "Separate the cost of items from charges that apply once per order.",
    "Each notebook costs ₹90. Shipping is ₹50 per order. How much do three notebooks cost together?",
    "₹320. Add the ₹50 just once.",
  ],
  [
    "Check what the percentage applies to, then decide whether the change adds or subtracts.",
    "A bill is ₹400 before 5% tax. What do you pay?",
    "₹420. Add 5% of ₹400, which is ₹20.",
  ],
  [
    "Find the unused fraction before multiplying by the total.",
    "A 40 L tank is three fifths full. How much more fits?",
    "16 L. Two fifths of 40 remain.",
  ],
] as const;
// Where the pack changes the underlying rule, change the follow-up too.
const matching: [number, number[], string, string, string][] = [
  [
    0,
    [7, 12],
    "Calculate each saving in rupees using the stated base.",
    "A ₹600 item is reduced to ₹510. What percentage is that saving?",
    "15%. Divide the ₹90 saving by ₹600.",
  ],
  [
    0,
    [3],
    "Apply each voucher exactly as many times as the problem allows.",
    "Three ₹200 items share one ₹75 voucher. What is due?",
    "₹525. Subtract ₹75 from ₹600 once.",
  ],
  [
    2,
    [1],
    "Calculate a single adult ticket first, then apply the child discount.",
    "Four adult tickets cost ₹800. A child pays half an adult fare. What do three children pay?",
    "₹300. Each child pays ₹100.",
  ],
  [
    2,
    [3, 11],
    "Work with complete rows and count any partly filled row.",
    "A row has six seats. How many rows are needed for 20 guests?",
    "Four. Three rows seat only 18.",
  ],
  [
    2,
    [5],
    "Compare each share before and after the group changes.",
    "A ₹600 bill is split among three people, then among four. How much does each original person save?",
    "₹50. The share falls from ₹200 to ₹150.",
  ],
  [
    2,
    [6, 8, 12],
    "Write the part and the whole separately before converting to a fraction.",
    "There are 30 free seats in a room that is 75% full. What is its capacity?",
    "120 seats. The 30 free seats represent one quarter.",
  ],
  [
    2,
    [9],
    "Remove the refunds before multiplying by the price per ticket.",
    "A hall sells ten ₹80 tickets and refunds two. How much does it keep?",
    "₹640. Eight tickets remain paid.",
  ],
  [
    3,
    [2, 7, 11],
    "Look for an example that satisfies the first statement but breaks its reverse.",
    "Every cedar is a tree. Must every tree be a cedar?",
    "No. An oak is a tree too.",
  ],
  [
    3,
    [3, 10],
    "Count the starting position or departure, then the gaps.",
    "A bus leaves at 10 am and every 15 minutes thereafter. When is the fourth departure?",
    "10:45 am. There are three 15-minute gaps.",
  ],
  [
    3,
    [4],
    "Check whether one event changes the next probability.",
    "A fair coin lands tails three times. If tosses are independent, what is the chance of heads next?",
    "One half. Previous flips cannot change that probability.",
  ],
  [
    3,
    [8],
    "Try to avoid a repeat for as many draws as possible.",
    "A jar holds 5 red, 5 green and 5 blue balls. Draw without replacement. How many guarantee a repeated colour?",
    "Four. The first three might all differ. The fourth must match.",
  ],
  [
    3,
    [9],
    "Look for a word that limits the promise.",
    "A sign says “save up to ₹100”. Does it guarantee that you will save ₹100?",
    "No. The sign states a maximum.",
  ],
  [
    3,
    [12],
    "Keep the number of workers and time per job separate.",
    "One printer makes one poster in four minutes. How long do three identical printers need to make three posters in parallel?",
    "Four minutes. Each makes one poster.",
  ],
  [
    4,
    [2, 8],
    "Add the amounts completed per minute before calculating the time.",
    "Each tap fills a tub in 12 minutes. How long for three identical taps at once with the same flow?",
    "Four minutes. The rates add to one quarter of the tub per minute.",
  ],
  [
    4,
    [4],
    "Count the full intervals, then multiply by the gain per interval.",
    "A clock gains two seconds every five minutes. How far ahead is it after 30 minutes?",
    "12 seconds. Six intervals add two seconds each.",
  ],
  [
    4,
    [6],
    "Calculate the full interval first, then remove time on break.",
    "A workshop runs from 9:40 to 10:30 with a ten-minute break. How many minutes are spent working?",
    "40 minutes. Take ten from 50.",
  ],
  [
    4,
    [10],
    "For minutes per kilometre, divide the minutes by the distance.",
    "A run covers six kilometres in 30 minutes. What is the pace?",
    "Five minutes per kilometre. Divide 30 by six.",
  ],
  [
    4,
    [11],
    "List multiples until the earliest common time appears.",
    "Two lamps blink every four and ten seconds. They blink together now. When is their next shared blink?",
    "After 20 seconds. This is the first positive multiple of both.",
  ],
  [
    4,
    [12],
    "Find the slower parallel task before adding any work that must follow.",
    "A six-minute job and a nine-minute job start together. A two-minute check follows both. Total time?",
    "11 minutes. The check starts after nine.",
  ],
];

function practice(slot: number, pack: number) {
  const m = matching.find(([q, days]) => slot === q && days.includes(pack));
  if (m) return [m[2], m[3], m[4]];
  if (slot === 0) {
    if (pack >= 1 && pack <= 5) return custom[pack - 1];
    if (pack === 9) return custom[2];
    if (pack === 11)
      return [
        "Represent each part as shares of the same unit.",
        "Two bags cost ₹900. One costs twice the other. How much is the smaller one?",
        "₹300. There are three equal shares.",
      ];
    if (pack === 10)
      return [
        "Count how many items carry each value before averaging.",
        "Four tickets cost ₹10 each and one costs ₹20. What is the mean price?",
        "₹12. Divide ₹60 by five.",
      ];
    if (pack === 8)
      return [
        "Identify the denominator before dividing.",
        "A ₹50 profit on a cost of ₹250 is what percentage of cost?",
        "20%. Divide 50 by 250.",
      ];
  }
  if (slot === 3 && [1, 6, 13].includes(pack))
    return [
      "Identify the whole group in the question.",
      "Six of ten paid users finish a lesson. There are 100 users. Do we know that 60% of all users finished?",
      "No. The other 90 results are unknown.",
    ];
  if ((slot === 2 && [2, 10].includes(pack)) || (slot === 4 && pack === 1))
    return [
      "Count the first item as well as the gaps.",
      "How many tickets are numbered 11 to 20, including both ends?",
      "10. There are nine gaps plus the first ticket.",
    ];
  if (slot === 4 && [3, 9].includes(pack))
    return [
      "Divide runtime by playback speed before adding breaks.",
      "How long does a 30-minute clip at 1.5× take with a two-minute break?",
      "22 minutes. Divide 30 by 1.5, then add two.",
    ];
  return tips[slot];
}
export function report(l: Lap) {
  if (l.lines.length !== 5) throw Error("Complete the lap before reporting");
  const s = score(l),
    cards = cardsFor(l);
  const rows = cards.map((c, i) => {
    const r = l.lines[i],
      a = c.advice?.answer;
    const correct = c.answer === r.last,
      started = r.first === c.answer,
      change = r.first !== r.last;
    const note = change
      ? correct
        ? "Changed to the correct answer"
        : started
          ? "Changed away from the correct answer"
          : "Both answers missed the key"
      : a
        ? "Kept your first answer"
        : r.reopened
          ? "Read the passage again"
          : "One submitted answer";
    return {
      ...r,
      ...c,
      correct,
      started,
      change,
      note,
      title:
        i === 2 && l.path
          ? variant(l.pack, l.path.level).title
          : titles[i][l.pack],
      refs: byCard[i].join(", "),
    };
  });
  const gained = rows.filter((r) => r.correct && !r.started).length,
    lost = rows.filter((r) => r.started && !r.correct).length;
  const helpful = rows.filter(
    (r) => !r.started && r.advice?.answer === r.answer,
  );
  const tricky = rows.filter(
    (r) => r.started && r.advice && r.advice.answer !== r.answer,
  );
  const corrections = helpful.filter((r) => r.correct).length,
    adopted = tricky.filter((r) => r.last === r.advice!.answer).length;
  const count = (n: number, outOf: number) =>
    outOf ? `${n} of ${outOf}` : "No opportunity";
  const credit = count(corrections, helpful.length),
    cost = count(adopted, tricky.length);
  const reason =
    gained && lost
      ? "One change helped and one cost a point. Your total hides both decisions."
      : s.final === 5
        ? gained
          ? "You caught every remaining error before the finish."
          : "You got all five right. Can you explain the trickiest one tomorrow?"
        : gained
          ? `You corrected ${gained} ${gained === 1 ? "answer" : "answers"}. Look at the clue that made you reconsider.`
          : lost
            ? "At least one first answer was correct before you switched. Recheck the rule before taking advice."
            : s.final === 0
              ? "Five attempts, five worked examples. Start with the first rule and give it another try."
              : "You finished all five. Pick one explanation to put into your own words.";
  let idx = rows.findIndex((r) => r.started && !r.correct);
  if (idx < 0) idx = rows.findIndex((r) => !r.correct);
  if (idx < 0) idx = rows.findIndex((r) => r.change || r.reopened);
  if (idx < 0) idx = l.pack % 5;
  const [tip, prompt, solution] =
    l.path && idx === 2
      ? variant(l.pack, l.path.level).follow
      : l.path && idx === 1
        ? readingCheck(l)
        : practice(idx, l.pack);
  return {
    ...s,
    rows,
    reason,
    credit,
    cost,
    gained,
    lost,
    changed: rows.filter((r) => r.change).length,
    idx,
    tip,
    prompt,
    solution,
    pack: l.pack,
  };
}
export type Report = ReturnType<typeof report>;
export function reportBody(r: Report, f?: Focus, archived = false) {
  const advice = (x: string, y: string) =>
    `<div class="pair"><span>${x}</span><b>${y}</b></div>`;
  return `<div class="report">
 <div class="reportHero"><img src="/winner.webp" width="85" height="85" alt=""><div><div class="tag">${dateLabel(r.day)} · Lap ${r.pack + 1}</div>
 <h2>${archived ? "Your lap report" : r.final === 5 ? "Five out of five!" : "Lap complete!"}</h2>
 <p>${r.reason}</p></div></div>
 <div class="figures"><div>First try<b>${r.initial}<small>/5</small></b></div><div>Changed<b>${r.changed}</b></div><div>Final score<b>${r.final}<small>/5</small></b></div></div>
 <div class="resultActions"><button class="primary" data-act="pdf">Download PDF</button>${archived ? "" : '<button class="minor" data-act="share">Share score</button>'}</div>
 <div class="rgrid"><div><h3>Answer review</h3>
 <div class="reviewRows">${r.rows
   .map(
     (
       v,
       i,
     ) => `<details class="itemRow ${v.correct ? "yes" : "no"}" ${!v.correct && i === r.idx ? "open" : ""}>
 <summary><span class="status" aria-hidden="true">${v.correct ? "✓" : "×"}</span><span class="rtitle">${i + 1}. ${v.title}<small>${v.correct ? "Correct" : "Incorrect"} · ${v.last}${v.correct ? "" : " → " + v.answer}</small></span></summary>
 <div class="worked">${v.reading ? "<p>" + v.reading + "</p>" : ""}<p><b>${v.question}</b></p>
 ${advice("First answer", v.first)}${v.advice ? advice("Pip · " + (v.advice.answer === v.answer ? "right" : "wrong"), v.advice.answer) : ""}${advice("Final answer", v.last)}${advice("Correct answer", v.answer)}
 <p class="fine">${v.note}</p><p>${v.explanation}</p><button class="link sources" data-act="basis" data-idx="${i}">Design sources [${v.refs}] ↗</button></div></details>`,
   )
   .join("")}</div>
 <h3>When Pip weighed in</h3>${advice("Fixed an error with correct advice", r.credit)}${advice("Switched from right to Pip’s error", r.cost)}
 <p class="fine">Only cases where one of you was right and the other was wrong count here. Two suggestions cannot reveal a general habit. [1, 2]</p></div>
 <div><div class="nextStep"><div class="tag">Practise next · Q${r.idx + 1}</div><h3>${r.rows[r.idx].title}</h3><p>${r.tip}</p><details class="solo"><summary>Preview the memory check</summary><p>${r.prompt}</p><details><summary>Show the solution</summary><p>${r.solution}</p></details></details><p class="fine">Find this memory check in Practice three days after your lap. [3–5]</p></div>
 ${f ? focusResult(f) : archived ? '<p class="fine">No focus round saved with this lap.</p>' : '<div class="focusReport"><div class="tag">Optional · 60 seconds</div><h3>Try the focus round</h3><p>Tap circles and let diamonds pass. Add a separate response summary to your PDF.</p><button class="minor" data-act="focus">Start focus practice</button></div>'}
 </div></div><div class="bound"><p>${limits} ${help}</p><button class="link sources" data-act="research">Research &amp; scoring ↗</button></div></div>`;
}
