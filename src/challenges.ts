export const tracks = [
  [
    "Read & recall",
    "Remember a detail, then apply the rule.",
    "/reader.webp",
    "2 min",
  ],
  [
    "Code detective",
    "Trace Python or find a failing input.",
    "/coder.webp",
    "3 min",
  ],
  [
    "Mental maths",
    "Work it out before you see any options.",
    "/bag.webp",
    "2 min",
  ],
  [
    "Defend a view",
    "Give the strongest case against your idea.",
    "/book.webp",
    "4 min",
  ],
  [
    "Blank page",
    "Make a decision under real constraints.",
    "/ticket.webp",
    "5 min",
  ],
];
export type Task = {
  name: string;
  q: string;
  passage?: string;
  code?: string;
  answer?: string;
  why: string;
  hint: string;
  labels?: string[];
};
function read(
  name: string,
  passage: string,
  q: string,
  answer: string,
  hint: string,
  why: string,
) {
  return { name, passage, q, answer, hint, why };
}
function code(
  name: string,
  code: string,
  q: string,
  answer: string,
  hint: string,
  why: string,
) {
  return { name, code, q, answer, hint, why };
}
function math(
  name: string,
  q: string,
  answer: string,
  hint: string,
  why: string,
) {
  return { name, q, answer, hint, why };
}
function argue(name: string, q: string, why: string) {
  return {
    name,
    q,
    why,
    hint: "Replace “always” with a specific situation. Who gets a worse outcome?",
    labels: [
      "My position and strongest reason",
      "A fair objection",
      "What would change my mind?",
    ],
  };
}
function plan(name: string, q: string, why: string) {
  return {
    name,
    q,
    why,
    hint: "Name a single person, a constraint and something you could observe by the deadline.",
    labels: [
      "Who needs what?",
      "First action and what I’ll leave out",
      "What result would change the plan?",
    ],
  };
}
export const tasks: Task[] = [
  read(
    "The Friday exception",
    "Staff may work from home on Monday and Friday. New hires must attend in person for their first 12 weeks. Rahul is in week six. He works Monday to Friday.",
    "How many days must Rahul attend in person this week?",
    "5",
    "Which rule overrides the remote days?",
    "Five. In week six, both remote days are still covered by the new-hire rule.",
  ),
  read(
    "The late bus",
    "At 6 pm the last express leaves. The local leaves 25 minutes later. Its doors close five minutes before departure. Dee arrives at 6:12 pm.",
    "How many minutes does Dee have before the local’s doors close?",
    "8",
    "Start from the departure, then step back.",
    "The local leaves at 6:25. Doors close at 6:20, eight minutes after 6:12.",
  ),
  read(
    "The quiet floor",
    "A reading room has four tables for six people each. The table by the window is reserved for a class. Nine students sit at the remaining tables.",
    "How many seats are free outside the reserved table?",
    "9",
    "Remove one whole table first.",
    "Three tables give 18 seats. Nine are occupied, leaving nine.",
  ),
  read(
    "The luggage tag",
    "A standard ticket includes 15 kg. A student ticket includes 5 kg extra. Sports equipment is weighed separately and never counted. Sam has a student ticket, 23 kg of clothes and a 4 kg bat.",
    "How many kilograms over the allowance is Sam?",
    "3",
    "Which item is exempt?",
    "The bat is excluded. The allowance is 20 kg, and the clothes weigh 23 kg.",
  ),
  read(
    "Two coats of paint",
    "Paint each panel twice. Wait 40 minutes between the end of the first coat and the start of the second. Each coat takes 10 minutes. Anil begins at noon.",
    "How many minutes after noon can he finish one panel at the earliest?",
    "60",
    "Both coats take time.",
    "He paints for 10 minutes, waits 40 and paints for another 10.",
  ),
  code(
    "One rupee makes a difference",
    "def free_delivery(amount):\n    return amount > 500",
    "Delivery is free from ₹500 inclusive. Which whole-rupee order is incorrectly rejected?",
    "500",
    "Test the exact threshold.",
    "500 > 500 is false. Use amount >= 500 to include the boundary.",
  ),
  code(
    "The duplicate winner",
    "scores = [10, 30, 20, 30, 5]\nprint(sorted(scores)[-2])",
    "Pip says this prints the second-largest distinct value. What number does it actually print?",
    "30",
    "Sorting keeps duplicates.",
    "The final two entries are both 30. For at least two distinct scores, sorted(set(scores))[-2] returns 20.",
  ),
  code(
    "One list or two?",
    "a = [4, 6]\nb = a\nb.append(8)\nprint(len(a))",
    "What number is printed?",
    "3",
    "Does assignment copy a list?",
    "a and b refer to the same list. Appending through b changes what a sees. Use a.copy() for a separate shallow copy.",
  ),
  code(
    "Stop just short",
    "total = 0\nfor n in range(2, 9, 3):\n    total += n\nprint(total)",
    "What number is printed?",
    "15",
    "Start at two. The third argument is the step.",
    "The sequence is 2, 5, 8. The upper bound 9 is excluded.",
  ),
  code(
    "A shared default",
    "def collect(x, bag=[]):\n    bag.append(x)\n    return len(bag)\ncollect(4)\nprint(collect(9))",
    "In a fresh run, what number is printed?",
    "2",
    "When is the default list created?",
    "The default list is created once at function definition. Both calls append to it. Use None and make a new list inside for independent calls.",
  ),
  math(
    "The hidden price",
    "A jacket costs ₹1,080 after a 10% discount. What was the original price in rupees?",
    "1200",
    "₹1,080 is nine tenths of the original.",
    "₹1,080 ÷ 9 = ₹120 per tenth. Ten tenths is ₹1,200.",
  ),
  math(
    "Two printers",
    "One printer makes 12 pages per minute. A second makes 18. They start together. How many minutes to print 210 pages with the work split optimally?",
    "7",
    "Add their rates first.",
    "At 30 pages per minute, 210 pages take 7 minutes.",
  ),
  math(
    "The class average",
    "Eight students average 70 marks. Two more students each score 90. What is the new average?",
    "74",
    "Turn each average back into a total.",
    "The new total is 560 + 180 = 740. Divide by ten.",
  ),
  math(
    "A cheaper refill",
    "A café sells a drink for ₹120. Each refill costs 25% of the first drink. What do a drink and three refills cost in rupees?",
    "210",
    "Each refill costs one quarter of ₹120.",
    "Each refill is ₹30. The total is ₹120 + 3 × ₹30 = ₹210.",
  ),
  math(
    "Same route home",
    "You walk 6 km at 3 km/h, then cycle 6 km back at 6 km/h. What is the average speed for the entire trip in km/h?",
    "4",
    "How long did each leg take?",
    "You covered 12 km in three hours. The answer is 4 km/h.",
  ),
  argue(
    "An open-book exam",
    "Should programming exams allow AI-generated code?",
    "I would allow it if students explain and modify the solution live. Paid tools might give some students an advantage. I would change my view if a shared tool still widened assessment gaps.",
  ),
  argue(
    "A phone-free hour",
    "Should colleges require phones to stay outside lectures?",
    "A quieter room may help discussion. Some students need live captions or translation. I would first test a voluntary phone-free section and compare participation.",
  ),
  argue(
    "The automatic summary",
    "Should every article open with an AI summary?",
    "A preview could help readers decide whether to continue. It could also hide exceptions. I would default to a collapsed preview if readers missed critical caveats more often.",
  ),
  argue(
    "The public leaderboard",
    "Should everyone in a class see individual practice scores?",
    "I prefer private scores because mistakes are expected in practice. Some learners enjoy friendly competition. I would consider an opt-in group if participants kept attempting unfamiliar problems.",
  ),
  argue(
    "Ship on Friday?",
    "Should a team release a feature before the weekend?",
    "I would defer routine releases when nobody is on call. Waiting can leave customers blocked. I would ship an urgent fix with monitoring and a tested rollback.",
  ),
  plan(
    "₹20,000 and 30 days",
    "Launch a small software product alone. How would you check demand before spending ₹20,000?",
    "Interview five local tutors about missed lessons. Offer a manual reminder pilot before building a dashboard. If nobody agrees to pay after seeing it work, revisit the problem.",
  ),
  plan(
    "A lecture you remember",
    "You have 25 minutes and a 50-minute recording. Plan for tomorrow’s practical.",
    "Identify the required technique. Watch one worked section, then reproduce it from memory. Skip transcription. Tomorrow, solve a changed example without replaying the clip.",
  ),
  plan(
    "A library with no budget",
    "Help a small library reduce late returns within two weeks. You cannot buy software.",
    "Ask the librarian for a baseline count. Try one consented reminder with a small group and skip penalties. Compare overdue shares on similar loan dates before expanding.",
  ),
  plan(
    "A page without autocomplete",
    "Build a usable sign-in form in 45 minutes. You have a blank editor and a browser.",
    "Sketch the fields for a keyboard user. Build labels, validation and an error state with dummy data. Skip the server. Check whether a classmate can recover from a typo without a mouse.",
  ),
  plan(
    "The empty Saturday",
    "Design a two-hour offline workshop for six students who keep skipping practice.",
    "Ask each student for one problem. Work in pairs with paper and swap solutions. Skip slides. End with a new solo problem and see which steps still need help.",
  ),
];
export const check = (t: Task, raw: string) =>
  /^\d{1,6}$/.test(raw.trim()) && String(Number(raw)) === t.answer;
export const esc = (x: string) =>
  x
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
