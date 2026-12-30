// Fictional private engineering exercises, never an editorial submission.
// Day one uses B-012's symbolic answer vector, not any legacy prompts.
import { syntheticBatch, syntheticPolicy, encode } from "./synthetic.mjs";
import { createSandbox } from "./sandbox.mjs";
import { canonical, digest } from "./contract.mjs";
import { pathToFileURL } from "node:url";

const openers = [
  [
    "A robot makes 6 tiles in 2 minutes. How many can it make in 5 minutes at the same pace?",
    15,
    18,
    12,
    30,
    "Three tiles per minute times five gives 15.",
    "Five minutes is close to three full runs of two minutes.",
  ],
  [
    "Three sketchpads cost 84 tokens together. What do two cost at the same price?",
    56,
    42,
    28,
    60,
    "One costs 28 tokens. Double that to get 56.",
    "The unit price is 28, so two cost twice that.",
  ],
  [
    "A drone has 48 units of charge. A flight uses one quarter. How many units remain?",
    36,
    12,
    24,
    44,
    "One quarter is 12. Subtract 12 from 48.",
    "One quarter of 48 is 12, so choose that number.",
  ],
  [
    "A code has 3 possible symbols for each of two spaces. Repeats are allowed. How many codes are possible?",
    9,
    6,
    8,
    12,
    "For each first symbol there are three second symbols. Multiply 3 by 3.",
    "There are two spaces with three choices each. Try adding the choices.",
  ],
  [
    "What is the middle value after sorting 8, 3, 14, 6 and 4?",
    6,
    14,
    7,
    8,
    "The sorted row is 3, 4, 6, 8, 14. The third value is 6.",
    "Sorting puts 6 between the two smaller and two larger entries.",
  ],
  [
    "A square floor has area 49 square metres. How long is its boundary in metres?",
    28,
    14,
    7,
    24,
    "Each side is 7 metres, and there are four sides.",
    "Seven times seven is 49. Trace all four sides.",
  ],
  [
    "Sixteen marbles are split in the ratio 3 to 1. How many are in the larger group?",
    12,
    8,
    4,
    9,
    "Each of four shares is 4. Three shares give 12.",
    "Splitting into two groups suggests taking half.",
  ],
  [
    "One hour is split into five equal talks. How many minutes does each get?",
    12,
    10,
    15,
    20,
    "Divide 60 by 5 to get 12.",
    "An hour gives sixty minutes for five equal slots.",
  ],
  [
    "A bag has two blue and six red beads. What percentage are blue?",
    25,
    33,
    50,
    75,
    "Two out of eight is one quarter.",
    "Compare blue only with red, two to six.",
  ],
  [
    "What is the smallest positive whole number divisible by both 4 and 6?",
    12,
    24,
    8,
    10,
    "Twelve occurs in both lists of multiples first.",
    "Check 4, 8 and 12 against multiples of 6.",
  ],
  [
    "The temperature rises from minus 3 to 5 degrees. How many degrees does it rise?",
    8,
    2,
    5,
    6,
    "It rises 3 to zero and then 5 more.",
    "Measure the two steps either side of zero.",
  ],
  [
    "Half a ribbon is 18 cm. How many centimetres are in a third of the full ribbon?",
    12,
    6,
    9,
    24,
    "The full length is 36 cm. Divide by three.",
    "Take a third of the stated 18 cm.",
  ],
  [
    "A pair of gloves uses 2 metres of yarn. How many pairs can 18 metres make?",
    9,
    8,
    16,
    36,
    "Divide 18 by two metres per pair.",
    "Each pair uses two, leaving room for nine pairs.",
  ],
  [
    "A puzzle score doubles twice from 5. What is the final score?",
    20,
    15,
    10,
    25,
    "Five doubles to ten and then twenty.",
    "Two increases of five would leave fifteen.",
  ],
];
const reading = [
  [
    "The blue room opens to all members on Monday. Recording there requires a separate permit.",
    "Does a membership card alone allow recording on Monday?",
    "Entry and recording have different requirements.",
  ],
  [
    "The lab lends rulers to every visitor. Only staff may borrow cameras.",
    "Can a visitor borrow a ruler?",
    "The staff restriction only applies to cameras.",
  ],
  [
    "Use the north gate on weekends. The west gate remains open on weekdays only.",
    "May you enter through the west gate on Saturday?",
    "Saturday falls outside the weekday window.",
  ],
  [
    "The first two prints are free. Extra prints cost one token each.",
    "Are three prints free?",
    "The third print costs a token.",
  ],
  [
    "All desks include a lamp. Desks by the window also have a charger.",
    "Does every window desk include a lamp?",
    "The lamp rule includes every desk.",
  ],
  [
    "Two helpers may carry the banner together. No one may carry it alone.",
    "Can a pair carry the banner?",
    "A pair meets the minimum.",
  ],
  [
    "The notice covers red crates only. They must be returned empty.",
    "Does the notice require empty blue crates too?",
    "Blue crates are outside the stated scope.",
  ],
  [
    "Each entry covers one performance. Re-entry needs another ticket.",
    "Can one ticket cover two visits?",
    "The second visit counts as re-entry.",
  ],
  [
    "Only the green line stops at Mill. The amber line stops at Lake.",
    "Does the amber line stop at Mill?",
    "Only the green line serves Mill.",
  ],
  [
    "A visitor can choose tea or water. Lemon is included with either drink.",
    "Can someone choosing water get lemon?",
    "Either choice includes lemon.",
  ],
  [
    "File names must end in a digit. Spaces are allowed.",
    "Is Blue Kite 2 allowed?",
    "It ends in a digit and spaces are allowed.",
  ],
  [
    "The garden accepts dogs on a lead. No pets enter the glasshouse.",
    "May a dog on a lead enter the glasshouse?",
    "The indoor rule excludes all pets.",
  ],
  [
    "New maps come with a cloth sleeve. Old maps may be exchanged without one.",
    "Can an old map be exchanged without a sleeve?",
    "The exchange rule explicitly allows this.",
  ],
  [
    "The quiet zone allows pencils and paper only.",
    "Are pens permitted in that zone?",
    "Pens do not appear on the allowed list.",
  ],
];
const counts = [
  [
    "A tray has five rows of eight lights. Three lights are off. How many are on?",
    37,
    "5 × 8 gives 40 lights. Subtract the three dark ones.",
  ],
  [
    "A printer makes 9 labels per sheet. How many full sheets are needed for 46 labels?",
    6,
    "Five sheets supply 45. You need one more sheet.",
  ],
  [
    "An alarm repeats every 7 minutes starting at noon. How many times does it ring from noon through 12.28, inclusive?",
    5,
    "Count minute 0, 7, 14, 21 and 28.",
  ],
  [
    "A display has 3 shelves of 12 models. Four models move from the top to the bottom. How many models remain on display?",
    36,
    "Moving models between shelves leaves the total unchanged.",
  ],
  [
    "A jar fills by 3 beads each day. It starts with 8. How many beads after six days?",
    26,
    "Six daily additions make 18. Add the initial 8.",
  ],
  [
    "A grid has 24 cells in four equal rows. How many cells are in two columns?",
    8,
    "Each column has four cells. Two columns have eight.",
  ],
  [
    "A queue has 11 people ahead of Ana and 8 behind. How many people are in line?",
    20,
    "Include Ana herself alongside 11 and 8.",
  ],
  [
    "Each of 6 tables seats 4. A party leaves 5 chairs vacant. How many guests are seated?",
    19,
    "The capacity is 24. Remove five empty seats.",
  ],
  [
    "Three dice show 6, 4 and 2. What is the product of those faces?",
    48,
    "Six times four times two is 48.",
  ],
  [
    "A reader starts on page 32 and reads through page 51. How many pages are read?",
    20,
    "Count both endpoints, so add 1 to 51 minus 32.",
  ],
  [
    "Two equal teams share 28 cards. Each returns 3 cards. How many cards does each team keep?",
    11,
    "Each starts with 14 and returns three.",
  ],
  [
    "A sheet is folded in half three times. How many layers result?",
    8,
    "Layer count doubles three times.",
  ],
  [
    "A train has 80 seats and 61 passengers. How many seats are empty?",
    19,
    "Subtract occupied seats from capacity.",
  ],
  [
    "A counter drops by 4 from 60 until zero. How many drops does this take?",
    15,
    "Divide 60 by 4.",
  ],
];
const logic = [
  [
    "All glow tokens are round. A token is round. Must it glow?",
    "Other round tokens could exist.",
    "The rule only runs from glow to round.",
  ],
  [
    "The left box weighs more than the middle box. The middle weighs more than the right. Can the right be the heaviest?",
    "The left box outweighs both others.",
    "Only neighbouring boxes were weighed, so the right box might win.",
  ],
  [
    "Exactly one of the two lamps is on. The first is off. Is the second on?",
    "The only remaining lamp must be on.",
    "One is lit and the first is ruled out.",
  ],
  [
    "Every cedar is a tree. No tree fits in this case. Can a cedar fit inside?",
    "The exclusion covers all cedars.",
    "The rule names trees without mentioning cedars.",
  ],
  [
    "A positive integer is divisible by ten. Must its decimal representation end in zero?",
    "Every integer multiple of ten ends in zero.",
    "An even last digit might be enough.",
  ],
  [
    "Only striped flags can win. The winner is a flag. Is it striped?",
    "A stripe is required to win.",
    "The winning condition requires stripes.",
  ],
  [
    "Rain always closes the court. The court is closed. Must it be raining?",
    "Maintenance could also close it.",
    "There may be other reasons to close.",
  ],
  [
    "K comes before L. L comes before M. Does K come before M?",
    "The two ordering statements chain together.",
    "The ordering is fixed through L.",
  ],
  [
    "A square has four sides. This shape has four sides. Is it necessarily a square?",
    "A non-square rectangle is a counterexample.",
    "Not every four-sided shape is square.",
  ],
  [
    "At least one of two keys works. The first does not. Must the second work?",
    "The remaining key must meet the condition.",
    "The second key could also fail.",
  ],
  [
    "Every delivery is sealed. This parcel is unsealed. Could it be such a delivery?",
    "Any such delivery would be sealed.",
    "A parcel could arrive open.",
  ],
  [
    "A bag holds only silver coins. One coin is drawn from it. Is it silver?",
    "All possible draws are silver.",
    "The bag has no other coins.",
  ],
  [
    "Some books are illustrated. Must all books have pictures?",
    "Some does not guarantee all.",
    "At least one book has pictures, so all might.",
  ],
  [
    "An integer is odd. Can it be divided evenly by two?",
    "Odd integers have remainder one.",
    "Odd numbers leave a remainder.",
  ],
];
const rates = [
  [
    "A cart covers 60 km in 90 minutes. What is its average speed in km/h?",
    40,
    "90 minutes is 1.5 hours. Divide 60 by 1.5.",
  ],
  [
    "A boat travels 72 km in three hours. Find its speed in km/h.",
    24,
    "72 divided by 3 is 24.",
  ],
  [
    "A runner completes 5 km every half hour. At that pace, what is the speed in km/h?",
    10,
    "There are two half hours per hour.",
  ],
  [
    "A ferry travels for two hours at 18 km/h and waits one hour. Including the wait, what is its average speed in km/h?",
    12,
    "36 km divided by three hours gives 12.",
  ],
  [
    "A tram travels 900 metres each minute. Find its speed in km/h.",
    54,
    "900 times 60 is 54,000 metres or 54 km.",
  ],
  [
    "A route totals 96 km. The first hour covers 36 km and the second covers the rest. What speed in km/h was averaged in the second hour?",
    60,
    "The remainder is 96 minus 36.",
  ],
  [
    "Two skaters moving apart cover 8 and 11 km each hour. How fast is the gap growing in km/h?",
    19,
    "Opposite movements add, giving 19.",
  ],
  [
    "A van makes four 15 km trips in two hours. Find its overall speed in km/h.",
    30,
    "60 km takes two hours.",
  ],
  [
    "A satellite moves 2 km every second. Convert this to km/h.",
    7200,
    "There are 3,600 seconds in one hour.",
  ],
  [
    "A hike climbs 1 km in a quarter of an hour. What is the vertical rate in km/h?",
    4,
    "Four quarter hours make an hour.",
  ],
  [
    "A bike rides 12 km in 20 minutes. Give the speed in km/h.",
    36,
    "Three intervals of 20 minutes fit an hour.",
  ],
  [
    "A bus covers 80 km before lunch and 40 after. Total driving time is 3 hours. What is the average driving speed in km/h?",
    40,
    "120 km divided by three hours gives 40.",
  ],
  [
    "A test car travels 25 km on each lap and finishes 3 laps in 1 hour. Find the speed in km/h.",
    75,
    "Multiply three by 25.",
  ],
  [
    "Two walkers move the same way at 7 and 4 km/h. At what rate in km/h does their separation increase when the faster one leads?",
    3,
    "Subtract the slower rate from the faster rate.",
  ],
];

export function workshop(first, edition = 1) {
  const b = syntheticBatch(first);
  b.batch_id = "SIM-WORKSHOP";
  b.batch_revision = edition;
  b.source_revision = edition;
  for (const [i, q] of b.items.entries()) {
    const d = Math.floor(i / 5),
      slot = q.slot;
    const record = [openers, reading, counts, logic, rates][slot - 1][d];
    q.prompt = record[0];
    if (slot === 2 || slot === 4) {
      const keys = slot === 2 ? "NYNNYYNNNYYNYN" : "NNYNYYNYNYNYNN";
      q.key = keys[d] === "Y" ? "Yes" : "No";
      if (q.advice) {
        q.advice.intended_correct = "10100111100101"[d] === "1";
        q.advice.option_id = q.advice.intended_correct
          ? q.key
          : q.key === "Yes"
            ? "No"
            : "Yes";
      }
    }
    if (slot === 1) {
      const [_, answer, ...other] = record;
      for (const option of q.options)
        option.label = String(option.id === q.key ? answer : other.shift());
      if (!q.advice.intended_correct)
        q.advice.option_id = q.options.find(
          (o) => o.label === String(record[2]),
        ).id;
      q.worked_solution = record[5];
      q.advice.explanation = record[6];
    } else if (slot === 2) {
      [q.passage, q.prompt, q.worked_solution] = record;
    } else if (slot === 4) {
      q.worked_solution = record[1];
      q.advice.explanation = record[2];
    } else {
      q.key = String(record[1]);
      q.worked_solution = record[2];
      q.unit =
        slot === 3
          ? [
              "lights",
              "sheets",
              "rings",
              "models",
              "beads",
              "cells",
              "people",
              "guests",
              "units",
              "pages",
              "cards",
              "layers",
              "seats",
              "drops",
            ][d]
          : "km/h";
    }
    if (edition > 1 && !i) {
      q.revision = edition;
      q.prompt = q.prompt.replace("6 tiles", "8 tiles");
      q.options.find((o) => o.id === "A").label = "20";
      q.worked_solution = "Four tiles per minute times five gives 20.";
      for (const x of [b.days[0].slots[0], b.reviews[0], b.exposure_map[0]])
        x.revision = edition;
      b.practice_links[0].source_revision = edition;
    }
    b.reviews[i].blind_answer = q.key;
    b.reviews[i].review_date = first;
  }
  if (![1, 2].includes(edition)) throw Error("Unknown synthetic edition");
  const policy = syntheticPolicy(),
    bench = createSandbox(policy);
  if (edition === 2) {
    const prior = workshop(first);
    bench.simulateApproval(encode(prior.batch), prior.hash);
    bench.withdraw(prior.hash);
  }
  const preview = bench.preview(encode(b));
  if (!preview.eligible)
    throw Error(JSON.stringify(preview.errors.slice(0, 6)));
  const body = { contract: "V5.2B/1", batch: b, policy };
  if (digest(body) !== preview.digest) throw Error("Preflight mismatch");
  return {
    canonical: canonical(body),
    hash: preview.digest,
    batch: b,
    preview,
  };
}
// Local mirror of the row projection. Never serves the reserve block.
export function dayPacket({ batch, hash }, index = 0) {
  const day = batch.days[index];
  if (!day || day.role !== "scheduled") return null;
  return {
    edition: 1,
    synthetic: true,
    date: day.proposed_date,
    release: hash,
    cards: day.slots.map((s) => {
      const q = batch.items.find(
        (v) => v.root_id === s.root_id && v.revision === s.revision,
      );
      return {
        id: q.root_id,
        version: q.revision,
        slot: q.slot,
        level: q.level,
        skill: q.skill,
        method: q.operation,
        prompt: q.prompt,
        passage: q.passage,
        options: q.options,
        unit: q.unit,
        key: q.key,
        advice: q.advice,
        why: q.worked_solution,
      };
    }),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const v = workshop(process.argv[2]);
  console.log(
    JSON.stringify({
      hash: v.hash,
      first: v.batch.first_date,
      days: v.preview.coverage.map((x) => x.complete_days),
    }),
  );
}
