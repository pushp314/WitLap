// Each case is practice only. Do not infer skill or use as a future test.
export type Case = {
  prompt: string;
  options: string[];
  key: number;
  why: string;
  advice?: [number, string];
};
export const sets: Record<
  string,
  { name: string; goal: string; cases: Case[] }
> = {
  advice: {
    name: "AI vs You",
    goal: "Make your call. Then check the reasoning in a scripted suggestion.",
    cases: [
      {
        prompt:
          "A room has 20 seats. A 25% increase is followed by a 20% cut. How many seats now?",
        options: ["20", "21", "25"],
        key: 0,
        advice: [1, "The two changes leave a 5% gain. Add one seat."],
        why: "The second change uses 25 seats as its base. A fifth of 25 removes five. The room is back at 20.",
      },
      {
        prompt:
          "Every lab mentor has a blue pass. Meera has a blue pass. Must she be a mentor?",
        options: ["Yes", "No"],
        key: 1,
        advice: [
          1,
          "Students might have blue passes too. The rule only tells us about mentors.",
        ],
        why: "A mentor needs a pass. A pass does not guarantee the role. One student with a pass is a counterexample.",
      },
      {
        prompt:
          "A jacket costs ₹720 after a 20% reduction. What was the original price?",
        options: ["₹864", "₹900", "₹920"],
        key: 1,
        advice: [0, "Add 20% of ₹720 to undo the discount."],
        why: "₹720 is four fifths of the price. One fifth is ₹180. Five fifths cost ₹900.",
      },
    ],
  },
  arcade: {
    name: "Mind Arcade",
    goal: "Follow the change, then use the same rule on a new row.",
    cases: [
      {
        prompt:
          "Each move rotates the row one place right. Amber, Teal, Ink becomes Ink, Amber, Teal. Which colour leads after one more move?",
        options: ["Amber", "Teal", "Ink"],
        key: 1,
        why: "The last tile becomes the first. Teal is last just before the second move.",
      },
      {
        prompt:
          "A row begins with Moon, Kite, Leaf, Sun. It turns right twice. Which pair now sits together in the first two places?",
        options: ["Leaf, Sun", "Sun, Leaf", "Kite, Leaf"],
        key: 0,
        why: "Sun comes to the front, then Leaf. The moved pair keeps its original order.",
      },
      {
        prompt:
          "Sun, Kite, Leaf, Moon. Reach Kite, Leaf, Moon, Sun. Which single move works?",
        options: ["Turn right", "Swap the ends", "Turn left"],
        key: 2,
        why: "Moving the first tile to the end costs just one left turn. A swap changes only two places.",
      },
    ],
  },
  story: {
    name: "Pip Adventures",
    goal: "Get the last ferry to the reading camp. Use the clues to make a plan.",
    cases: [
      {
        prompt:
          "Pip needs 24 notebooks. The shop offers 5 for ₹60 or 8 for ₹88. Buy whole packs of one size. Which costs less for at least 24?",
        options: ["Five packs of 5", "Three packs of 8"],
        key: 1,
        why: "Five small packs cost ₹300. Three large packs cost ₹264 and fit exactly in the bag. Pip takes those.",
      },
      {
        prompt:
          "The ferry leaves at 5 pm. The walk takes 18 minutes. A queue can take up to 7 minutes. When must Pip leave to arrive at least 5 minutes early?",
        options: ["4.35 pm", "4.42 pm", "4.30 pm"],
        key: 2,
        why: "Allow 18 + 7 + 5 = 30 minutes. Leaving at 4.30 pm keeps the buffer even if the queue is full.",
      },
      {
        prompt:
          "On board, 3 helpers share 24 notebooks in the ratio 1 to 2 to 3. How many go in the largest bag?",
        options: ["8", "12", "16"],
        key: 1,
        why: "Six equal shares means four per share. Three shares make 12. The bags arrive with 4, 8 and 12 notebooks.",
      },
    ],
  },
  preview: {
    name: "Mixed practice · Preview",
    goal: "Try switching methods. This sample has no effect on your account or learning record.",
    cases: [
      {
        prompt:
          "18 packets of 25 labels and 6 packets of 50 labels. How many labels?",
        options: ["750", "600", "900"],
        key: 0,
        why: "Six packets of 50 equal twelve packets of 25. Thirty quarters of 100 make 750.",
      },
      {
        prompt:
          "A ₹99 pass and two ₹25 tickets for each of 12 teams. What is the total?",
        options: ["₹1,800", "₹1,788", "₹1,698"],
        key: 1,
        why: "Each team pays ₹149. Twelve times ₹150 is ₹1,800. Subtract ₹12.",
      },
    ],
  },
};
export function allowsDemo(v: unknown) {
  const x = v as { fixture?: boolean; tier?: string; grants?: string[] } | null;
  return (
    !!x &&
    x.fixture === true &&
    x.tier === "preview" &&
    Array.isArray(x.grants) &&
    x.grants.length === 1 &&
    x.grants[0] === "advanced-practice-demo"
  );
}
export function activity(
  panel: (html: string) => void,
  btn: (key: string, title: string, style?: string) => string,
) {
  let mode = "",
    i = 0,
    first = -1,
    result = -1;
  const reset = () => {
    mode = "";
    i = 0;
    first = result = -1;
  };
  const draw = () => {
    const pack = sets[mode],
      q = pack.cases[i],
      header =
        '<div class="tag">' +
        pack.name +
        " · " +
        (i + 1) +
        " of " +
        pack.cases.length +
        "</div>";
    let html = header + "<h2>" + q.prompt + "</h2>";
    if (first === -1)
      html +=
        "<p>" +
        pack.goal +
        "</p>" +
        q.options.map((s, j) => btn("case:pick:" + j, s)).join("");
    else if (result === -1 && q.advice)
      html +=
        "<p>First choice locked · " +
        q.options[first] +
        "</p><aside>Scripted advice · " +
        q.advice[1] +
        "</aside><p>Is this reasoning sound?</p>" +
        btn("case:accept", "Accept the reasoning") +
        btn("case:reject", "Reject the reasoning");
    else {
      const correct = result === q.key;
      html +=
        "<p>Your choice · " +
        q.options[first] +
        "</p>" +
        (q.advice
          ? "<p>Advice was " +
            (q.advice[0] === q.key ? "sound" : "misleading") +
            ". " +
            (correct ? "You spotted it." : "Check the assumption.") +
            "</p>"
          : "<p>" + (correct ? "That works." : "Look again.") + "</p>") +
        "<h3>" +
        q.options[q.key] +
        "</h3><p>" +
        q.why +
        "</p>" +
        (i + 1 === pack.cases.length
          ? btn("close", "Finish here", "cta")
          : btn("case:next", "Continue", "cta"));
    }
    panel(html);
  };
  const run = (op: string, arg: string, entitled = false) => {
    if (
      op === "open" &&
      Object.hasOwn(sets, arg) &&
      (arg !== "preview" || entitled)
    ) {
      reset();
      mode = arg;
    } else if (mode) {
      const q = sets[mode].cases[i],
        j = Number(arg);
      if (
        op === "pick" &&
        first === -1 &&
        Number.isInteger(j) &&
        q.options[j]
      ) {
        first = j;
        if (!q.advice) result = j;
      } else if (
        (op === "accept" || op === "reject") &&
        first !== -1 &&
        q.advice &&
        result === -1
      )
        result = (op === "accept") === (q.advice[0] === q.key) ? q.key : -2;
      else if (
        op === "next" &&
        result !== -1 &&
        i + 1 < sets[mode].cases.length
      ) {
        i++;
        first = result = -1;
      } else return;
    } else return;
    draw();
  };
  return { run, reset };
}
