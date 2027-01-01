import {
  confidence,
  issues,
  lesson,
  lessons,
  problem,
  progress,
  recommend,
  replay,
  type Book,
  type State,
  type Technique,
  eventLimit,
} from "./engine.ts";
import { dayIndex, ist } from "../v5/model.ts";
import { sets } from "./activities.ts";
export const today = () => dayIndex(ist());
const date = (n: number) =>
  new Date(n * 86400000).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
const btn = (key: string, label: string, style = "") =>
  '<button class="' +
  style +
  '" data-a="lab:' +
  key +
  '">' +
  label +
  "</button>";
const primary = (key: string, label: string) => btn(key, label, "cta");
const tag = (title: string) => '<div class="tag">' + title + "</div>";
const pip = (words: string) =>
  '<div class="coach"><img alt="" src="/pip.webp" width="58" height="58"><p>' +
  words +
  "</p></div>";
const form = (action: string, label: string, cta: string, rate = false) =>
  '<form id="think" data-move="' +
  action +
  '"><label>' +
  label +
  '<input id="value" name="value" required inputmode="numeric" maxlength="6" pattern="[0-9]{1,6}" autocomplete="off"></label>' +
  (rate
    ? '<label class="rating">How sure are you?<select name="certainty">' +
      confidence
        .map(
          (s, i) =>
            '<option value="' +
            i +
            '">' +
            (i ? s : "Skip rating") +
            "</option>",
        )
        .join("") +
      "</select></label>"
    : "") +
  '<button class="cta" type="submit">' +
  cta +
  "</button></form>";
function bar(t: Technique, step: number) {
  const parts = t.split || 2;
  return (
    '<div class="segments ' +
    (t.split ? "" : "less") +
    '" aria-hidden="true">' +
    Array.from(
      { length: parts },
      (_, i) =>
        '<b class="' +
        (step && i === 0 ? "selected" : "") +
        '">' +
        (step ? (t.split ? t.factor : i ? 1 : 99) : "?") +
        "</b>",
    ).join("") +
    "</div>"
  );
}
const stageNames = {
  first: "Try it first",
  pip: "Learn with Pip",
  notebook: "Notebook practice",
  mental: "Mental challenge",
  transfer: "Use it somewhere new",
  review: "Recall",
  practice: "Try a fresh number",
  summary: "Your takeaway",
};
export function coaching(t: Technique, s: State) {
  const q = problem(t, t.sample),
    odd = problem(t, t.odd);
  return (
    pip(
      s.step === 0
        ? t.split
          ? "Split " +
            t.base +
            " into " +
            t.split +
            " equal parts. Can you predict one share?"
          : "Take one away from a group of 100. How many are left?"
        : "Watch what changes when we scale the whole group.",
    ) +
    '<div class="visual">' +
    tag(t.base + " in " + (t.split ? t.split + " equal parts" : "two parts")) +
    bar(t, s.step) +
    (s.step
      ? "<strong>" +
        q.rule +
        "</strong>" +
        (t.split
          ? '<label class="scale">Explore ' +
            (t.split === 4 ? "quarters" : "halves") +
            '<input id="parts" type="range" min="1" max="' +
            t.split +
            '" value="1" data-factor="' +
            t.factor +
            '"></label><output id="whole">1 × ' +
            t.factor +
            " = " +
            t.factor +
            "</output>"
          : "")
      : "") +
    "</div>" +
    (s.step === 0
      ? form(
          "predict",
          t.split ? "One share" : "Amount left",
          "Check prediction",
        )
      : "<p>" +
        q.why +
        '</p><p class="equation">' +
        q.first +
        "</p>" +
        (s.step === 1
          ? primary("reveal", "Show the next step")
          : '<p class="equation">' +
            q.second +
            "</p>" +
            (s.step === 2
              ? primary(
                  "reveal",
                  t.split
                    ? "What if it doesn’t divide evenly?"
                    : "Try a different method",
                )
              : '<p>Another way</p><p class="equation">' +
                q.alternate +
                '</p><div class="insight"><strong>Now try ' +
                t.odd +
                " × " +
                t.factor +
                "</strong><p>" +
                (t.split
                  ? "Keep the fraction, or scale first to avoid decimals."
                  : "Take away one for each group.") +
                "</p>" +
                odd.first +
                "<br>" +
                odd.second +
                "<br>" +
                odd.alternate +
                "</div>" +
                primary("next", "Practise with a notebook"))))
  );
}
function explanation(t: Technique, s: State) {
  const a = s.answer!,
    q = problem(t, s.n);
  let title = a.firstCorrect
    ? a.assisted
      ? "Correct with help"
      : a.certainty === 1
        ? "Correct guess"
        : "Correct on your first try"
    : "Let’s check that";
  let html =
    "<h2>" + title + "</h2><p>Your first answer · " + a.answer + "</p>";
  if (!a.firstCorrect) {
    html +=
      a.issue === undefined
        ? '<p>What got in the way?</p><div class="reflection">' +
          issues.map((v, i) => btn("reflect:" + i, v)).join("") +
          "</div>"
        : pip(
            [
              "Check the intermediate total before the final operation.",
              "Start with the group you can multiply in your head.",
              "Let’s compare both methods before moving on.",
            ][a.issue],
          );
    if (a.retry === undefined)
      html += form("retry", "Try again if you like", "Check retry");
    else if (a.retry !== undefined)
      html +=
        "<p>Retry · " +
        a.retry +
        (a.retry === q.key ? " · Corrected" : " · Compare below") +
        "</p>";
  }
  return (
    html +
    (!a.firstCorrect && a.retry === undefined
      ? "<details><summary>Show the solution</summary>"
      : "") +
    '<div class="insight"><strong>' +
    q.n +
    " × " +
    t.factor +
    " = " +
    q.key +
    "</strong><p>" +
    q.why +
    "</p>" +
    q.first +
    "<br>" +
    q.second +
    "<details><summary>Compare methods</summary>" +
    q.alternate +
    "</details></div>" +
    (!a.firstCorrect && a.retry === undefined ? "</details>" : "") +
    (s.stage === "notebook"
      ? btn("notebook", "Another notebook example")
      : "") +
    primary(
      "next",
      s.stage === "first"
        ? "See why with Pip"
        : s.stage === "notebook" && !s.complete
          ? "Try it mentally"
          : s.stage === "mental"
            ? "Try a real situation"
            : "See my takeaway",
    )
  );
}
const story = (t: Technique, n: number) =>
  n === t.story
    ? t.storyText
    : n % 3 === 0
      ? "Each of " +
        n +
        " groups needs " +
        t.factor +
        " seats. How many seats must we reserve?"
      : n % 3 === 1
        ? "A printer makes " +
          t.factor +
          " labels per sheet. How many labels fit on " +
          n +
          " full sheets?"
        : "Each of " +
          n +
          " team members contributes ₹" +
          t.factor +
          ". How many rupees are collected?";
function solve(t: Technique, s: State) {
  const { n, stage, step, hints, choices } = s,
    q = problem(t, n);
  const writing = stage === "notebook",
    transfer = stage === "transfer";
  const head =
    '<h2 class="question">' +
    (transfer ? story(t, n) : n + " × " + t.factor + " = ?") +
    "</h2>";
  if (s.answer) return head + explanation(t, s);
  const tips = [
    t.split
      ? "Think of " + t.base + " in " + t.split + " equal parts."
      : "Think of a full hundred.",
    q.rule,
    q.first + ". Now apply " + q.term + ".",
  ];
  const guide = writing
    ? pip(
        "Grab a notebook if you like. Work one line at a time. Your notes stay with you.",
      ) + (step ? '<p class="equation">' + q.first + "</p>" : "")
    : stage === "mental" || stage === "practice"
      ? '<div class="pace">' +
        btn("timer", "Start optional 30 s timer", "quiet") +
        '<output id="time"></output></div>'
      : "";
  const ask =
    writing && !step
      ? form("step", "First find " + n + " × " + t.base, "Check step")
      : choices
        ? '<p>Multiple choice counts as assisted practice.</p><div class="options">' +
          q.options.map((x) => btn("answer:" + x, String(x))).join("") +
          "</div>"
        : form(
            "answer",
            writing
              ? "Now calculate " + q.whole + " " + q.term
              : transfer && n === t.story
                ? "Total " + t.unit
                : "Your answer",
            "Check answer",
            !writing,
          );
  return (
    head +
    guide +
    (hints ? pip(tips.slice(0, hints).join(" ")) : "") +
    ask +
    (hints < 3
      ? btn("hint", "Hint " + (hints + 1) + " of 3 · Assisted", "quiet")
      : "") +
    (writing
      ? btn(
          "skip",
          s.complete ? "Back to takeaway" : "Skip to mental challenge",
          "quiet",
        )
      : !choices
        ? btn("choices", "Give me choices · Assisted", "quiet")
        : "")
  );
}
export function showLesson(book: Book, id: string, saved: boolean) {
  const t = lesson(id),
    events = book.tracks[id] || [],
    s = replay(t, events),
    row = progress(book, today()).find((r) => r.id === id)!;
  const stage = s.stage;
  const top =
    '<div class="spread">' +
    btn("list", "‹ Skill Dojo", "quiet") +
    (stage !== "transfer"
      ? btn("save", saved ? "Saved ✓" : "Save technique", "quiet")
      : "") +
    "</div>";
  let body = "";
  if (stage === "pip") body = coaching(t, s);
  else if (stage === "summary")
    body =
      pip(t.objective) +
      "<p>Application without help · " +
      row.transfer +
      " of " +
      row.transferAttempts +
      "</p><p>Delayed recall without help · " +
      row.recall +
      " of " +
      row.reviewAttempts +
      "</p>" +
      (row.ready
        ? primary("review", "Start due review")
        : "<p>Next review · " + date(row.due!) + " IST</p>") +
      (row.transfer
        ? primary("practice", "Practise a fresh example")
        : primary("transfer", "Try another situation")) +
      btn("notebook", "Use a notebook") +
      btn("transfer", "Another real situation", "quiet").repeat(
        row.transfer ? 1 : 0,
      ) +
      btn("list", "Finish here", "quiet") +
      "<details><summary>Explore further</summary><p>Related reading lives in Profile → My books when signed in. Only assigned editions are available.</p></details>";
  else body = solve(t, s);
  return (
    top +
    tag(
      stage === "transfer"
        ? "Independent application"
        : t.skill + " · " + t.title,
    ) +
    "<h1>" +
    stageNames[stage] +
    '</h1><section class="panel solve">' +
    (events.length >= eventLimit
      ? "<p>This technique has reached its history limit. Your earlier attempts are safe. Download your learning log in Profile.</p>"
      : body) +
    "</section>"
  );
}
export function suggestion(book: Book) {
  const a = recommend(book, today());
  const rows = progress(book, today()),
    recent = rows
      .filter((x) => x.complete)
      .sort((x, y) => y.last! - x.last!)[0];
  const due = rows.filter((x) => x.ready).length;
  const note = recent
    ? "<small>Recent · " +
      recent.title +
      " · " +
      recent.transfer +
      "/" +
      recent.transferAttempts +
      " applications without help" +
      (due ? " · " + due + " review" + (due > 1 ? "s" : "") + " due" : "") +
      "</small>"
    : "";
  return (
    '<section class="lesson-link">' +
    tag(
      {
        start: "Skill Dojo",
        review: "Review due",
        practise: "Recommended",
        resume: "Continue learning",
      }[a.action],
    ) +
    "<h2>" +
    a.title +
    "</h2><p>" +
    a.reason +
    "</p>" +
    btn(
      "open:" + a.id,
      {
        start: "Try a lesson",
        review: "Start review",
        practise: "Practise now",
        resume: "Continue lesson",
      }[a.action],
    ) +
    note +
    "</section>"
  );
}
export function catalogue(book: Book, saved: string[]) {
  const rows = progress(book, today());
  return (
    tag("Learn with Pip") +
    "<h1>Skill Dojo</h1><p>Try it first. See how it works. Take the idea into a new situation.</p>" +
    suggestion(book) +
    "<h2>Techniques</h2>" +
    rows
      .map(
        (r, i) =>
          '<div class="technique">' +
          btn(
            "open:" + r.id,
            r.title + (saved.includes(r.id) ? " · Saved" : ""),
          ) +
          "<small>" +
          (r.active
            ? "In progress"
            : r.ready
              ? "Review due"
              : r.complete
                ? "Review " + date(r.due!)
                : "Builds on " +
                  lessons[i].prerequisites
                    .map((p) => lessons.find((x) => x.id === p)?.title || p)
                    .join(", ")) +
          "</small></div>",
      )
      .join("") +
    "<h2>Think beyond numbers</h2>" +
    extras()
  );
}
export function extras() {
  return ["advice", "arcade", "story"]
    .map(
      (k) =>
        '<button class="list" data-a="case:open:' +
        k +
        '">' +
        sets[k].name +
        "<small>" +
        sets[k].goal +
        "</small></button>",
    )
    .join("");
}
export function insights(book: Book) {
  const rows = progress(book, today()).filter((r) => r.started);
  if (!rows.length)
    return (
      '<section class="panel"><h2>Personal Intelligence Lab</h2><p>No lesson evidence yet. Try a technique, then apply it in a fresh situation.</p>' +
      btn("open:times25", "Learn with Pip") +
      "</section>"
    );
  return (
    '<section class="panel"><h2>Personal Intelligence Lab</h2><p>First tries on this device. Guided work, choices and self-reported guesses stay separate from independent results.</p>' +
    rows
      .map(
        (r) =>
          "<details><summary>" +
          r.title +
          " · " +
          r.independent +
          "/" +
          r.independentTried +
          " independent</summary><p>Application without help · " +
          r.transfer +
          "/" +
          r.transferAttempts +
          "<br>Delayed recall without help · " +
          r.recall +
          "/" +
          r.reviewAttempts +
          "<br>Guided examples · " +
          r.guided +
          "<br>Assisted · " +
          r.assisted +
          " · Guesses · " +
          r.guessed +
          "<br>Corrected retries · " +
          r.corrected +
          "/" +
          r.retries +
          "<br>Confident misses · " +
          r.confidentMisses +
          "/" +
          r.confident +
          "</p><p>" +
          (r.reviewAttempts < 2
            ? "Too little evidence for a retention trend."
            : "Last two reviews · " +
              replay(lesson(r.id), book.tracks[r.id])
                .history.filter((x) => x.stage === "review")
                .slice(-2)
                .map((x) => (x.independent ? "independent" : "needs review"))
                .join(" → ")) +
          "</p>" +
          (r.errors.length
            ? "<p>Your reflections · " +
              issues
                .map((k) => k + " " + r.errors.filter((x) => x === k).length)
                .join(" · ") +
              "</p>"
            : "") +
          "<ol>" +
          replay(lesson(r.id), book.tracks[r.id])
            .history.slice(-8)
            .map(
              (a) =>
                "<li>" +
                date(a.day) +
                " · " +
                stageNames[a.stage] +
                " · " +
                (a.independent
                  ? "independent solve"
                  : a.assisted
                    ? "assisted"
                    : a.certainty === 1
                      ? "guess"
                      : "miss") +
                "</li>",
            )
            .join("") +
          "</ol>" +
          btn("open:" + r.id, r.ready ? "Review now" : "Open technique") +
          "</details>",
      )
      .join("") +
    "</section>" +
    suggestion(book)
  );
}
