import {
  answer,
  advance,
  blank,
  dayIndex,
  facts,
  ist,
  label,
  recordFocus,
  start,
  summary,
  validatePacket,
  type Card,
  type Lap,
  type Packet,
  type Profile,
} from "./model.ts";
import { Vault, Conflict } from "./store.ts";
import { next, drills, example, choose, type Drill } from "./journey.ts";
import {
  checkLesson,
  recall,
  rehearsal,
  type Lesson,
  type Task,
} from "./practice.ts";
import { focusResult, runFocus } from "../focus.ts";

const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const board = $("#main"),
  dialog = $<HTMLDialogElement>("dialog"),
  sheet = $("#sheet"),
  alert = $("#status");
const safe = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ]!,
  );
const button = (id: string, title: string, style = "") =>
  `<button class="${style}" data-a="${safe(id)}">${safe(title)}</button>`;
const cta = (id: string, title: string) => button(id, title, "cta");
const badge = (title: string) => `<div class="tag">${safe(title)}</div>`;
const date = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const image = (name: string) => `<img class="pip" src="/${name}.webp" alt="">`;
const nav = ["Daily Lap", "Practice", "Progress", "Library"];
const vault = new Vault();
let user = "A",
  p = blank(),
  packet: Packet | undefined,
  page = 0,
  playing = false,
  switching = false,
  working = false;
let justCompleted = false,
  lab = false,
  busy = false,
  invalid = false,
  error = "",
  notice = "",
  enabled = false,
  remembered: HTMLElement | null = null,
  originScroll = 0;
let lesson: Lesson | undefined,
  stop = () => {},
  activeDrill: Drill | undefined;
let practiceHelp = false,
  currentTask: Task | undefined,
  focusBusy = false;
const focusDay = () => dayIndex(packet?.date || ist());
const focusRecord = () => p.focus.find((x) => x.day === focusDay());
const complete = () =>
  justCompleted
    ? p.history[0]
    : p.history.find((l) => l.packet.date === (packet?.date || ist()));
const headings = ["Numbers", "Read carefully", "Quick maths", "Logic", "Rates"];
const out = (s: string) => {
  notice = s;
  $("#notice").textContent = s;
};
const tag = (s: string) => `<span class="chip">${safe(s)}</span>`;
function actions() {
  alert.innerHTML = invalid
    ? `Another tab changed this profile or it could not be read. Your copy has not been replaced. ${button("reload", "Reload saved copy")} ${button("export", "Export this copy")}`
    : vault.blocked
      ? `Device storage unavailable. Changes stay in this tab only. ${button("export", "Export copy")}`
      : "";
  alert.hidden = !alert.innerHTML;
}
async function change(fn: (state: Profile) => void) {
  if (invalid || working) return false;
  working = true;
  try {
    p = await vault.write(user, p, fn);
    actions();
    return true;
  } catch (e) {
    if (e instanceof Conflict) {
      invalid = true;
      actions();
      if (dialog.open) close();
    } else
      out("That action is no longer available. Check your latest progress.");
    return false;
  } finally {
    working = false;
  }
}
async function readProfile() {
  try {
    p = await vault.read(user);
  } catch (e) {
    p = blank();
    if (e instanceof Conflict) invalid = true;
    else vault.blocked = true;
  }
  actions();
}
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    const r = await fetch("/v5/today", {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok || !r.headers.get("content-type")?.includes("application/json"))
      throw Error();
    const value = await r.json();
    if (value === null) {
      packet = undefined;
      error =
        "There’s no scheduled lap today. Practice and saved reports are still available.";
    } else {
      packet = validatePacket(value);
      error = "";
    }
  } catch {
    packet = undefined;
    error =
      "Today’s lap is unavailable. You can still resume a saved lap or practise offline.";
  } finally {
    busy = false;
    if (!playing && !dialog.open && page === 0 && !working) render(false);
  }
}
function hero(title: string, caption: string, pic = "pip") {
  return `<section class="hero"><div>${badge(caption)}<h1>${safe(title)}</h1></div>${image(pic)}</section>`;
}
function home() {
  const l = p.active,
    result = complete();
  if (l)
    return (
      hero("Pick up where you left off", date(l.packet.date)) +
      `<div class="panel">${progress(l)}<h2>${headings[position(l)]}</h2><p>Question ${position(l) + 1} of 5 · ${l.phase === "advice" ? "Your first choice is locked" : l.phase === "review" ? "Check the explanation" : "Ready when you are"}</p>${cta("resume", "Resume")}</div>`
    );
  if (result) return finish(result);
  return (
    hero("Take five for yourself.", packet ? date(packet.date) : "Daily Lap") +
    `<section class="panel"><h2>Five questions. Your call.</h2><p>Think first. On two questions, Pip will offer a second opinion. It can be wrong.</p>
    <div class="pills">${["Numbers", "Reading", "Logic", "Rates"].map(tag).join("")}</div>
    ${packet ? cta("start", "Start my lap") : error ? `<p role="status">${safe(error)}</p>${button("retry", "Try again")}` : '<div class="skeleton" aria-label="Getting today’s lap"></div>'}
    </section>${button("page:1", "Explore free practice", "quiet")}${p.history.length ? button("report:0", "View last report") : ""}`
  );
}
const position = (l: Lap) => l.lines.length - (l.phase === "review" ? 1 : 0);
function progress(l: Lap) {
  const i = position(l);
  return `<div class="progress" aria-label="Question ${i + 1} of 5">${l.packet.cards.map((_, j) => `<b class="${j < i ? "past" : j === i ? "now" : ""}"></b>`).join("")}</div>`;
}
function question(l: Lap) {
  const i = position(l),
    c = l.packet.cards[i],
    a = c.advice;
  const heading = `<div class="spread">${badge("Question " + (i + 1) + " of 5 · " + c.skill)}${button("pause", "Pause", "quiet")}</div>${progress(l)}`;
  const prompt = `<h1 class="prompt">${safe(c.prompt)}</h1>`;
  let body = "";
  if (l.phase === "read")
    body =
      hero("Read the note", "Reading", "reader") +
      `<blockquote>${safe(c.passage)}</blockquote>` +
      cta("read", "I’m ready");
  if (l.phase === "ask") {
    body =
      (c.passage && l.reread
        ? `<blockquote>${safe(c.passage)}</blockquote>`
        : "") +
      prompt +
      (c.passage && !l.reread
        ? button("reread", "Read the note again", "quiet")
        : "") +
      (c.options.length
        ? `<div class="options">${c.options.map((o) => button("answer:" + o.id, o.label)).join("")}</div>`
        : `<form id="number"><label for="digits">Your answer in ${safe(c.unit)}</label><input id="digits" inputmode="numeric" pattern="[0-9]{1,6}" required autocomplete="off" placeholder="Whole number"><button type="submit" class="cta">Check answer</button></form>`) +
      (a
        ? "<small>Make your own choice before seeing Pip’s suggestion.</small>"
        : "");
  }
  if (l.phase === "advice" && a) {
    body =
      prompt +
      `<p>Your first choice <b>${safe(label(c, l.locked))}</b></p><aside>${image("pip")}<div>${badge("Pip suggests " + label(c, a.option_id))}<p>${safe(a.explanation)}</p></div></aside>` +
      (switching
        ? `<h2>Choose a different answer</h2>${c.options
            .filter((o) => o.id !== l.locked)
            .map((o) => button("answer:" + o.id, o.label))
            .join("")}${button("unswitch", "Back", "quiet")}`
        : `<div class="pair">${button("keep", "Keep")}${button("switch", "Switch")}</div>`);
  }
  if (l.phase === "review") {
    const row = l.lines[i],
      right = row.final === c.key;
    body =
      `<section class="panel">${badge(right ? "Correct" : "Take a closer look")}<h2>${safe(label(c, c.key))}</h2>
      <p>${safe(c.why)}</p><hr><p>First choice <b>${safe(label(c, row.first))}</b><br>Final choice <b>${safe(label(c, row.final))}</b></p></section>` +
      cta("advance", i === 4 ? "See my lap" : "Next question");
  }
  return heading + body;
}
function breakdown(l: Lap) {
  const f = facts(l);
  return `<div class="scores"><div><b>${f.initial}/5</b>First try</div><div><b>${f.final}/5</b>Final</div></div>
    <p>${f.changed.length} changed · ${f.gained.length} gained · ${f.lost.length} lost</p>
    <div class="skills">${Object.entries(f.bySkill)
      .map(([k, v]) => `<div><span>${k}</span><b>${v.join("/")}</b></div>`)
      .join("")}</div>`;
}
function finish(l: Lap) {
  const n = next(l, p),
    i = p.history.indexOf(l);
  return (
    hero("Lap complete", date(l.packet.date), "winner") +
    breakdown(l) +
    `<section class="panel">${badge(n?.review ? "Review" : n?.drill.id === "S" ? "Optional challenge" : "Suggested practice")}
    ${n ? `<p>${n.drill.skill} · ${n.drill.level} · Unscored</p>` : "<p>Pick a skill to try at your own pace.</p>"}
    ${cta(n ? "drill:" + n.drill.id : "page:1", n?.drill.title ?? "Choose free practice")}</section>
    <div class="pair">${button("report:" + i, "View report")}${button("finish", "Finish here")}</div>
    ${button("share", "Preview sharing", "quiet")}`
  );
}
function report(l: Lap) {
  const f = facts(l);
  return `<h2>Daily Lap · ${date(l.packet.date)}</h2>${breakdown(l)}
  <p>${f.risk ? summary(l)[2] : "No opportunity to adopt incorrect advice after a correct first choice."}</p>
  <small>Changing an answer doesn’t tell us why it changed. These results describe one lap.</small>
  ${l.lines
    .map((r, i) => {
      const c = l.packet.cards[i];
      return `<section class="detail">${badge(i + 1 + " · " + c.skill + (r.reread ? " · Reread" : ""))}
    <h3>${safe(c.prompt)}</h3>${c.passage ? `<p>${safe(c.passage)}</p>` : ""}
    <p>First · ${safe(label(c, r.first))}<br>Final · ${safe(label(c, r.final))}<br>
    ${c.advice ? "Pip · " + safe(label(c, c.advice.option_id)) + "<br>" : ""}Answer · ${safe(label(c, c.key))}</p>
    <p>${safe(c.why)}</p></section>`;
    })
    .join(
      "",
    )}<small>Synthetic release ${safe(l.packet.release.slice(0, 12))}</small>
  ${cta("print", "Print or save PDF")}${button("close", "Done")}`;
}
function practice() {
  return (
    hero("Practice your way", "Free · Unscored", "reader") +
    `<section class="panel">${badge("Focus")}<h2>Tap or wait?</h2><p>Tap for circles. Let diamonds pass.</p>
  ${cta("rehearse", "Untimed rehearsal")}${button("focus", focusRecord() ? "View original" : "One-minute round")}</section>
  ${enabled ? '<section class="panel">' + badge("Learn with Pip · Play & Solve") + "<h2>The memory walk</h2>" + button("pip", "Try Memory Walk") + "</section>" : ""}
  <h2>Free practice</h2>${drills.map((d) => button("drill:" + d.id, d.title + " · " + d.level + (p.practice[d.id] ? " · Review" : ""), "list")).join("")}`
  );
}
let sample = 0;
function journey() {
  const e = example(sample),
    d = choose(p, "Reading", e.offer);
  const overview =
    hero("My Journey", "Progress", "winner") +
    `<h2>Saved laps</h2>${p.history.map((l, i) => button("report:" + i, date(l.packet.date) + " · " + facts(l).final + "/5", "list")).join("") || "<p>Complete your first lap to see a report.</p>"}`;
  if (!lab) return overview + button("page:1", "Explore free practice");
  return (
    overview +
    `<section class="panel">${badge("Synthetic practice lab")}<h2>Try a sample history</h2>
    <p>Explore how a free practice suggestion changes. These examples use fictional answers. They cannot change your level or daily questions.</p>
    <label>Reading example<select id="sample">${["Two recent misses", "Only Yes answers", "Mixed correct answers", "Help on three attempts"].map((v, i) => `<option value="${i}" ${sample === i ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <p>${e.correct}/${e.n} eligible first answers · ${e.status}</p>
    ${d ? cta("drill:" + d.id, "Try " + d.level + " · " + d.title) : button("page:1", "Choose a different exercise")}
    ${button("page:1", "All free exercises", "quiet")}</section>`
  );
}
function library() {
  return (
    hero("Your space", "Private preview", "reader") +
    `<section class="panel"><h2>Demo profile ${user}</h2><p>Two separate practice profiles share today’s five questions. Your choices stay on this device. Keep this preview for internal tests only.</p>
  ${button("profile", "Switch to profile " + (user === "A" ? "B" : "A"))}${button("export", "Export synthetic progress")}
  ${button("backup", "Backup")}${button("clear", "Clear this profile", "quiet")}</section><h2>Original library and backup</h2>
  <p>Original laps, history, books and optional cloud backup stay in the earlier app. V5 samples stay separate.</p>
  <a class="button" href="/">Open original WitLap</a>`
  );
}
function render(focus = true) {
  if (playing && !p.active) playing = false;
  board.innerHTML = playing
    ? question(p.active!)
    : [home, practice, journey, library][page]();
  $("nav").hidden = playing;
  document
    .querySelectorAll("[data-page]")
    .forEach((b, i) =>
      b.setAttribute("aria-current", page === i ? "page" : "false"),
    );
  $("#who").textContent = "Demo " + user;
  if (focus) {
    window.scrollTo(0, 0);
    board.focus({ preventScroll: true });
  }
  actions();
}
function panel(html: string) {
  if (!dialog.open) {
    remembered = document.activeElement as HTMLElement;
    originScroll = window.scrollY;
    history.pushState({ panel: true }, "", location.href);
    dialog.showModal();
  }
  sheet.querySelector("video")?.pause();
  stop();
  stop = () => {};
  sheet.innerHTML = html;
  sheet.scrollTop = 0;
  dialog.scrollTop = 0;
  sheet.focus({ preventScroll: true });
}
function dismiss() {
  if (!dialog.open) return;
  sheet.querySelector("video")?.pause();
  stop();
  stop = () => {};
  sheet.replaceChildren();
  dialog.close();
  focusBusy = false;
  const op = remembered?.dataset.a;
  if (op?.startsWith("drill:")) render(false);
  const opener = remembered?.isConnected
    ? remembered
    : op
      ? board.querySelector<HTMLElement>("[data-a=" + CSS.escape(op) + "]")
      : null;
  (opener || board).focus({ preventScroll: true });
  window.scrollTo(0, originScroll);
}
function close() {
  dismiss();
  if (history.state?.panel) history.back();
}
dialog.oncancel = (e) => {
  e.preventDefault();
  close();
};
window.onpopstate = () => {
  if (dialog.open) dismiss();
  else if (playing) {
    playing = false;
    render();
  }
};
window.addEventListener("pagehide", () => {
  sheet.querySelector("video")?.pause();
  stop();
});
function drill(d: Drill, help = false, review = true) {
  activeDrill = d;
  practiceHelp = help;
  panel(
    badge(d.skill + " · " + d.level + (review ? " · Review" : "")) +
      `<h2>${safe(d.title)}</h2><p>${safe(d.prompt)}</p>
    ${
      ["Yes", "No"].includes(d.key)
        ? '<div class="pair">' +
          button("try:Yes", "Yes") +
          button("try:No", "No") +
          "</div>"
        : '<form id="try"><label>Your answer<input inputmode="numeric" pattern="[0-9]{1,6}" required></label><button class="cta">Check</button></form>'
    }
    ${help ? "<p>" + safe(d.why) + "</p>" : button("worked", "Show worked answer", "quiet")}${button("close", "Done")}`,
  );
}
async function tryDrill(value: string) {
  const d = activeDrill!,
    ok = value === d.key;
  if (
    p.practice[d.id]?.correct == null &&
    !(await change((s) => {
      s.practice[d.id] = {
        correct: ok,
        assisted: practiceHelp || s.practice[d.id]?.assisted === true,
      };
    }))
  )
    return;
  panel(
    badge("Unscored practice") +
      `<h2>${ok ? "Correct" : "Answer · " + safe(d.key)}</h2><p>${safe(d.why)}</p>${button("close", "Done")}`,
  );
  render(false);
}
function focusPanel() {
  const f = focusRecord();
  panel(
    (f
      ? focusResult(f)
      : badge("Optional · One minute") +
        "<h2>Tap for circles</h2><p>Wait for diamonds. Try four shapes first. Leaving interrupts the round. Only one timed result can be saved per day.</p>" +
        cta("warm", "Practise 4 shapes")) +
      button("rehearse", "Untimed rehearsal") +
      button("close", "Done"),
  );
}
async function timed() {
  if (focusBusy || focusRecord()) return focusPanel();
  if (invalid || vault.blocked)
    return panel(
      "<p>Saved storage is required for a timed result.</p>" +
        button("rehearse", "Untimed rehearsal"),
    );
  const day = focusDay();
  const begin = async () => {
    if (!dialog.open || focusRecord()) return;
    const latest = await vault.read(user);
    if (
      latest.revision !== p.revision ||
      latest.focus.some((f) => f.day === day)
    )
      return panel(
        "<p>This profile has changed.</p>" +
          button("reload", "Reload saved copy"),
      );
    if (!dialog.open) return;
    focusBusy = true;
    await new Promise<void>((resolve) => {
      const cancel = runFocus(sheet, day, false, async (f) => {
        const saved = await change((s) => recordFocus(s, f));
        if (saved && dialog.open) {
          focusBusy = false;
          focusPanel();
          render(false);
        }
        resolve();
      });
      stop = () => {
        cancel();
        resolve();
      };
    });
  };
  if (navigator.locks)
    await navigator.locks.request(
      "witlap-focus-" + user,
      { ifAvailable: true },
      (lock) =>
        lock
          ? begin()
          : panel(
              "<p>A timed round is already open.</p>" + button("close", "Done"),
            ),
    );
  else await begin();
}
function share() {
  panel(
    badge("Score-free preview") +
      "<h2>Five questions. Your call.</h2>" +
      ["wide", "square"]
        .map(
          (s) =>
            `<div class="preview ${s}"><b>WitLap</b><span>Think first.</span>${image("pip")}</div>`,
        )
        .join("") +
      "<p>No scores, answers or profile details. Private preview links require access.</p>" +
      cta("copy", "Copy private link") +
      button("close", "Cancel"),
  );
}

const base = "/v5/ps01.2/";
async function openLesson() {
  if (!enabled) return;
  if (!lesson) {
    try {
      const res = await fetch(base + "lesson.json", {
        cache: "no-store",
        redirect: "error",
      });
      if (!res.ok) throw Error();
      lesson = checkLesson(await res.json());
    } catch {
      return panel(
        "<p>Memory Walk is unavailable. You can still practise other skills.</p>" +
          button("close", "Free practice"),
      );
    }
  }
  const l = lesson;
  panel(
    badge("Play & Solve · R1") +
      `<h2>The memory walk</h2><p>${safe(l.rule)}</p>
    ${cta("watch", "Watch Pip · 20 seconds")}${button("step:0", "Step by step")}${button("transcript", "Read transcript")}
    <h3>Choose a route</h3>${l.items.map((t, i) => button("study:" + i, (p.memory[t.id] ? "Review " : p.studying?.id === t.id ? "Resume " : "Try ") + t.name + " · " + t.key.length + " stops")).join("")}
    <p><a href="${base}workbook.pdf#page=3" target="_blank" rel="noopener">Workbook · page 3</a></p>`,
  );
}
async function teaching(kind: string, i: number) {
  if (
    !lesson ||
    !enabled ||
    (!p.guided &&
      !(await change((s) => {
        s.guided = true;
      })))
  )
    return;
  let html = "";
  if (kind === "watch") {
    html = `<video controls playsinline preload="metadata" poster="${base}poster.jpg" aria-label="Memory Walk with captions"><track kind="captions" srclang="en" label="English" src="${base}captions.vtt"></video>`;
  } else if (kind === "step") {
    const step = lesson.visualSteps[i];
    html = `<img class="step" src="${base}step${i + 1}.jpg" alt=""><p>${safe(step.description)}</p>
      ${i < 2 ? button("step:" + (i + 1), "Next step") : button("step:0", "Repeat steps")}`;
  } else html = lesson.transcript.map((x) => "<p>" + safe(x) + "</p>").join("");
  panel(
    html +
      button("pip", "Back to lesson") +
      cta("study:0", p.memory.R11 ? "Review Market run" : "Try Market run"),
  );
  const video = sheet.querySelector("video");
  if (video) {
    video.onerror = () =>
      (video.outerHTML =
        "<p>Video unavailable. Read the example or try the problem.</p>" +
        button("transcript", "Read transcript"));
    video.src = base + "memory.mp4";
  }
}
function study(t: Task) {
  currentTask = t;
  const s = p.studying!;
  const heading =
    badge(
      t.id +
        " · " +
        (p.memory[t.id]
          ? "Review"
          : p.guided
            ? "Guided practice"
            : "Free practice"),
    ) +
    "<h2>" +
    safe(t.name) +
    "</h2>";
  const body = s.hidden
    ? `<p>${safe(t.q)}</p><form id="recall" autocomplete="off">${t.labels.map((x) => `<label>${safe(x)}<input maxlength="30" required autocomplete="off" autocorrect="off" spellcheck="false"></label>`).join("")}<button class="cta">Check recall</button></form>
    ${s.help ? "<p>" + safe(t.hint) + "</p>" : button("hint", "Show hint")}`
    : `<p>Picture each object at its stop. Hide them when you’re ready.</p><ol>${t.study.map((x) => "<li>" + safe(x) + "</li>").join("")}</ol>${cta("hide", "Hide and recall")}`;
  panel(
    heading +
      body +
      button("reveal", "Show worked answer", "quiet") +
      button("pip", "Back to lesson"),
  );
}
async function checkRecall(input: string[] | null) {
  const t = currentTask!;
  let result!: ReturnType<typeof recall>;
  if (
    !(await change((s) => {
      result = recall(s, t, input);
    }))
  )
    return;
  const n = lesson!.items.findIndex((x) => x.id === t.id) + 1;
  panel(
    badge(
      "Unscored · " +
        (result.help
          ? "Help used"
          : result.guided
            ? "Guided"
            : "Free practice"),
    ) +
      `<h2>${input ? result.correct.filter(Boolean).length + " of " + t.key.length + " stops" : "Worked answer"}</h2>
    ${t.labels.map((v, i) => `<p>${safe(v)} · ${safe(t.key[i])} ${input ? (result.correct[i] ? "✓" : "· Revisit") : ""}</p>`).join("")}
    <p>${safe(t.why)}</p><p><a href="${base}workbook.pdf#page=20" target="_blank" rel="noopener">Answer key · page 20</a></p>
    ${n < 3 ? button("study:" + n, "Choose " + lesson!.items[n].key.length + " stops") : ""}${button("pip", "All routes")}${button("close", "Done")}`,
  );
}
function exportCopy() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(p)], { type: "application/json" }),
  );
  a.download = "witlap-synthetic.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
async function respond(value: string) {
  if (!playing || !p.active) return;
  const lap = p.active;
  const ok = await change((s) => answer(s.active!, value));
  if (ok && p.active !== lap) {
    switching = false;
    render();
  }
}
async function action(key: string) {
  if (working) return;
  const [a, arg] = key.split(":"),
    i = Number(arg);
  if (a === "close") {
    close();
    return;
  }
  if (a === "reload") {
    location.reload();
    return;
  }
  if (a === "export") {
    exportCopy();
    return;
  }
  if (a === "page") {
    playing = false;
    justCompleted = false;
    page = i;
    render();
    if (!i && (!packet || packet.date !== ist())) void refresh();
    return;
  }
  if (a === "retry") {
    await refresh();
    return;
  }
  if (a === "backup") {
    panel(
      "<h2>Backup</h2><p>This preview keeps synthetic progress on this device. Existing cloud copies remain in the original app.</p>" +
        button("export", "Export synthetic progress") +
        button("close", "Done"),
    );
    return;
  }
  if (a === "profile") {
    if (vault.blocked || invalid)
      return out("Reload before switching profiles. Export this copy first.");
    working = true;
    justCompleted = false;
    user = user === "A" ? "B" : "A";
    try {
      sessionStorage.setItem("witlap-demo", user);
    } catch {}
    try {
      await readProfile();
      page = 0;
      render();
    } finally {
      working = false;
    }
    return;
  }
  if (a === "clear") {
    panel(
      "<h2>Clear this demo profile?</h2><p>Only this V5 profile on this browser is affected.</p>" +
        button("confirm", "Clear profile") +
        button("close", "Cancel"),
    );
    return;
  }
  if (a === "confirm") {
    if (
      await change((s) => {
        delete s.studying;
        Object.assign(s, blank(), { revision: s.revision });
      })
    ) {
      close();
      page = 0;
      render();
    }
    return;
  }
  if (a === "start" || a === "resume") {
    if (invalid) return;
    if (a === "start") {
      if (busy || !packet) return;
      const shown = packet;
      // Only a fresh server day can start a new lap. Resume is entirely local.
      await refresh();
      if (
        !packet ||
        page !== 0 ||
        playing ||
        p.active ||
        packet.date !== shown.date ||
        packet.release !== shown.release
      )
        return;
      if (!(await change((s) => start(s, packet!)))) return;
    }
    playing = !!p.active;
    switching = false;
    render();
    return;
  }
  if (a === "pause") {
    playing = false;
    render();
    return;
  }
  if (a === "answer") return respond(arg);
  if (a === "keep") return respond(p.active!.locked);
  if (a === "switch") {
    const l = p.active!,
      c = l.packet.cards[l.lines.length];
    if (c.options.length === 2)
      return respond(c.options.find((o) => o.id !== l.locked)!.id);
    switching = true;
    render();
    return;
  }
  if (a === "unswitch") {
    switching = false;
    render();
    return;
  }
  if (["read", "reread", "advance"].includes(a)) {
    if (
      await change((s) => {
        if (a === "advance") advance(s);
        else if (a === "read") s.active!.phase = "ask";
        else {
          s.active!.reread = true;
          s.active!.help = true;
        }
      })
    ) {
      if (!p.active) {
        playing = false;
        page = 0;
        justCompleted = true;
      }
      render();
    }
    return;
  }
  if (a === "finish") {
    board.innerHTML =
      hero("All done for today", "See you next time", "winner") +
      "<p>Your report is in Progress. You can stop here.</p>" +
      button("page:2", "Open Progress");
    window.scrollTo(0, 0);
    return;
  }
  if (a === "report") {
    panel(report(p.history[i]));
    return;
  }
  if (a === "print") {
    window.print();
    return;
  }
  if (a === "share") {
    share();
    return;
  }
  if (a === "copy") {
    await navigator.clipboard.writeText(location.origin + "/v5/");
    close();
    out("Private link copied.");
    return;
  }
  if (a === "drill") {
    const selected = drills.find((d) => d.id === arg);
    if (!selected) return;
    const prior = !!p.practice[arg];
    if (
      !prior &&
      !(await change((s) => {
        s.practice[arg] = { correct: null, assisted: false };
      }))
    )
      return;
    drill(selected, false, prior);
    return;
  }
  if (a === "worked") {
    const d = activeDrill!;
    if (
      p.practice[d.id]?.correct == null &&
      !(await change((s) => {
        s.practice[d.id] = { assisted: true, correct: null };
      }))
    )
      return;
    drill(d, true);
    return;
  }
  if (a === "try") return tryDrill(arg);
  if (a === "focus") {
    focusPanel();
    return;
  }
  if (a === "rehearse") {
    panel("");
    rehearsal(sheet, !!focusRecord(), close, focusPanel);
    return;
  }
  if (a === "warm" || a === "practice") {
    panel("");
    stop = runFocus(sheet, focusDay(), true, () => {});
    return;
  }
  if (a === "run") {
    if (focusBusy) {
      stop();
      focusBusy = false;
    }
    return timed();
  }
  if (a === "pip") return openLesson();
  if (a === "watch" || a === "transcript" || a === "step")
    return teaching(a, i);
  if (a === "study" && lesson) {
    const t = lesson.items[i];
    if (p.studying && p.studying.id !== t.id) {
      panel(
        "<p>Finish the open route before changing tasks.</p>" +
          button(
            "study:" + lesson.items.findIndex((x) => x.id === p.studying?.id),
            "Resume route",
          ),
      );
      return;
    }
    if (
      !p.studying &&
      !(await change((s) => {
        s.studying = { id: t.id, hidden: false, help: false };
      }))
    )
      return;
    study(t);
    return;
  }
  if (a === "hide" || a === "hint") {
    const drafts = [...sheet.querySelectorAll("input")].map((e) => e.value);
    if (
      await change((s) => {
        if (a === "hide") s.studying!.hidden = true;
        else s.studying!.help = true;
      })
    ) {
      study(currentTask!);
      sheet.querySelectorAll("input").forEach((e, i) => {
        e.value = drafts[i] ?? "";
      });
    }
    return;
  }
  if (a === "reveal") return checkRecall(null);
}
function handle(error: unknown) {
  if (dialog.open)
    panel(
      "<p>That action was interrupted. Your saved result is unchanged.</p>" +
        button("close", "Done"),
    );
  else out("Something interrupted this action. Please try again.");
}
document.addEventListener("click", (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-a],[data-act]");
  if (!b) return;
  e.preventDefault();
  out("");
  void action(b.dataset.a || b.dataset.act!).catch(handle);
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const values = [...f.querySelectorAll("input")].map((x) => x.value);
  if (f.id === "number") void respond(values[0]).catch(handle);
  if (f.id === "try") void tryDrill(String(Number(values[0]))).catch(handle);
  if (f.id === "recall") void checkRecall(values).catch(handle);
});
document.addEventListener("change", (e) => {
  const target = e.target as HTMLSelectElement;
  if (target.id === "sample") {
    sample = Number(target.value);
    render(false);
    $("#sample").focus();
  }
});
async function boot() {
  history.replaceState(null, "", location.href);
  try {
    if (sessionStorage.getItem("witlap-demo") === "B") user = "B";
  } catch {}
  try {
    await vault.open();
    await readProfile();
  } catch {
    vault.blocked = true;
    actions();
  }
  render(false);
  void refresh();
  void fetch("/v5/features", { cache: "no-store", redirect: "error" })
    .then((r) => r.json())
    .then((v) => {
      enabled = v.r1 === true;
      lab = v.lab === true;
      if ([1, 2].includes(page) && !playing && !dialog.open) render(false);
    })
    .catch(() => {});
  if ("serviceWorker" in navigator)
    void navigator.serviceWorker
      .register("/v5/sw.js", { scope: "/v5/" })
      .catch(() => out("Offline launch is unavailable on this browser."));
  window.addEventListener("online", () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && (!packet || packet.date !== ist())) void refresh();
  });
}
void boot();
