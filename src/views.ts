import {
  changes,
  cues,
  recall,
  size,
  type Player,
  seen,
  type Rating,
} from "./progress.ts";
import { dateLabel } from "./report.ts";
import { tasks, tracks, esc } from "./challenges.ts";
import { today, deck, indexOf, type Lap } from "./game.ts";
export const label: Record<Rating, string> = {
  solo: "Solved solo",
  help: "With a hint",
  again: "Try again",
  reviewed: "Self-reviewed",
};
export const action = (act: string, text: string, idx = 0, cls = "minor") =>
  `<button class="${cls}" data-act="${act}" data-idx="${idx}">${text}</button>`;
const picture = (src: string) => `<img alt="" src="${src}" draggable="false">`;
const dayName = (d: number) =>
  new Date(d * 86400000).toLocaleDateString("en", {
    timeZone: "UTC",
    weekday: "short",
  });
export function journey(l: Lap) {
  const i = indexOf(l),
    a = l.phase === "advice",
    answers = deck(l.pack);
  return `<div class="journey">${picture(a ? "/detective.webp" : i === 1 ? "/reader.webp" : "/pip.webp")}<p class="tag">Daily Lap · ${dateLabel(l.day)}</p><h2>${a ? "Does Pip have a point?" : l.phase === "review" ? "Check the reasoning." : "Take your time."}</h2><p>${a ? "Look for a detail that could prove the suggestion wrong." : "Your first answer is saved. You can pause and come back on this device."}</p><ol>${[
    "Money maths",
    "Read & recall",
    "Work it out",
    "Check a claim",
    "One last calculation",
  ]
    .map((s, j) => {
      const r = l.lines[j];
      return `<li class="${j === i ? "here" : ""} ${r ? (r.last === answers[j].answer ? "solved" : "missed") : ""}"><span>${r ? (r.last === answers[j].answer ? "✓" : "×") : j + 1}</span>${s}<small>${r ? (r.last === answers[j].answer ? "Correct" : "Review") : j === i ? "Now" : ""}</small></li>`;
    })
    .join("")}</ol></div>`;
}
export function practice(p: Player) {
  const queue = recall(p, today()),
    r = queue[0];
  const plan = r?.ready
    ? `<p class="tag">From ${dateLabel(r.card.day)} · Self-check</p><h2>Can you still solve it?</h2><p>Try a related problem without Pip. The rule was “${r.card.rows[r.card.idx].title}”.</p>${action("recall", "Try from memory", r.card.day, "how")}`
    : `<p class="tag">Think First · Private scratchpad</p><h2>Before you ask AI.</h2><p>Give a real problem one attempt of your own. Then decide what help you need.</p>${action("pad", "Open scratchpad", 0, "how")}`;
  const list = tracks
    .map(([title, sub, art, time], i) => {
      const n = tasks
        .slice(i * size, (i + 1) * size)
        .filter((_, j) => seen(p, i * size + j)).length;
      return `<button data-act="track" data-idx="${i}" class="track t${i}"><span class="stamp">${picture(art)}</span><span><strong>${title}</strong><span>${sub}</span><small>${n} of 5 tried · ${time} each</small></span></button>`;
    })
    .join("");
  return `<div class="sectionhead"><h1>Practice</h1>${r?.ready ? action("pad", "Think First") : ""}</div>
 <div class="feature"><div>${plan}</div>${picture("/detective.webp")}</div>
 ${r && !r.ready ? `<p class="queue">Your next memory check opens ${dateLabel(r.due)}.</p>` : !r ? '<p class="queue">Finish a Daily Lap to schedule a memory check three days later.</p>' : ""}
 <h2 class="subhead">Pick a skill</h2><div class="catalog">${list}
 <button class="track t5" data-act="focus"><span class="stamp">${picture("/clock.webp")}</span><span><strong>Focus round</strong><span>Tap circles. Let diamonds pass.</span><small>${p.round?.day === p.lap.day ? "View this lap’s result" : "60 seconds · Optional"}</small></span></button></div>
 <p class="queue">Practice is separate from your lap score. Writing and memory checks are self-reviewed.</p>`;
}
export function lessonList(p: Player, i: number) {
  return `<p>${tracks[i][1]} You can repeat any exercise.</p><div class="lessons">${tasks
    .slice(i * size, (i + 1) * size)
    .map((t, j) => {
      const id = i * size + j,
        s = seen(p, id);
      return action(
        "lesson",
        `<span>${t.name}</span><small>${s ? label[s.rating] : "Start"}</small>`,
        id,
        "lesson",
      );
    })
    .join("")}</div>`;
}
export const attempt = (id: number, hide = false) => {
  const t = tasks[id];
  if (t.passage && !hide)
    return `<p>Read at your own pace. The passage will disappear.</p><div class="example">${t.passage}</div>${action("cover", "Hide and answer", id, "primary")}`;
  return `<form id="attempt" data-idx="${id}">${t.code ? `<pre><code>${esc(t.code)}</code></pre>` : ""}<h3>${t.q}</h3>${t.labels ? t.labels.map((s) => `<label>${s}<textarea required maxlength="1400" rows="2"></textarea></label>`).join("") + '<p class="fine">Your writing disappears when you close this exercise.</p>' : '<label>Your answer<input required maxlength="6" inputmode="numeric" pattern="[0-9]{1,6}" placeholder="Type a whole number" autocomplete="off"></label>'}
 <details id="hint"><summary>${t.passage ? "Reread the rule" : "Get a hint"}</summary><p>${t.passage || t.hint}</p></details><button class="primary">${t.labels ? "Compare with an example" : "Check my answer"}</button></form>`;
};
export const pad = `<p>Take a first pass on a real task. Everything you type stays in this window until you close it.</p><form id="pad"><label>What do you need to solve?<textarea rows="2" required maxlength="1600"></textarea></label><label>What would you try first?<textarea rows="3" required maxlength="1600"></textarea></label><label>How could you check the result?<textarea rows="2" required maxlength="1600"></textarea></label><button class="primary">Build a hint request</button></form>`;
export function progress(p: Player, demo: boolean) {
  const d = today(),
    h = p.history,
    n = h.length,
    a = changes(p),
    latest = h.at(-1);
  const recent = h.filter((x) => x.day >= d - 6 && x.day <= d);
  const bars = Array.from({ length: 7 }, (_, i) => {
    const day = d - 6 + i,
      s = recent.find((x) => x.day === day);
    const b = `<b>${s ? s.final + "/5" : "–"}</b><span class="bar"><i style="height:${s ? s.final * 20 : 0}%"></i></span><small>${day === d ? "Today" : dayName(day)}</small>`;
    return s?.detail
      ? `<button data-act="history" data-idx="${day}" class="col" aria-label="${dateLabel(day)}, ${s.final} out of 5. Open report">${b}</button>`
      : `<div class="col">${b}</div>`;
  }).join("");
  const stats = `<div class="twocol"><section class="panel"><div class="topline"><h2>Last seven days</h2><span>${recent.length} lap${recent.length === 1 ? "" : "s"}</span></div><div class="bars">${bars}</div><p>Final scores. Select a played day to open its saved report.</p></section>
 <section class="panel"><h2>When Pip weighed in</h2><div class="statline"><b>${a.offered ? a.good + " of " + a.offered : "–"}</b><div>Corrected an error<small>When Pip had the right answer</small></div></div><div class="statline"><b>${a.traps ? a.lost + " of " + a.traps : "–"}</b><div>Switched to Pip’s mistake<small>When you were right at first</small></div></div><p>${a.decisions} suggestions in saved reports. A dash means no eligible cases.</p></section></div>`;
  const archive = h
    .slice()
    .reverse()
    .map(
      (s) =>
        `<div class="scoreRow"><b>${dateLabel(s.day)}</b><span>${s.initial}/5 → ${s.final}/5</span>${s.detail ? `<button data-act="history" data-idx="${s.day}" aria-label="Open ${dateLabel(s.day)} report">View</button>` : "<small>Score only</small>"}</div>`,
    )
    .join("");
  return `<div class="sectionhead"><h1>Progress</h1>${!demo ? action("demo", "See a sample week") : ""}</div>
 <div class="feature sun"><div><p class="tag">${demo ? "Sample data" : "Your last 30 laps"}</p><h2>${n ? (n === 1 ? "First lap complete." : n + " laps complete.") : "Make the first move."}</h2><p>${n ? `${n * 5} puzzles · ${p.sessions?.length || 0} practice exercise${p.sessions?.length === 1 ? "" : "s"} tried · ${p.reviews?.length || 0} memory check${p.reviews?.length === 1 ? "" : "s"} saved` : "Your first report will show every answer you kept, every change and what to try next."}</p>${latest?.detail ? action("history", "Latest report", latest.day, "how") : action("home", "Play the Daily Lap", 0, "how")}</div>${picture(n ? "/winner.webp" : "/pip.webp")}</div>
 ${n ? stats : ""}
 <div class="rowlinks">${action("cue", `<b>My practice cue</b><small>${cues[p.cue || 0]}</small>`, 0, "rowbtn")}${action("library", `<b>Practice</b><small>${recall(p, d).filter((r) => r.ready).length} memory check${recall(p, d).filter((r) => r.ready).length === 1 ? "" : "s"} ready</small>`, 0, "rowbtn")}${action("focus", `<b>Focus round</b><small>${p.round?.day === p.lap.day ? "View results" : "Try for 60 seconds"}</small>`, 0, "rowbtn")}</div>
 ${n ? `<section class="panel archiveList"><h2>Lap history</h2><p>First answer score → final score. Up to 30 laps on this device.</p>${archive}</section>` : ""}
 <div class="rowlinks lower">${!demo ? action("account", "Save or restore") : ""}${action("research", "Research & scoring")}${action("plans", "View plans")}</div>`;
}
export function pricing() {
  return `<div class="sectionhead"><h1>Plans</h1></div><p class="lede">Start free. The daily game stays free, including your answers and reports.</p>
 <div class="twocol prices"><section class="panel"><div class="tag">Available now</div><h2>WitLap Free</h2><strong>₹0</strong><ul><li>Five daily puzzles and two opinions from Pip</li><li>25 extra exercises and a private scratchpad</li><li>Memory checks, focus round and PDF reports</li><li>No ads or sign-up required</li></ul>${action("home", "Play for free", 0, "primary")}</section>
 <section class="panel sun"><div class="tag">Proposed · No payment today</div><h2>WitLap Plus</h2><strong>₹149 <small>/ month</small></strong><ul><li>Everything in Free</li><li>Fresh weekly packs for coding and reasoning</li><li>Choose your own review schedule</li><li>Monthly progress summaries across skills</li></ul>${action("interest", "I’d consider Plus", 0, "primary")}</section></div>
 <div class="faq"><h2>Good to know</h2><details><summary>Will I be charged?</summary><p>No. Plus is a proposal. There is no checkout, card collection or automatic renewal here.</p></details><details><summary>How often do questions change?</summary><p>The starter library has 14 daily sets that rotate, plus 25 standalone exercises. An unfinished lap waits for you. Finish it to open today’s set.</p></details><details><summary>Is this a brain health assessment?</summary><p>No. Scores describe the puzzles you completed. They cannot diagnose a condition or measure how long you can focus in daily life.</p>${action("research", "Read the evidence")}</details></div>`;
}
