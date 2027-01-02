import {
  answer,
  advance,
  blank,
  dayIndex,
  facts,
  ist,
  label,
  recordFocus,
  RESULT_LIMIT,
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
import { hourLesson } from "./experience/hour.ts";
import { createLab } from "../think/lab.ts";
import { lessons as techniques } from "../think/engine.ts";
const dojo = createLab({
  render,
  out: (s) => out(s),
  button,
  panel,
  page: () => page,
  closed: () => !dialog.open,
  enter(id) {
    if (page !== 4) {
      page = 4;
      playing = false;
      navigate(4);
    }
    if (id) {
      const method = history.state?.lesson ? "replaceState" : "pushState";
      history[method]({ page: 4, lesson: id }, "", "/v5/#learn/" + id);
    } else if (history.state?.lesson) {
      history.back();
      return;
    }
    dojo.setId(id);
    render();
  },
});
import { merge, verify, trends, sameSnapshot } from "../rc/sync.ts";
import { archive } from "../rc/archive.ts";
import type { Connection, Book } from "../rc/connect.ts";
const qa =
  location.pathname === "/v5/qa/" ||
  document.documentElement.hasAttribute("data-qa");
const vault = new Vault(qa ? undefined : "witlap-rc1-device-1");
let user = qa ? "A" : "guest",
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
// Only display the other tab's committed Focus result. Keep our revision and
// unsynchronised answers intact so a subsequent write still checks for conflict.
let observed: { owner: string; result: Profile["focus"][number] } | undefined;
const focusRecord = () =>
  p.focus.find((x) => x.day === focusDay()) ??
  (observed?.owner === user && observed.result.day === focusDay()
    ? observed.result
    : undefined);
const focusUpdates =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel("witlap-focus-changed")
    : null;
async function checkFocus() {
  if (focusRecord() || vault.blocked || invalid || !vault.db) return true;
  const owner = user,
    day = focusDay(),
    epoch = panelEpoch;
  const latest = await vault.read(owner);
  if (
    user !== owner ||
    day !== focusDay() ||
    epoch !== panelEpoch ||
    focusBusy ||
    working
  )
    return false;
  const result = latest.focus.find((x) => x.day === day);
  if (result) {
    observed = { owner, result };
    render(false);
  }
  return true;
}
if (focusUpdates)
  focusUpdates.onmessage = async () => {
    if (page !== 1 || focusBusy || focusRecord()) return;
    try {
      if (
        (await checkFocus()) &&
        focusRecord() &&
        dialog.open &&
        sheet.querySelector('[data-a="warm"],.focusRun,[data-act="run"]')
      )
        focusPanel();
    } catch {
      // Advisory only. The timed start and commit always recheck the vault.
    }
  };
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
const inHour = () => page === 4 && history.state?.hour === true && !qa;
const hour = hourLesson({
  button,
  safe,
  render,
  out,
  active: inHour,
  enter() {
    dojo.setId("");
    page = 4;
    playing = false;
    history.pushState({ page: 4, hour: true }, "", location.href);
    render();
  },
  leave() {
    history.back();
  },
});
async function readProfile() {
  observed = undefined;
  try {
    p = await vault.read(user);
  } catch (e) {
    p = blank();
    if (e instanceof Conflict) invalid = true;
    else vault.blocked = true;
  }
  await dojo.load(vault.db, user);
  if (!qa) await hour.load(vault.db, user);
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
function capacity() {
  return (
    "<p>This preview holds " +
    RESULT_LIMIT +
    " results per activity. All your originals are still here. Download a copy before you change devices. Free practice stays open.</p>" +
    button("export", "Download progress")
  );
}
function priority() {
  const a = dojo.nextLesson(),
    state = hour.status();
  if (state === "resume" || (state === "due" && a?.action !== "resume"))
    return {
      id: "hour:open",
      title: "Scale to one hour",
      why:
        state === "resume"
          ? "Continue from your saved step."
          : "Try a different problem from memory.",
      label: state === "resume" ? "Resume lesson" : "Start review",
    };
  if (a && (a.action === "resume" || a.action === "review"))
    return {
      id: "lab:open:" + a.id,
      title: a.title,
      why: a.reason,
      label: a.action === "resume" ? "Resume lesson" : "Start review",
    };
  return null;
}
function front() {
  const focus = priority(),
    lesson = dojo.nextLesson(),
    rows = dojo.evidence(),
    last = p.history[0];
  const attempts = rows.reduce((n, r) => n + r.independentTried, 0),
    correct = rows.reduce((n, r) => n + r.independent, 0);
  const proof = attempts
    ? correct + " of " + attempts + " on your own · Multiplication"
    : last
      ? "Last lap · " +
        facts(last).initial +
        "/5 first try · " +
        facts(last).final +
        "/5 final"
      : hour.status() === "done"
        ? "View your one-hour results"
        : "Your first lap sets a starting point.";
  const lap = packet
    ? button("start", "Start my lap", focus ? "" : "cta")
    : error
      ? '<p role="status">' +
        safe(error) +
        "</p>" +
        button("retry", "Try again")
      : '<div class="skeleton" aria-label="Getting today’s lap"></div>';
  const row = (id: string, title: string, desc: string, path: string) =>
    '<button class="path" data-a="' +
    safe(id) +
    '"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    path +
    '"/></svg><span><b>' +
    safe(title) +
    "</b><small>" +
    safe(desc) +
    '</small></span><span aria-hidden="true">›</span></button>';
  return (
    '<div class="today"><div class="launch"><div class="tag">' +
    (focus ? focus.label : "Daily Lap · 5 questions") +
    '</div><div class="launch-head"><h1>' +
    safe(focus?.title ?? "Think before you trust.") +
    "</h1>" +
    image("pip") +
    "</div><p>" +
    safe(
      focus?.why ??
        "Make your own call. Twice, Pip will offer advice that could be wrong.",
    ) +
    "</p>" +
    (focus ? cta(focus.id, focus.label) : lap) +
    "</div>" +
    '<div class="next-set"><h2>Train a technique</h2>' +
    (focus?.id === "hour:open"
      ? row(
          "page:1",
          "More practice",
          "Try a different skill",
          "M3 5h18M3 12h18M3 19h18",
        )
      : row(
          "hour:open",
          "Scale to one hour",
          hour.status() === "resume"
            ? "Continue your saved lesson"
            : hour.status() === "due"
              ? "A new check is ready"
              : hour.status() === "disputed"
                ? "Conflict paused — check details"
                : hour.status() === "unavailable"
                  ? "Reload to check saved work"
                  : hour.status() === "done"
                    ? "Review your results"
                    : "Build a timeline with Pip",
          "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M12 7v5l4 2",
        )) +
    (lesson && focus?.id !== "lab:open:" + lesson.id
      ? row(
          "lab:open:" + lesson.id,
          lesson.title,
          lesson.reason,
          "M4 7h16M8 3v8m7 3 5 6m0-6-5 6M4 17h7",
        )
      : "") +
    "<h2>How it’s going</h2>" +
    row("page:2", "Your progress", proof, "M4 3v17h17M9 15v-4m5 4V6m5 9V9") +
    "</div>" +
    '<div class="options-home">' +
    (focus ? "<h2>Daily Lap</h2>" + lap : "") +
    (!p.history.length
      ? button("guide", "How does it work?", "quiet") + dojo.welcome()
      : button("report:0", "View last report")) +
    button("page:1", "Explore free practice", "quiet") +
    "</div></div>"
  );
}
function home() {
  const l = p.active,
    result = complete();
  if (l)
    return (
      hero("Pick up where you left off", date(l.packet.date)) +
      `<div class="panel">${progress(l)}<h2>${headings[position(l)]}</h2><p>Question ${position(l) + 1} of 5 · ${l.phase === "advice" ? "Your first choice is locked" : l.phase === "review" ? "Check the explanation" : "Ready when you are"}</p>${cta("resume", "Resume")}</div>`
    );
  if (result) return finish(result) + (!qa ? dojo.invite() : "");
  if (p.history.length >= RESULT_LIMIT)
    return (
      hero("Your saved laps are full", "Progress") +
      capacity() +
      button("page:1", "Explore free practice")
    );

  if (!qa) return front();
  return (
    hero("Take five for yourself.", packet ? date(packet.date) : "Daily Lap") +
    `<section class="panel welcome"><h2>Five questions. Your call.</h2><p>Think first. Pip offers a tip on two questions. It might be wrong.</p>
    <div class="pills">${["Numbers", "Reading", "Logic", "Rates"].map(tag).join("")}</div>
    ${packet ? cta("start", "Start my lap") : error ? `<p role="status">${safe(error)}</p>${button("retry", "Try again")}` : '<div class="skeleton" aria-label="Getting today’s lap"></div>'}
    </section>${button("page:1", "Explore free practice", "quiet")}${p.history.length ? button("report:0", "View last report") : ""}`
  );
}
const position = (l: Lap) => l.lines.length - (l.phase === "review" ? 1 : 0);
function progress(l: Lap) {
  const i = position(l);
  return `<div class="progress" role="progressbar" aria-label="Daily Lap" aria-valuemin="1" aria-valuemax="5" aria-valuenow="${i + 1}" aria-valuetext="Question ${i + 1} of 5">${l.packet.cards.map((_, j) => `<b class="${j < i ? "past" : j === i ? "now" : ""}"></b>`).join("")}</div>`;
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
        : `<form id="number"><label for="digits">Your answer in ${safe(c.unit)}</label><input id="digits" inputmode="numeric" enterkeyhint="done" title="Type up to six digits without spaces or a decimal point" pattern="[0-9]{1,6}" required autocomplete="off" placeholder="Whole number"><button type="submit" class="cta">Check answer</button></form>`) +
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
function breakdown(l: Lap, suggestion = "") {
  const f = facts(l);
  return `<div class="scores"><div><b>${f.initial}/5</b>First try</div><div><b>${f.final}/5</b>Final</div></div>
    <p>${f.changed.length} changed · ${f.gained.length} gained · ${f.lost.length} lost</p>
    ${suggestion}<div class="skills">${Object.entries(f.bySkill)
      .map(([k, v]) => `<div><span>${k}</span><b>${v.join("/")}</b></div>`)
      .join("")}</div>`;
}
function finish(l: Lap) {
  const n = next(l, p),
    i = p.history.indexOf(l);
  const repair = !qa && hour.offer(l);
  const follow = qa ? null : priority();
  const task = repair
    ? {
        id: "hour:repair",
        title: "Build an hour with Pip",
        why: repair.corrected
          ? "You corrected the rate. See why the time matters."
          : "The cart travelled for 90 minutes. Find out how far it goes in 60.",
      }
    : follow
      ? {
          id: follow.id,
          title: follow.label + " · " + follow.title,
          why: follow.why,
        }
      : null;
  const drillKey = n ? "drill:" + n.drill.id : "page:1",
    drillTitle = n?.drill.title ?? "Choose free practice";
  const choice =
    '<section class="panel suggestion">' +
    badge(
      task
        ? "Next step · Optional"
        : n?.review
          ? "Review"
          : n?.drill.id === "S"
            ? "Optional challenge"
            : "Suggested practice",
    ) +
    "<p>" +
    safe(
      task?.why ??
        (n
          ? n.drill.skill + " · " + n.drill.level + " · Unscored"
          : "Choose your own pace."),
    ) +
    "</p>" +
    cta(task?.id ?? drillKey, task?.title ?? drillTitle) +
    "</section>";
  return (
    hero("Lap complete", date(l.packet.date), "winner") +
    breakdown(
      l,
      choice +
        '<div class="pair">' +
        button("report:" + i, "View report") +
        button("finish", "Finish here") +
        "</div>",
    ) +
    (task ? button(drillKey, drillTitle, "list") : "") +
    (repair && drillKey !== "drill:P5"
      ? button("drill:P5", "Shorter rate exercise", "list")
      : "") +
    button("share", "Preview sharing", "quiet")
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
    <h3>${safe(c.prompt)}</h3>${c.passage ? `<p>${safe(c.passage)}</p><small>${r.reread ? "Read again" : "Read once"} · ${r.help ? "Help used" : "No help used"}</small>` : ""}
    <p>First · ${safe(label(c, r.first))}<br>Final · ${safe(label(c, r.final))}<br>
    ${c.advice ? "Pip · " + safe(label(c, c.advice.option_id)) + "<br>" : ""}Answer · ${safe(label(c, c.key))}</p>
    <p>${safe(c.why)}</p></section>`;
    })
    .join(
      "",
    )}<small>Synthetic release ${safe(l.packet.release.slice(0, 12))} · Revisions ${l.packet.cards.map((c) => c.version).join(" / ")}</small>
  ${cta("print", "Print or save PDF")}${button("close", "Done")}`;
}
import { series } from "../rc/series.ts";
let allLessons = false;
const lessonPlayer = series({
  safe,
  button,
  panel,
  sheet,
  read: () => p.lessons ?? {},
  save: (id, mark) =>
    change((s) => {
      s.lessons ??= {};
      s.lessons[id] ??= mark;
    }),
});
function practice() {
  return (
    hero("Practice your way", "Free · Unscored", "reader") +
    `<section class="panel">${badge("Focus")}<h2>Tap or wait?</h2><p>Tap for circles. Let diamonds pass.</p>
  ${cta("rehearse", "Untimed rehearsal")}${!focusRecord() && p.focus.length >= RESULT_LIMIT ? capacity() : button("focus", focusRecord() ? "View original" : "One-minute round")}</section>
  ${enabled ? '<section class="panel">' + badge("Learn with Pip · Play & Solve") + "<h2>The memory walk</h2>" + button("pip", "Try Memory Walk") + "</section>" : ""}
  ${allLessons ? '<section class="panel">' + badge("Play & Solve") + "<h2>Learn with Pip</h2>" + button("learn:list", "Browse private lessons") + "</section>" : ""}
  ${qa ? "" : dojo.suggestion() + button("case:open:advice", "AI vs You") + button("case:open:arcade", "Mind Arcade") + button("case:open:story", "Pip Adventures")}<h2>Free practice</h2>${drills.map((d) => button("drill:" + d.id, d.title + " · " + d.level + (p.practice[d.id] ? " · Review" : ""), "list")).join("")}`
  );
}
let sample = 0;
function journey() {
  const e = example(sample),
    d = choose(p, "Reading", e.offer);
  const overview =
    hero("My Journey", "Progress", "winner") +
    (!lab ? routeCard() : "") +
    (!qa ? hour.summary() + dojo.insights() : "") +
    `<h2>Saved laps${p.history.length ? " · " + p.history.length : ""}</h2>${p.history.map((l, i) => (i === 5 ? "<details><summary>Earlier laps</summary>" : "") + button("report:" + i, date(l.packet.date) + " · " + facts(l).final + "/5", "list")).join("") || "<p>Complete your first lap to see a report.</p>"}${p.history.length > 5 ? "</details>" : ""}`;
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
let accountId = "",
  connection: Promise<Connection> | undefined,
  books: Book[] = [],
  draft:
    | {
        owner: string;
        revision: number;
        version: string | null;
        state: Profile;
        guest: boolean;
      }
    | undefined,
  remoteCopy: Profile | undefined;
function client() {
  const path = "/v5/connect.js";
  return (connection ??= import(path)
    .then((m: typeof import("../rc/connect.ts")) => m.connect())
    .catch((e) => {
      connection = undefined;
      throw e;
    }));
}
function accounts() {
  return (
    hero(
      accountId ? "Your account" : "Your space",
      accountId ? "Signed in" : "Guest · This browser",
      "reader",
    ) +
    '<section class="panel"><h2>' +
    (accountId ? "Recovery & books" : "Keep your place") +
    "</h2>" +
    (accountId
      ? "<p>Your account and guest progress are separate. Only a confirmed backup sends synthetic practice to this account. Sign out before sharing this device.</p>" +
        cta("acct:sync", "Compare backup") +
        button("acct:guest", "Bring in guest progress") +
        button("acct:books", "My books") +
        button("acct:logout", "Sign out of this tab", "quiet")
      : "<p>Play without an account. Your progress stays on this browser. Sign in to use a separate account space, private books and optional backup.</p>" +
        cta("acct:signin", "Sign in with Google") +
        button("acct:restore", "Reconnect session", "quiet") +
        button("acct:archive", "Earlier results on this device")) +
    button("export", "Download progress") +
    "</section>" +
    '<details><summary>Earlier WitLap & research</summary><p>These open the original app. Your two histories stay separate. Use Back to return.</p><a href="/#stats" class="button">Original reports & PDFs</a><a href="/#library" class="button">Original practice paths</a><a href="/#notes" class="button">Research notes</a></details>'
  );
}
function routeCard() {
  if (!p.history.length) return "";
  const rows = trends(p).filter((x) => x.n),
    suggestion = rows.find((x) => x.offer === "Gentle" && x.drill);
  return (
    '<section class="panel">' +
    badge("First answers") +
    (rows.length
      ? rows
          .map(
            (x) =>
              "<p><strong>" +
              safe(x.skill) +
              "</strong> · " +
              x.correct +
              " of " +
              x.n +
              " correct</p>",
          )
          .join("") +
        "<p>Up to five distinct Core problems per skill. Help, rereads and recognised repeats stay out.</p>"
      : "<p>No eligible Core answers yet. You can practise any skill.</p>") +
    (suggestion
      ? "<p>Try a gentler " +
        suggestion.skill +
        " exercise after recent misses. Your score stays the same.</p>" +
        cta("drill:" + suggestion.drill!.id, suggestion.drill!.title)
      : "") +
    "</section>"
  );
}
let networkBusy = false,
  panelEpoch = 0;
async function account(op: string, num?: string) {
  if (qa || networkBusy) return;
  if (op === "signin") {
    panel(
      '<h2>Use a Google account</h2><p>Internal testing only. Use a test account and synthetic answers. Google and Supabase handle sign-in. Your guest lap stays here.</p><label class="consent"><input type="checkbox" id="adult"> I’m 18 or older and agree to sign in.</label>' +
        cta("acct:login", "Continue with Google") +
        button("close", "Stay a guest"),
    );
    return;
  }
  if (op === "archive" && !accountId) {
    try {
      const rows = archive(localStorage);
      panel(
        "<h2>Earlier results</h2>" +
          (rows
            .map(
              (h: {
                day: number;
                first: number;
                final: number;
                focus: boolean;
                details: boolean;
              }) =>
                "<p>" +
                date(new Date(h.day * 86400000).toISOString().slice(0, 10)) +
                "<br>First " +
                h.first +
                "/5 · Final " +
                h.final +
                "/5" +
                (h.focus ? " · Focus saved" : "") +
                (h.details ? "" : " · Summary only") +
                "</p>",
            )
            .join("") || "<p>No earlier reports on this browser.</p>") +
          '<a class="button" href="/#stats">Open original reports</a>',
      );
    } catch {
      out("Earlier results could not be read. The original copy is unchanged.");
    }
    return;
  }
  if (op === "login" && !$<HTMLInputElement>("#adult")?.checked) {
    const box = $<HTMLInputElement>("#adult");
    if (box) {
      box.required = true;
      box.reportValidity();
    }
    return;
  }
  if (op === "remote" && accountId && remoteCopy) {
    exportCopy(remoteCopy);
    return;
  }
  networkBusy = true;
  const atRequest = panelEpoch;
  try {
    if (op === "logout") {
      try {
        await (await client()).logout();
      } finally {
        for (const k of [
          "witlap-rc1-auth",
          "witlap-rc1-auth-start",
          "witlap-rc1-auth-code-verifier",
          "witlap-rc1-auth-user",
        ])
          sessionStorage.removeItem(k);
        location.replace("/v5/");
      }
      return;
    }
    if (vault.blocked || invalid) throw Error("storage");
    if (op === "login" && !accountId) {
      const auth = await client();
      if (!dialog.open || atRequest !== panelEpoch) return;
      await auth.login(() => dialog.open && atRequest === panelEpoch);
      return;
    }
    if (op === "restore" && !accountId) {
      await (await client()).resume(null);
      location.reload();
      return;
    }
    if (!accountId) return;
    const id = accountId,
      rev = p.revision;
    const show = (html: string) => {
      if (
        id === accountId &&
        rev === p.revision &&
        page === 3 &&
        panelEpoch === atRequest
      )
        panel(html);
    };
    if (op === "books") {
      const list = await (await client()).shelf(id);
      if (
        !Array.isArray(list) ||
        !list.every(
          (b) =>
            /^[a-z0-9-]{1,80}$/.test(b.slug) &&
            Number.isSafeInteger(b.total) &&
            b.total > 0 &&
            Number.isSafeInteger(b.edition) &&
            typeof b.title === "string",
        )
      )
        throw Error();
      if (atRequest !== panelEpoch) return;
      books = list;
      show(
        "<h2>My books</h2>" +
          (books
            .map((b, i) =>
              button(
                "acct:book:" + i + "-1",
                b.title + " · Edition " + b.edition,
              ),
            )
            .join("") || "<p>No editions available for this account.</p>"),
      );
      return;
    }
    if (op === "book") {
      const [index, n] = (num || "").split("-").map(Number),
        b = books[index];
      if (!b || !Number.isInteger(n) || n < 1 || n > b.total) return;
      const data = await (await client()).page(id, b.slug, n);
      if (data.total !== b.total || typeof data.body !== "string")
        throw Error();
      const turn = (n: number, label: string) =>
        button("acct:book:" + index + "-" + n, label);
      show(
        "<h2>" +
          safe(b.title) +
          "</h2>" +
          badge("Edition " + b.edition + " · " + n + " / " + b.total) +
          '<article class="readerText">' +
          safe(data.body) +
          '</article><div class="pair">' +
          (n > 1 ? turn(n - 1, "Previous") : "") +
          (n < b.total ? turn(n + 1, "Next page") : "") +
          "</div>" +
          button("acct:books", "Back to books"),
      );
      return;
    }
    if (op === "sync" || op === "guest") {
      draft = undefined;
      remoteCopy = undefined;
      const guest = op === "guest";
      const r = guest
        ? { state: await vault.read("guest"), version: null }
        : await (await client()).read(id);
      if (rev !== p.revision || page !== 3 || panelEpoch !== atRequest) return;
      const source = r ? verify(r.state) : blank();
      remoteCopy = source;
      const state = merge(p, source);
      draft = {
        owner: id,
        revision: rev,
        version: r?.version ?? null,
        state,
        guest,
      };
      const counts = (s: Profile) =>
        s.history.length +
        " laps · " +
        s.focus.length +
        " Focus rounds" +
        (s.active ? " · In progress" : "");
      show(
        "<h2>" +
          (guest ? "Copy guest results?" : "Review changes") +
          "</h2><p>Account on device · " +
          counts(p) +
          "</p><p>" +
          (guest ? "Guest" : "Cloud") +
          " · " +
          counts(source) +
          "</p><p>Combined · " +
          counts(state) +
          "</p><p>Includes answers, unscored practice and saved progress. " +
          (guest
            ? "Your guest copy stays on this device."
            : "Choose where to save the combined copy. Your other copy will stay as it is.") +
          "</p>" +
          cta("acct:apply", "Combine on this device") +
          (guest ? "" : button("acct:save", "Save combined cloud copy")) +
          button("close", "Cancel"),
      );
      return;
    }
    if ((op === "apply" || op === "save") && draft) {
      const d = draft;
      draft = undefined;
      if (d.owner !== id || d.revision !== rev) throw Error("stale");
      if (op === "apply") {
        if (!(await change((x) => Object.assign(x, d.state)))) return;
        showDone(
          vault.blocked
            ? "Combined for this tab only. Download before closing."
            : "Combined on this device.",
        );
        render(false);
      } else if (!d.guest) {
        if ((await vault.read(user)).revision !== rev) throw Error("stale");
        const ack = await (await client()).save(id, d.state, d.version);
        if (
          !ack.version ||
          ack.version === d.version ||
          !sameSnapshot(ack.state, d.state)
        )
          throw Error("stale");
        show(
          "<h2>Backup saved</h2><p>Device progress is unchanged.</p>" +
            button("close", "Done"),
        );
      }
    }
  } catch (e) {
    draft = undefined;
    const code = (e as Error).message;
    const msg =
      code === "stale"
        ? "A newer copy exists. Compare again before saving."
        : remoteCopy && ["sync", "guest"].includes(op)
          ? "These histories differ or exceed the backup limit. Both originals are preserved."
          : code === "storage"
            ? "Reload saved progress before connecting."
            : "Couldn’t verify access. Check your connection or sign in again.";
    if ((page === 3 || op === "login") && atRequest === panelEpoch)
      panel(
        "<h2>Couldn’t continue</h2><p>" +
          msg +
          "</p>" +
          (remoteCopy && accountId
            ? button("acct:remote", "Download other copy")
            : "") +
          button("close", "Done"),
      );
  } finally {
    networkBusy = false;
  }
}
function showDone(value: string) {
  panel("<h2>" + safe(value) + "</h2>" + button("close", "Done"));
}
async function recover() {
  const params = new URLSearchParams(location.search),
    code = params.get("code"),
    cancel = params.has("error") || location.hash.includes("error=");
  if (location.search || location.hash) history.replaceState(null, "", "/v5/");
  if (cancel) {
    try {
      sessionStorage.removeItem("witlap-rc1-auth-start");
      sessionStorage.removeItem("witlap-rc1-auth-code-verifier");
    } catch {}
    out("Sign-in cancelled. Guest progress is still here.");
    return;
  }
  try {
    if (
      code &&
      (!sessionStorage.getItem("witlap-rc1-auth-start") ||
        !sessionStorage.getItem("witlap-rc1-auth-code-verifier"))
    )
      throw Error("expired");
    if (code || sessionStorage.getItem("witlap-rc1-auth")) {
      accountId = await (await client()).resume(code);
      user = "account:" + accountId;
    }
  } catch {
    out(
      "Couldn’t confirm your session. Guest mode is active. Reconnect in Profile.",
    );
  }
}

function library() {
  if (!qa) return accounts() + dojo.extra(p);
  return (
    hero("Your space", "Private preview", "reader") +
    `<section class="panel"><h2>Demo profile ${user}</h2><p>Two separate practice profiles share today’s five questions. Your choices stay on this device. Keep this preview for internal tests only.</p>
  ${button("profile", "Switch to profile " + (user === "A" ? "B" : "A"))}${button("export", "Export synthetic progress")}
  ${button("backup", "Backup")}${button("clear", "Clear this profile", "quiet")}</section><h2>Original library and backup</h2>
  <p>Original laps, history, books and optional cloud backup stay in the earlier app. V5 samples stay separate.</p>
  <a class="button" href="/">Open original WitLap</a>`
  );
}
// One navigation step above Home, plus one for an open sheet.
function navigate(pageIndex: number, inLap = false) {
  const state = { page: pageIndex, lap: inLap };
  const nested = !!(history.state?.page || history.state?.lap);
  if (!pageIndex && !inLap && nested) {
    history.back();
  } else if (nested) history.replaceState(state, "", location.href);
  else if (pageIndex || inLap) history.pushState(state, "", location.href);
}
function render(focus = true) {
  if (playing && !p.active) playing = false;
  board.innerHTML = playing
    ? question(p.active!)
    : inHour()
      ? hour.screen()
      : [home, practice, journey, library, dojo.view][page]();
  board.toggleAttribute("data-hour", inHour());
  if (inHour()) hour.draw();
  else if (!qa && page === 4 && !dojo.id())
    board
      .querySelector(".lesson-link")
      ?.insertAdjacentHTML("afterend", hour.card());
  if (page === 3 && !qa) dojo.about();
  $("nav").hidden = playing;
  document
    .querySelectorAll<HTMLElement>("[data-page]")
    .forEach((b, i) =>
      b.setAttribute(
        "aria-current",
        page === Number(b.dataset.page) ? "page" : "false",
      ),
    );
  $("#who").textContent = qa ? "Demo " + user : accountId ? "Account" : "Guest";
  $("header button").setAttribute(
    "aria-label",
    $("#who").textContent + " · Library and account settings",
  );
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
  panelEpoch++;
  sheet.querySelector("video")?.pause();
  stop();
  stop = () => {};
  lessonPlayer.reset();
  draft = undefined;
  remoteCopy = undefined;
  books = [];
  sheet.replaceChildren();
  dialog.close();
  dialog.classList.remove("sharing");
  focusBusy = false;
  const op = remembered?.dataset.a;
  dojo.leave();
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
window.onpopstate = (ev) => {
  if (dialog.open) {
    dismiss();
    return;
  }
  // A programmatic Close already restored focus and scroll.
  const target = [0, 1, 2, 3, 4].includes(ev.state?.page) ? ev.state.page : 0;
  const lap = !!(ev.state?.lap && p.active);
  if (
    !ev.state?.hour &&
    !board.hasAttribute("data-hour") &&
    page === target &&
    playing === lap &&
    (page !== 4 || (ev.state?.lesson || "") === dojo.id())
  )
    return;
  dojo.setId(target === 4 ? ev.state?.lesson || "" : "");
  panelEpoch++;
  page = target;
  playing = lap;
  switching = false;
  justCompleted = false;
  render();
  if (!playing && !page && (!packet || packet.date !== ist())) void refresh();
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
  if (p.focus.length >= RESULT_LIMIT) return panel(capacity());
  if (invalid || vault.blocked)
    return panel(
      "<p>Saved storage is required for a timed result.</p>" +
        button("rehearse", "Untimed rehearsal"),
    );
  const day = focusDay();
  const begin = async () => {
    if (!dialog.open || focusRecord()) return;
    const owner = user,
      epoch = panelEpoch;
    const latest = await vault.read(owner);
    if (
      !dialog.open ||
      epoch !== panelEpoch ||
      user !== owner ||
      day !== focusDay()
    )
      return;
    const result = latest.focus.find((f) => f.day === day);
    if (result) {
      observed = { owner, result };
      render(false);
      return focusPanel();
    }
    if (latest.revision !== p.revision)
      return panel(
        "<p>This profile has changed.</p>" +
          button("reload", "Reload saved copy"),
      );
    if (!dialog.open) return;
    focusBusy = true;
    await new Promise<void>((resolve) => {
      const cancel = runFocus(sheet, day, false, async (f) => {
        const saved = await change((s) => recordFocus(s, f));
        if (saved && !vault.blocked) focusUpdates?.postMessage("refresh");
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
  dialog.classList.add("sharing");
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
function exportCopy(copy = p) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(copy)], { type: "application/json" }),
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
  if (dojo.busy() || hour.busy()) return;
  if (!qa && a === "hour") return hour.run(arg, complete());
  if (!qa && ["profile", "clear", "confirm", "backup"].includes(a)) return;
  if (a === "learn" && allLessons)
    return lessonPlayer.go(arg, key.split(":")[2]);
  if (a === "lab" || a === "case") return dojo.run(key);
  if (a === "acct") return account(arg, key.split(":")[2]);
  if (a === "guide")
    return panel(
      "<h2>How a lap works</h2><ol><li>Make your own choice first. It stays in your report.</li><li>On two questions, decide whether to trust Pip.</li><li>Review your reasoning and choose an optional exercise.</li></ol><p>Stop after any answer and resume on this device. Everyone gets the same five questions today.</p>" +
        cta("close", "Got it"),
    );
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
    if (inHour() && i === 0) {
      history.replaceState(null, "", location.pathname);
    }
    if (history.state?.lesson) {
      if (i === 4) {
        history.back();
        return;
      }
      history.replaceState({ page: 4 }, "", location.pathname);
    }
    dojo.setId("");
    panelEpoch++;
    playing = false;
    justCompleted = false;
    page = i;
    navigate(i);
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
        delete s.lessons;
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
    if (playing) navigate(0, true);
    switching = false;
    render();
    return;
  }
  if (a === "pause") {
    playing = false;
    navigate(0);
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
        navigate(0);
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
    board.focus();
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
  if (
    ["focus", "rehearse", "warm", "practice"].includes(a) &&
    !(await checkFocus())
  )
    return;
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
    if (focusRecord()) return focusPanel();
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
  if (!qa && inHour() && f.id === "hour-answer") {
    out("");
    void hour.run("submit", undefined, f).catch(handle);
  }
  if (f.id === "think") void dojo.submit(f).catch(handle);
  if (f.id === "pipTry" && allLessons)
    void lessonPlayer.submit(values).catch(handle);
  if (f.id === "number") void respond(values[0]).catch(handle);
  if (f.id === "try") void tryDrill(String(Number(values[0]))).catch(handle);
  if (f.id === "recall") void checkRecall(values).catch(handle);
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el instanceof HTMLInputElement && el.id === "duration-range") hour.draw();
  if (!(el instanceof HTMLInputElement) || el.id !== "parts") return;
  const parts = el.valueAsNumber,
    factor = Number(el.dataset.factor);
  board
    .querySelectorAll(".segments b")
    .forEach((item, i) => item.classList.toggle("selected", i < parts));
  $("#whole").textContent = parts + " × " + factor + " = " + parts * factor;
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
  const linked =
    !location.search &&
    !qa &&
    techniques.find((t) => location.hash === "#learn/" + t.id);
  history.scrollRestoration = "manual";
  history.replaceState(null, "", location.href);
  try {
    if (qa && sessionStorage.getItem("witlap-demo") === "B") user = "B";
  } catch {}
  try {
    if (!qa) await recover();
    await vault.open();
  } catch {
    vault.blocked = true;
    actions();
  }
  await readProfile();
  render(false);
  if (linked) await dojo.run("lab:open:" + linked.id);
  void refresh();
  void fetch("/v5/features", { cache: "no-store", redirect: "error" })
    .then((r) => r.json())
    .then((v) => {
      enabled = v.r1 === true;
      allLessons = v.series === true;
      lab = qa && v.lab === true;
      if ([1, 2].includes(page) && !playing && !dialog.open) render(false);
    })
    .catch(() => {});
  if ("serviceWorker" in navigator) {
    const previous = navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (previous) $("#update").hidden = false;
    });
    void navigator.serviceWorker
      .register("/v5/sw.js", { scope: "/v5/" })
      .catch(() => out("Offline launch is unavailable on this browser."));
  }
  window.addEventListener("online", () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && (!packet || packet.date !== ist())) void refresh();
  });
}
// A media link can also open in the current tab without a page load.
window.addEventListener("hashchange", () => {
  if (
    qa ||
    dialog.open ||
    history.state?.lesson ||
    location.search ||
    working ||
    dojo.busy()
  )
    return;
  const t = techniques.find((x) => location.hash === "#learn/" + x.id);
  if (t) {
    history.replaceState(null, "", "/v5/");
    void dojo.run("lab:open:" + t.id).catch(handle);
  }
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted && accountId) location.reload();
});
void boot();
