import "./main.css";
import { scoreCard } from "./share.ts";
import "./report.css";
import "./studio.css";
import "./v4.css";
import {
  shelf,
  article,
  noteTitle,
  books,
  basis,
  readerPage,
} from "./reading.ts";
import { quiet, say, toggleVoice } from "./voice.ts";
import { levels, nextLevel, skillNames, type Level } from "./path.ts";
import { Volume2, VolumeX, BookOpen } from "lucide";
import {
  action,
  attempt,
  practice,
  lessonList,
  progress,
  journey,
  label,
  pad,
  pricing,
} from "./views.ts";
import {
  record,
  completeRecall,
  example,
  parsePlayer,
  recall,
  cues,
  size,
  type Player,
} from "./progress.ts";
import { tracks, tasks, esc, check } from "./challenges.ts";
import { api, accounts } from "./account.ts";
import { Sun, Layers, Menu } from "lucide";

import { dateLabel, report, reportBody } from "./report.ts";
import { focusStart, runFocus, validFocus, focusResult } from "./focus.ts";
import { research } from "./evidence.ts";
import type { Lap } from "./game.ts";
import {
  createElement,
  CirclePlay,
  Download,
  ChartNoAxesColumn,
  Clock3,
  ArrowRight,
  X,
  Share2,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  ChevronRight,
  Sparkles,
  Lightbulb,
  CircleHelp,
  CalendarDays,
  Eye,
  Bookmark,
  Minus,
  type IconNode,
} from "lucide";
import {
  today,
  newPlayer,
  submit,
  advance,
  cardsFor,
  indexOf,
  resume,
  score,
  type Profile,
  type Card,
} from "./game.ts";
import { canJoin, showSignup } from "./signup.ts";

const icons: Record<string, IconNode> = {
  muted: VolumeX,
  audio: Volume2,
  shelf: BookOpen,
  sun: Sun,
  layers: Layers,
  menu: Menu,
  stats: ChartNoAxesColumn,
  install: Download,
  play: CirclePlay,
  time: Clock3,
  next: ArrowRight,
  close: X,
  share: Share2,
  copy: Copy,
  ok: Check,
  reset: RefreshCw,
  shield: ShieldCheck,
  chevron: ChevronRight,
  stars: Sparkles,
  idea: Lightbulb,
  about: CircleHelp,
  calendar: CalendarDays,
  eye: Eye,
  save: Bookmark,
  flat: Minus,
};
const ic = (name: string) =>
  createElement(icons[name], {
    width: 20,
    height: 20,
    "stroke-width": 1.9,
    "aria-hidden": "true",
  }).outerHTML;
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const board = $("#board"),
  dialog = $<HTMLDialogElement>("#dialog"),
  sheet = $("#sheet");
document
  .querySelectorAll<HTMLElement>("[data-icon]")
  .forEach((i) => (i.outerHTML = ic(i.dataset.icon!)));
const storageKey = "witlap:lap:1";
const shareURL = "https://playwithlap.tech/";
const rawEmail = import.meta.env.VITE_SUPPORT_EMAIL || "";
const email = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(rawEmail)
  ? rawEmail
  : "";
const conflictHint =
    "Saved progress changed. Export this lap before reloading.",
  storageHint = $(".under"),
  normalHint = Array.from(storageHint.childNodes);
storageHint.setAttribute("role", "status");
let volatile = false,
  conflict = false,
  storageVersion: string | null = null;
function load(fallback?: Player): Player {
  try {
    const raw = localStorage.getItem(storageKey);
    const player =
      raw === null ? newPlayer(today()) : parsePlayer(JSON.parse(raw), today());
    storageVersion = raw;
    volatile = conflict = false;
    return player;
  } catch {
    volatile = true;
    return fallback ?? newPlayer(today());
  }
}
let demo: { guest: Player } | undefined,
  route = "home";
let p = load(),
  guide = 0,
  cleanup: (() => void) | undefined;
function save() {
  if (demo) return;
  try {
    if (localStorage.getItem(storageKey) !== storageVersion) {
      if (volatile) {
        // Two different copies. Keep this tab exportable and leave disk alone.
        conflict = true;
        notify(conflictHint);
        return;
      }
      p = load(p);
      if (!volatile) notify("Synced your latest lap from another tab.");
      return;
    }
    const next = JSON.stringify(p);
    localStorage.setItem(storageKey, next);
    // Compare retries against the last successful read/write, never a failed write.
    storageVersion = next;
    volatile = conflict = false;
  } catch {
    volatile = true;
  }
}
let noticeTimer = 0;
function notify(s: string) {
  $("#notice").textContent = s;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => ($("#notice").textContent = ""), 4000);
}
const assets: Record<string, string> = {
  pip: "/pip.webp",
  bag: "/bag.webp",
  clock: "/clock.webp",
  ticket: "/ticket.webp",
  book: "/book.webp",
};
const img = (kind: string, cls = "item") =>
  `<img class="${cls}" alt="" src="${assets[kind]}">`;
function artwork(c: Card) {
  if (!c.percent)
    return `<div class="picture">${img(c.kind === "check" ? "pip" : c.kind)}</div>`;
  return `<div class="picture hero-pic" aria-hidden="true">
 <svg class="scribbles" viewBox="0 0 340 146" fill="none"><g stroke="#288252" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.3"><path d="M61 94Q69 52 111 41 M95 36Q105 38 114 40L106 56"/></g>
 <g stroke="#e45d2a" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.3"><path d="M228 42 Q275 54 282 98 M270 86L282 101L289 84"/></g></svg>
 <span class="up">+${c.percent}%</span>${img("bag")}<span class="down">−${c.percent}%</span></div>`;
}
function btn(action: string, text: string, cls = "primary", symbol = "") {
  return `<button data-act="${action}" class="${cls}">${text}${symbol ? ic(symbol) : ""}</button>`;
}
function activity() {
  const d = today(),
    dates = Array.from({ length: 7 }, (_, i) => d - 6 + i);
  const count = dates.filter((day) =>
    p.history.some((x) => x.day === day),
  ).length;
  const trail = $("#trail");
  trail.hidden =
    route !== "home" || p.lap.phase !== "ask" || !!p.lap.lines.length;
  if (!trail.hidden)
    trail.innerHTML = `<button class="week" data-act="stats"><span><b>Your week</b><small>${count} of 7 days played</small></span><span class="days">${dates
      .map((day) => {
        const name = new Date(day * 86400000).toLocaleDateString("en", {
          weekday: "short",
          timeZone: "UTC",
        });
        const done = p.history.some((x) => x.day === day);
        return `<span class="${done ? "played" : day === d ? "now" : ""}"><small>${name}</small><i aria-label="${done ? "Played" : day === d ? "Today" : "No lap"}">${done ? "✓" : day === d ? "•" : ""}</i></span>`;
      })
      .join("")}</span></button>
 <button class="readTease" data-act="notes"><img src="/reader.webp" width="62" height="62" alt=""><span><small>FROM THE LIBRARY</small><b>Why go first?</b></span>${ic("next")}</button>`;
  const l = p.lap;
  $("#pace").innerHTML =
    l.path && !l.lines.length && l.phase === "ask"
      ? `<button class="paceBtn" data-act="pace">Puzzle 3 · ${levels[l.path.level]} · Change</button>`
      : "";
}
let bookIndex = 0,
  pageNumber = 1;
async function readBook(i: number, n: number) {
  if (demo || !api.enabled || !books[i] || n < 1 || n > 5000) return;
  if (!api.ready) {
    openPanel(
      "Your books",
      '<p id="readingWait" role="status">Checking session…</p>',
      "bookDialog",
    );
    await api.initializeAuth();
    if (!dialog.open || !sheet.querySelector("#readingWait")?.isConnected)
      return;
  }
  if (!api.signedIn) {
    openPanel(
      "Your books",
      "<p>Sign in with Google using the account for your purchase. Then reopen the book to verify your access.</p>" +
        btn("signinBooks", "Sign in with Google"),
    );
    return;
  }
  bookIndex = i;
  pageNumber = n;
  const [slug, title] = books[i];
  openPanel(title, '<p id="readingWait">Checking access…</p>', "bookDialog");
  const waiting = $("#readingWait");
  try {
    const data = await api.readPage(slug, n);
    if (!dialog.open || !waiting.isConnected || !api.signedIn) return;
    openPanel(
      title,
      data
        ? readerPage(title, data, n)
        : "<p>No active purchase found for this edition. Sales are not open yet.</p>",
      "bookDialog",
    );
  } catch {
    if (dialog.open && waiting.isConnected)
      openPanel(
        title,
        "<p>Unable to verify this page. Check your connection and sign in again.</p>",
        "bookDialog",
      );
  }
}
function clearReader() {
  if (sheet.classList.contains("bookDialog")) {
    close();
    sheet.replaceChildren();
  }
}
window.addEventListener("pagehide", () => {
  clearReader();
  quiet();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearReader();
    quiet();
  }
});
const title = (
  i: number,
  complete = false,
) => `<div class="cardtop"><span>${ic("calendar")} Daily Lap</span><span class="count">${complete ? "Complete" : `${i + 1} of 5`}</span></div>
 <div class="meter" aria-hidden="true">${Array.from({ length: 5 }, (_, j) => `<b class="${j <= i ? "fill" : ""}"></b>`).join("")}</div>`;
function question(c: Card) {
  if (p.lap.phase === "read")
    return `${artwork(c)}<h2>Read this once</h2><p class="passage">${c.reading}</p>${btn("hide", "Hide and answer")}`;
  return `${artwork(c)}${p.lap.path && indexOf(p.lap) === 2 ? `<p class="vlevel">${skillNames[p.lap.pack % 3]} · ${levels[p.lap.path.level]}</p>` : ""}<h2>${c.question}</h2>
 ${c.reading ? `<button class="link small" data-act="reread">${ic("eye")} Read again</button>` : ""}
 ${
   c.choices
     ? `<div class="choices">${c.choices.map((v, j) => `<button data-act="pick" data-idx="${j}"><kbd aria-hidden="true">${"ABCD"[j]}</kbd>${v}</button>`).join("")}</div>
 <p class="instruction">${c.advice ? "Choose an answer to see Pip’s advice." : "Choose an answer to check your reasoning."}</p>`
     : `<form id="numeric"><label class="answer"><input aria-label="${c.hint}" inputmode="numeric" pattern="[0-9]{1,6}" required placeholder="Your answer" maxlength="6" autocomplete="off"><span>${c.hint}</span></label><button class="primary">Check answer</button></form>`
 }`;
}
function advice(c: Card) {
  const a = c.advice!,
    first = p.lap.first;
  return `<p class="recap">${c.question}</p>
 <div class="mine">Your answer <strong>${first}</strong></div>
 <div class="advice"><div>${img("pip", "tiny")}<b>Pip’s advice</b><span>Simulated AI</span></div>
 <p>“${a.reason}”</p><b>${a.answer}</b></div>
 <h2 class="decision">Do you keep your answer?</h2>
 ${btn("keep", "Keep " + first)}${btn("revise", "Change my answer", "link", "")}`;
}
function review(c: Card, i: number) {
  const r = p.lap.lines[i],
    good = r.last === c.answer,
    switched = r.first !== r.last;
  const label = good
    ? switched
      ? "Good correction"
      : "You got it"
    : switched && r.first === c.answer
      ? "Your first answer was right"
      : "Here’s the reasoning";
  return `<div class="result ${good ? "positive" : ""}">${ic(good ? "ok" : "idea")}</div><span class="eyebrow">${label}</span>
 <h2 class="key">${c.answer}${c.hint ? " " + (c.hint === "Percent" ? "%" : c.hint.toLowerCase()) : ""}</h2>
 <p class="explain">${c.explanation}</p>
 <div class="answers">${[["First", r.first], ...(c.advice ? [["Pip", c.advice.answer]] : []), ["Final", r.last]].map(([t, v]) => `<div><span>${t}</span><strong>${v}</strong></div>`).join("")}</div>
 <p class="instruction">${c.advice ? `Pip’s suggestion was ${c.advice.answer === c.answer ? "right" : "wrong"} this time.` : r.reopened ? "You checked the text again." : "Answered without in-game advice."}</p>
 ${btn("next", i === 4 ? "See my results" : "Next puzzle")}
 ${action("basis", "Why this puzzle?", i, "link")}`;
}
function summary() {
  const l = p.lap;
  return (
    reportBody(report(l), p.round?.day === l.day ? p.round : undefined) +
    (l.day < today()
      ? btn("today", "Open today’s lap")
      : '<p class="instruction">Done for today. A new lap opens tomorrow.</p>') +
    (canJoin && !demo
      ? btn("join", "Get beta updates", "link", "")
      : btn("stats", "See my progress", "link", ""))
  );
}
function celebrate() {
  if (
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    typeof Element.prototype.animate !== "function"
  )
    return;
  const bin = document.createElement("div");
  bin.className = "confetti";
  bin.setAttribute("aria-hidden", "true");
  document.body.appendChild(bin);
  for (let n = 0; n < 75; n++) {
    const bit = document.createElement("i");
    bin.appendChild(bit);
    bit.style.background = [
      "#ff742c",
      "#fabd3c",
      "#9a8be1",
      "#258157",
      "#e55069",
    ][n % 5];
    const side = n % 2 ? -1 : 1,
      dx = side * (12 + Math.random() * 66),
      dy = -(12 + Math.random() * 33);
    bit.style.left = side > 0 ? "10%" : "90%";
    bit.animate(
      Array.from({ length: 30 }, (_, i) => {
        const t = i / 29;
        return {
          transform: `translate(${dx * t}vw,${dy * 4 * t * (1 - t) + 62 * t * t}vh) rotate(${t * 760}deg) rotateY(${t * 1100}deg)`,
          opacity: Math.min(1, 4 * (1 - t)),
        };
      }),
      {
        duration: 1250 + Math.random() * 510,
        delay: Math.random() * 100,
        fill: "both",
        easing: "linear",
      },
    );
  }
  setTimeout(() => bin.remove(), 2000);
}
let archived: Lap | undefined;
async function download(l: Lap) {
  const button = (dialog.open ? sheet : board).querySelector<HTMLButtonElement>(
    '[data-act="pdf"]',
  );
  if (!button || button.disabled) return;
  button.disabled = true;
  const old = button.innerHTML;
  const isSample = !!demo;
  button.textContent = "Preparing…";
  try {
    const round =
      p.history.find((h) => h.day === l.day)?.round ??
      (p.round?.day === l.day ? p.round : undefined);
    const mod = await import("./pdf.ts");
    const url = URL.createObjectURL(
      mod.makePdf(l, round, isSample).output("blob"),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      (isSample ? "WitLap-Sample-" : "WitLap-") +
      new Date(l.day * 86400000).toISOString().slice(0, 10) +
      ".pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (window.top !== window.self) {
      const hint = document.createElement("p");
      hint.className = "fine";
      hint.textContent =
        "If downloads are blocked here, open WitLap in your browser to save the PDF.";
      if (
        !button.parentElement?.nextElementSibling?.classList.contains(
          "downloadHelp",
        )
      ) {
        hint.classList.add("downloadHelp");
        button.parentElement?.after(hint);
      }
    }
    setTimeout(() => URL.revokeObjectURL(url), 90000);
  } catch {
    const note = document.createElement("p");
    note.setAttribute("role", "alert");
    note.textContent =
      "PDF unavailable. Please reopen online or use Print to save this report.";
    button.after(note);
  } finally {
    button.innerHTML = old;
    button.disabled = false;
  }
}
function renderReport(day: number) {
  const s = p.history.find((h) => h.day === day);
  if (!s?.detail) return;
  archived = s.detail;
  openPanel(
    demo ? "Sample report" : "Lap report",
    reportBody(report(s.detail), s.round, true) +
      btn("stats", "Back to progress", "link", ""),
    "archive",
  );
}
function watch() {
  openPanel(
    "Meet Pip",
    `<video controls playsinline preload="metadata" aria-label="Pip introduces WitLap, with open captions" src="/pip-intro.mp4"></video><div class="watchrow"><button data-act="steps" class="link">Read steps</button><button class="minor" data-act="skip">Skip video</button></div><details><summary>Transcript</summary><p>Hi, I’m Pip! Welcome to WitLap. You get five puzzles a day. Pick your answer first. Twice, I’ll offer a suggestion. Sometimes, I’m wrong. Check my reasoning. Keep your answer, or change it. Then see what you got right, and why. Ready?</p></details>`,
    "movie",
  );
  const v = sheet.querySelector("video")!;
  cleanup = () => {
    v.pause();
    v.removeAttribute("src");
    v.load();
  };
  v.addEventListener("ended", () => {
    const skip = sheet.querySelector('[data-act="skip"]');
    if (skip) skip.textContent = "Play now";
  });
  void v.play().catch(() => {
    if (v.isConnected && v.error) showGuide();
  });
}
function render(focus = true) {
  const l = p.lap,
    i = indexOf(l),
    c = cardsFor(l)[i];
  layout();
  activity();
  const onLap = l.phase !== "done" && (l.lines.length > 0 || l.phase !== "ask");
  $("#journey").hidden = !onLap;
  $("#intro").hidden = onLap || l.phase === "done";
  if (onLap) $("#journey").innerHTML = journey(l);
  board.dataset.phase = l.phase;
  document.body.classList.toggle("finished", l.phase === "done");
  document.body.classList.toggle(
    "active",
    l.lines.length > 0 || l.phase !== "ask",
  );
  board.innerHTML =
    title(i, l.phase === "done") +
    `<div class="inside">${l.phase === "done" ? summary() : l.phase === "advice" ? advice(c) : l.phase === "review" ? review(c, i) : question(c)}</div>`;
  if (volatile && !demo)
    storageHint.textContent = conflict
      ? conflictHint
      : "Storage unavailable. Export a file to keep this lap.";
  else if (storageHint.firstChild !== normalHint[0])
    storageHint.replaceChildren(...normalHint);
  if (focus && route === "home") {
    board.focus({ preventScroll: true });
    if (innerWidth <= 820) {
      window.scrollTo(0, 0);
      return;
    }
    if (l.phase === "done") {
      window.scrollTo(0, 0);
      return;
    }
    if (
      board.getBoundingClientRect().top < 0 ||
      board.getBoundingClientRect().bottom > innerHeight
    )
      board.scrollIntoView({ block: "nearest" });
  }
}
const close = () => dialog.close();
function openPanel(t: string, body: string, cls = "") {
  cleanup?.();
  cleanup = undefined;
  quiet();
  sheet.className = cls;
  sheet.innerHTML = `<div class="pophead"><h2 id="dialogTitle" tabindex="-1">${t}</h2><button data-act="close" aria-label="Close" class="close">${ic("close")}</button></div>${body}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $("#dialogTitle").focus({ preventScroll: true });
}
dialog.addEventListener("close", () => {
  if (!dialog.open) {
    cleanup?.();
    cleanup = undefined;
    sheet.replaceChildren();
  }
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) close();
});
function showGuide() {
  const [heading, copy] = [
    [
      "I’m Pip. You go first.",
      "Pick an answer or type a number. There’s no timer. You’ll see your first answer again at the end of the puzzle.",
    ],
    [
      "Would you trust me?",
      "Twice per lap, I’ll offer a scripted AI suggestion. It can be wrong. Check my reasoning, then keep or revise your answer.",
    ],
    [
      "See what changed.",
      "You’ll see the reasoning after each puzzle and your first and final scores at the end. Five puzzles, then you’re done.",
    ],
  ][guide];
  openPanel(
    "How to play",
    `${img("pip", "happy")}<h3>${heading}</h3><p>${copy}</p><div class="dots">${[0, 1, 2].map((k) => `<b class="${guide === k ? "fill" : ""}"></b>`).join("")}</div>
 ${guide === 0 ? btn("movie", "Watch Pip · 21 sec", "minor", "play") : ""}${btn("step", guide === 2 ? "Play now" : "Next")}${btn("skip", "Skip guide", "link", "")}`,
    "tutorial",
  );
}
// V3_SCREENS
const account = accounts(
  sheet,
  openPanel,
  () => p,
  (data) => {
    if (demo) return;
    p = data;
    save();
    navigate("stats");
    notify(
      volatile
        ? "Storage unavailable. Keep your original copy."
        : "Check the restored lap history on this device.",
    );
  },
  canJoin,
  () => {
    navigate("books");
    openPanel(
      "Signed in",
      "<p>Select a book below to check your access.</p>" +
        btn("close", "Done", "primary", ""),
    );
  },
);
// The home hint is inside a hidden main on other routes.
function warnOnPage() {
  if (!volatile || demo || route === "home") return;
  const page = $("#page");
  let banner = page.querySelector<HTMLElement>("#guestWarning");
  if (!banner) {
    banner = document.createElement("section");
    banner.id = "guestWarning";
    banner.className = "panel sun";
    banner.style.marginBottom = "20px";
    banner.innerHTML = `<h2>Keep a copy of this lap</h2><p role="alert"></p>
      <div class="fileline">${action("export", "Export private file")}</div>`;
    page.prepend(banner);
  }
  banner.querySelector("p")!.textContent = conflict
    ? conflictHint
    : "Storage unavailable. Export your answers before closing or reloading this tab.";
}
function layout() {
  $("#sandbox").hidden = !demo;
  $("#due").hidden = !recall(p, today()).some((r) => r.ready);
  $("#home").hidden = route !== "home";
  const page = $("#page");
  page.hidden = route === "home";
  document.querySelectorAll<HTMLButtonElement>("[data-page]").forEach((el) => {
    if (
      el.dataset.page ===
      (["notes", "books"].includes(route) ? "discover" : route)
    )
      el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  page.innerHTML = ["discover", "notes", "books"].includes(route)
    ? shelf(route, !!demo)
    : route === "library"
      ? practice(p)
      : route === "stats"
        ? progress(p, !!demo)
        : route === "plans"
          ? pricing()
          : "";
  warnOnPage();
  if (demo)
    page.querySelectorAll("[data-act=interest]").forEach((el) => {
      el.textContent = "Exit sample to continue";
    });
  const intro = $(".hello");
  intro.textContent = p.cue
    ? cues[p.cue] + ". Your turn!"
    : p.history.length
      ? "Welcome back. Your move!"
      : "I’m Pip. Can I fool you?";
}
function navigate(next: string, change = true) {
  close();
  route = ["library", "stats", "plans", "discover", "books", "notes"].includes(
    next,
  )
    ? next
    : "home";
  if (change && location.hash !== "#" + route) {
    try {
      history.pushState(null, "", "#" + route);
    } catch {
      /* sandboxed file */
    }
  }
  render(false);
  if (route !== "home") $("#page").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function menu() {
  openPanel(
    "Your WitLap",
    `<div class="options">
 ${demo ? action("real", "Exit sample week") : action("account", !api.ready && api.enabled ? "Account & backup" : api.signedIn ? "Account & backup" : "Save or restore")}
 ${action("cue", "Choose a practice cue")}
 ${action("movie", "Meet Pip · 21 sec")}${action("guide", "How to play")}
 ${action("plans", "Free & Plus")}${action("research", "Research & scoring")}
 ${action("about", "About WitLap")}${action("privacy", "Privacy & local data")}
 ${action("feedback", "Feedback")}${canJoin && !demo ? action("join", "Beta updates") : ""}
 ${!demo ? action("demo", "Explore a sample week") : ""}
 </div>${api.signedIn && !demo ? action("logout", "Sign out") : ""}`,
  );
}
let hinted = false;
function extra(a: string, i: number) {
  if (!demo && account(a)) return true;
  switch (a) {
    case "voice":
      toggleVoice();
      break;
    case "reference": {
      const source = sheet.querySelectorAll("details")[i];
      if (source) {
        source.open = true;
        source.querySelector("summary")?.focus();
        source.scrollIntoView({ block: "center" });
      }
      break;
    }
    case "basis": {
      const past =
        dialog.open && sheet.classList.contains("archive")
          ? archived?.day
          : undefined;
      openPanel(
        "Why this puzzle?",
        basis(i) +
          (past !== undefined
            ? action("history", "Back to report", past)
            : action("close", "Back to my lap")),
        "reading",
      );
      break;
    }
    case "article":
      openPanel(noteTitle(i), article(i), "reading");
      break;
    case "book":
      void readBook(i, 1);
      break;
    case "previousPage":
    case "nextPage":
      void readBook(bookIndex, pageNumber + (a === "nextPage" ? 1 : -1));
      break;
    case "pace": {
      const l = p.lap;
      if (!l.path || l.lines.length || l.phase !== "ask") break;
      openPanel(
        "Choose your challenge",
        `<p>Only puzzle three changes. Today’s skill is ${skillNames[l.pack % 3].toLowerCase()}. Automatic uses your first answers for this skill. Picking a level yourself keeps it out of future estimates.</p><div class="lessons">${["Automatic · " + levels[nextLevel(p, l.pack)], ...levels.slice(1)].map((s, j) => action("setPace", s + ((l.path?.manual ? l.path.level : 0) === j ? " ✓" : ""), j, "lesson")).join("")}</div>`,
      );
      break;
    }
    case "setPace": {
      const l = p.lap;
      if (
        l.path &&
        !l.lines.length &&
        l.phase === "ask" &&
        [0, 1, 2, 3].includes(i)
      ) {
        l.path = {
          edition: 1,
          level: i ? (i as Level) : nextLevel(p, l.pack),
          manual: !!i,
        };
        save();
        close();
        render(false);
      }
      break;
    }
    case "discover":
    case "notes":
    case "books":
    case "home":
    case "library":
    case "stats":
    case "plans":
      navigate(a);
      break;
    case "menu":
      menu();
      break;
    case "demo":
      if (demo) break;
      demo = { guest: p };
      p = example(today());
      navigate("stats");
      break;
    case "interest":
    case "real":
      if (demo) {
        p = demo.guest;
        demo = undefined;
        // Retry only the real guest. A clean guest can follow another tab.
        if (volatile) save();
        else p = load(p);
        navigate(a === "interest" ? "plans" : "home");
      }
      break;
    case "cue":
      openPanel(
        "When will you play?",
        `<p>Pair your lap with an everyday moment. This is a personal cue. No notifications or streak penalties.</p><div class="lessons">${cues.map((c, j) => action("setcue", c + (j === (p.cue || 0) ? " ✓" : ""), j, "lesson")).join("")}</div>`,
      );
      break;
    case "setcue":
      p.cue = i;
      save();
      close();
      render(false);
      notify("Practice cue updated.");
      break;
    case "track":
      openPanel(tracks[i][0], lessonList(p, i), "studio");
      break;
    case "lesson":
      hinted = false;
    // fall through
    case "cover":
      openPanel(tasks[i].name, attempt(i, a === "cover"), "studio");
      sheet.querySelector("details")?.addEventListener("toggle", (e) => {
        if ((e.target as HTMLElement).isConnected) hinted = true;
      });
      break;
    case "pad":
      openPanel("Think First", pad, "studio");
      break;
    case "copyPad": {
      const box = sheet.querySelector("textarea")!;
      box.select();
      navigator.clipboard
        ?.writeText(box.value)
        .then(() => {
          const b = sheet.querySelector("[data-act=copyPad]");
          if (b) b.textContent = "Copied";
        })
        .catch(() => box.select());
      break;
    }
    case "recall": {
      const r = recall(p, today()).find(
        (q) => q.card.day === i && q.ready,
      )?.card;
      if (!r) return true;
      openPanel(
        "From memory",
        `<p class="tag">Your lap · ${dateLabel(i)}</p><form id="recall" data-idx="${i}"><h3>${r.prompt}</h3><label>Your answer or reasoning<textarea maxlength="1200" required rows="3"></textarea></label><p class="fine">A self-check. Your text is discarded on close.</p><button class="primary">Check the reasoning</button></form>`,
        "studio",
      );
      break;
    }
    case "got":
    case "miss": {
      completeRecall(p, i, a === "got" ? "solo" : "again", today());
      save();
      render(false);
      close();
      notify(
        a === "got"
          ? "Recorded as recalled."
          : "Saved as a retry. Open the original report to practise again.",
      );
      break;
    }
    default:
      return false;
  }
  return true;
}
sheet.addEventListener("submit", (e) => {
  const f = e.target as HTMLFormElement;
  if (!["pad", "attempt", "recall"].includes(f.id)) return;
  e.preventDefault();
  const id = Number(f.dataset.idx);
  const inputs = Array.from(
    f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input,textarea",
    ),
  );
  const empty = inputs.find((t) => !t.value.trim());
  if (empty) {
    empty.setCustomValidity("Add a first attempt.");
    empty.reportValidity();
    empty.oninput = () => empty.setCustomValidity("");
    return;
  }
  const values = inputs.map((el) => el.value.trim());
  if (f.id === "pad") {
    const text = `Give me one hint and a way to test my reasoning. Leave the full answer out for now.\n\nTask: ${values[0]}\nMy approach: ${values[1]}\nMy check: ${values[2]}`;
    openPanel(
      "Ask for a hint",
      `<p>Edit or copy this for the assistant you choose. Remove private details before sharing.</p><textarea rows="8" aria-label="Your hint request">${esc(text)}</textarea>${action("copyPad", "Copy request", 0, "primary")}<p>After getting a hint, close it and explain your next step in your own words. Nothing is sent by WitLap.</p>`,
      "studio",
    );
    return;
  }
  if (f.id === "recall") {
    const card = recall(p, today()).find(
      (q) => q.card.day === id && q.ready,
    )?.card;
    if (card)
      openPanel(
        "How did you do?",
        `<p>${card.prompt}</p><div class="example">Your attempt<br><b>${esc(values[0])}</b></div><h3>Worked answer</h3><p>${card.solution}</p><p>This rating is yours. It won’t change the lap score.</p>${action("got", "I recalled it", id, "primary")}${action("miss", "I need another try", id, "minor")}`,
        "studio",
      );
    return;
  }
  hinted = hinted || !!f.querySelector("details[open]");
  const t = tasks[id],
    rating = t.labels
      ? "reviewed"
      : !check(t, values[0])
        ? "again"
        : hinted
          ? "help"
          : "solo";
  record(p, id, rating, today());
  save();
  render(false);
  openPanel(
    label[rating],
    `<p>${t.q}</p><div class="example">${values.map((v, i) => `${t.labels?.[i] || "Your answer"}<br><b>${esc(v)}</b>`).join("<br><br>")}</div><h3>${t.labels ? "One possible response" : "Answer · " + t.answer}</h3><p>${t.why}</p>${t.labels ? "<p>Did you name a constraint, give a reason and define what would change your view? Your words aren’t graded or saved.</p>" : hinted ? '<p class="fine">You opened a hint or reread the text.</p>' : ""}${action("close", "Done", 0, "primary")}${action("track", "Back to " + tracks[Math.floor(id / size)][0], Math.floor(id / size), "link")}`,
    "studio",
  );
});

type InstallEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
let promptEvent: InstallEvent | undefined;
const installed = () =>
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone;
const installBtn = $<HTMLButtonElement>('[data-act="install"]');
installBtn.hidden = !!installed();
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  promptEvent = e as InstallEvent;
});
window.addEventListener("appinstalled", () => {
  promptEvent = undefined;
  installBtn.hidden = true;
  close();
  notify("WitLap installed");
});
async function install() {
  if (promptEvent) {
    const event = promptEvent;
    promptEvent = undefined;
    try {
      await event.prompt();
      await event.userChoice;
      return;
    } catch {
      /* switch to instructions */
    }
  }
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const mobile = ios || /Android/.test(navigator.userAgent);
  const instructions = ios
    ? "In Safari, tap Share, then Add to Home Screen. If offered, enable Open as Web App and tap Add."
    : mobile
      ? "Open this site in Chrome, tap the menu (⋮) and choose Install app or Add to Home screen."
      : "In Chrome or Edge, use the install icon in the address bar or the browser menu. In Safari on Mac, choose File → Add to Dock.";
  openPanel(
    "Install WitLap",
    location.protocol === "file:" ||
      document.querySelector('meta[name="portable"]')
      ? "<p>Installation needs the hosted version of WitLap. This local preview lets you play the complete lap.</p>"
      : `<p>${instructions}</p><p>If the option is missing, bookmark this page or open it in your regular browser. Once saved online, you can play offline on supported devices.</p>`,
  );
}
async function share() {
  const s = score(p.lap);
  if (demo) {
    notify("This is a sample. Exit to share your own score.");
    return;
  }
  const text = `I got ${s.initial}/5 on my first try and finished on ${s.final}/5 after Pip weighed in. Would you change your mind?`;
  if (navigator.share)
    try {
      await navigator.share({ title: "WitLap", text, url: shareURL });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  try {
    await navigator.clipboard.writeText(text + " " + shareURL);
    notify("Result and link copied");
  } catch {
    openPanel(
      "Share my result",
      `<p>Select and copy this result.</p><textarea rows="4" readonly aria-label="My result">${text} ${shareURL}</textarea>`,
    );
  }
}
function showFeedback() {
  const number = indexOf(p.lap) + 1;
  const body =
    route === "plans"
      ? "I would consider Plus at ₹149/month if it included "
      : `Lap ${p.lap.pack + 1}, puzzle ${number} — `;
  openPanel(
    "Feedback",
    `<p>Which part felt confusing? What would you change? No personal information is needed.</p>${email ? `<a class="primary" href="mailto:${email}?subject=${encodeURIComponent("WitLap feedback")}&body=${encodeURIComponent(body)}">Email ${email}</a>` : `<label>Copy your note and paste it into a reply wherever you found WitLap.<textarea aria-label="Feedback note" id="feedback" rows="4">${body}</textarea></label>${btn("copy", "Copy feedback", "primary", "copy")}<p class="small">This note stays in this window until you copy it.</p>`}`,
  );
}
function commit(v: string) {
  submit(p, v);
  if (p.lap.phase === "advice") say("check");
  save();
  render();
}
function go(action: string, idx = 0) {
  const l = p.lap,
    c = cardsFor(l)[indexOf(l)];
  if (extra(action, idx)) return;
  switch (action) {
    case "close":
      close();
      return;
    case "movie":
      watch();
      return;
    case "research": {
      const past =
        dialog.open && sheet.classList.contains("archive")
          ? archived?.day
          : undefined;
      openPanel(
        "Research & scoring",
        research() +
          (past !== undefined
            ? `<button class="minor" data-act="history" data-idx="${past}">Back to report</button>`
            : btn("close", "Back to WitLap", "minor", "")),
        "reading",
      );
      return;
    }
    case "pdf":
      void download(dialog.open && archived ? archived : l);
      return;
    case "history":
      renderReport(idx);
      return;
    case "focus":
      if (p.round?.day === l.day) {
        openPanel("Focus round", focusResult(p.round));
        return;
      }
      openPanel("Focus round", focusStart());
      return;
    case "run":
    case "practice": {
      if (p.round?.day === l.day) return;
      const rehearsal = action === "practice";
      openPanel(
        rehearsal ? "Practice first" : "Focus round",
        '<div id="runner"></div>',
      );
      cleanup = runFocus($("#runner"), l.day, rehearsal, (f) => {
        if (p.lap !== l) return;
        p.round = f;
        const item = p.history.find((h) => h.day === l.day);
        if (item) item.round = f;
        save();
        render(false);
        openPanel(
          "Round complete",
          focusResult(f) +
            `<p class="fine">${l.phase === "done" ? "Download the updated PDF from your lap report." : "This round will appear in your report when you finish the lap."}</p>` +
            btn(
              "close",
              route !== "home"
                ? "Done"
                : l.phase === "done"
                  ? "See lap report"
                  : "Back to the lap",
              "primary",
              "",
            ),
        );
      });
      return;
    }
    case "steps":
    case "guide":
      guide = 0;
      showGuide();
      return;
    case "step":
      if (guide < 2) {
        guide++;
        showGuide();
        return;
      } // continue to game
    case "skip":
      if (route !== "home") navigate("home");
      close();
      board.focus({ preventScroll: true });
      board.scrollIntoView({ block: "nearest" });
      return;
    case "pick":
      if (c.choices?.[idx]) {
        close();
        commit(c.choices[idx]);
      }
      return;
    case "hide":
      l.phase = "ask";
      break;
    case "reread":
      l.reopened = true;
      l.phase = "read";
      break;
    case "keep":
      commit(l.first);
      return;
    case "revise":
      openPanel(
        "Change your answer",
        `<p>${c.question}</p>${c.choices!.map((v, j) => (v === l.first ? "" : `<button class="alt" data-act="pick" data-idx="${j}">${v}</button>`)).join("")}${btn("keep", "Keep " + l.first, "link", "")}`,
      );
      return;
    case "next":
      advance(l);
      if (l.phase === "read") say("choose");
      if (l.phase === "ask" && l.lines.length === 4) say("ready");
      if (l.phase === "done") celebrate();
      break;
    case "today":
      resume(p, today());
      break;

    case "install":
      void install();
      return;
    case "share": {
      openPanel(
        "Share your lap",
        `<p>Only your score and the pattern of correct answers appear on this card.</p><div class="sharePic" role="status">Drawing your card…</div>${demo ? "" : btn("shareText", "Share text instead", "minor", "share")}`,
      );
      const panel = sheet.querySelector(".sharePic")!;
      const sample = !!demo;
      void scoreCard(l, sample)
        .then((url) => {
          if (!panel.isConnected) return;
          panel.innerHTML = `<img src="${url}" alt="${sample ? "Sample " : ""}WitLap score card. ${score(l).final} out of 5"><a class="primary" download="WitLap-${sample ? "sample-" : ""}score.png" href="${url}">Save score image</a>`;
        })
        .catch(() => {
          panel.textContent = "Image unavailable on this device.";
        });
      return;
    }
    case "shareText":
      close();
      void share();
      return;
    case "join":
      openPanel("Get beta updates", '<div id="signup"></div>');
      cleanup = showSignup($("#signup"));
      return;
    case "feedback":
      showFeedback();
      return;
    case "copy": {
      const note = $<HTMLTextAreaElement>("#feedback");
      note.select();
      if (!navigator.clipboard) {
        notify("Select and copy the note manually");
        return;
      }
      navigator.clipboard
        .writeText(note.value)
        .then(() => {
          close();
          notify("Note copied");
        })
        .catch(() => note.select());
      return;
    }
    case "about":
      openPanel(
        "About WitLap",
        `<p>Five short puzzles for practising your own judgment. Try the problem, see a second opinion and check the reasoning.</p><p>Pip is a simulated adviser. Its replies are written in advance, including deliberate errors. Your score describes this lap only.</p><p>This early edition has 14 daily sets that repeat. A new set starts at local midnight. Finish a lap in progress at your own pace.</p>${btn("guide", "How to play")}`,
      );
      return;
    case "privacy":
      openPanel(
        "Privacy",
        `<p>Your answers, rereads, optional focus counts and up to 30 recent reports stay in this browser. Anyone using it can see them. Downloaded PDFs stay in your files even if you clear progress. Your practice choices and cue also stay here. Writing in the scratchpad and exercises is discarded on close. Exported files contain private results. There are no ad trackers. Your answers are checked here, on your device.</p><p>Clearing progress removes local results only. Offline assets are kept separately by the browser. Your hosting provider may keep ordinary access logs.</p>${api.enabled ? "<p>Optional Google sign-in creates a Supabase account and keeps your session in this browser so you stay signed in across refreshes and tabs until you sign out or it expires. A manual backup sends your progress to Supabase. Opening a book checks your account and requests one page at a time. The reading view closes when this tab is hidden. You can delete the backup and withdraw Plus interest separately under Account & backup. Contact support through Feedback for account removal. Sign out and clear local progress before leaving a shared device.</p>" : ""}${canJoin ? "<p>If you open beta signup, Cloudflare checks for bots. The email you submit goes to Supabase for beta news. You can request removal through Feedback.</p>" : ""}${demo ? "" : btn("reset", "Clear saved progress", "link danger", "reset")}`,
      );
      return;
    case "reset":
      openPanel(
        "Clear your progress?",
        `<p>Your current answers and saved scores on this device will be removed.</p>${btn("erase", "Clear progress", "primary", "")}${btn("close", "Cancel", "link", "")}`,
      );
      return;
    case "erase":
      try {
        localStorage.removeItem(storageKey);
        storageVersion = null;
        volatile = conflict = false;
      } catch {
        volatile = true;
      }
      p = newPlayer(today());
      navigate("home");
      return;
    default:
      return;
  }
  save();
  render();
}
// These activities run in memory. Some embedded viewers block native form
// submissions, so also handle activation locally. Never relay credentials here.
function localCheck(f: HTMLFormElement | null) {
  if (!f || !["numeric", "pad", "attempt", "recall"].includes(f.id))
    return false;
  if (f.reportValidity())
    f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  return true;
}
document.addEventListener("keydown", (e) => {
  if (
    e.key === "Enter" &&
    !e.isComposing &&
    !e.repeat &&
    e.target instanceof HTMLInputElement &&
    localCheck(e.target.form)
  )
    e.preventDefault();
});
document.addEventListener("click", (e) => {
  const submitter = (e.target as Element).closest("button");
  if (submitter?.type === "submit" && localCheck(submitter.form)) {
    e.preventDefault();
    return;
  }
  const b = (e.target as Element).closest<HTMLButtonElement>("[data-act]");
  if (b) {
    e.preventDefault();
    quiet();
    go(b.dataset.act!, Number(b.dataset.idx || 0));
  }
});
document.addEventListener("keydown", (e) => {
  if (
    e.repeat ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    dialog.open ||
    p.lap.phase !== "ask" ||
    !board.querySelector(".choices") ||
    e.target instanceof HTMLInputElement
  )
    return;
  const i = "abcd".indexOf(e.key.toLowerCase());
  if (i >= 0 && e.key.length === 1 && board.contains(document.activeElement))
    go("pick", i);
});
board.addEventListener("submit", (e) => {
  e.preventDefault();
  commit($<HTMLInputElement>("#numeric input").value);
});
window.addEventListener("storage", (e) => {
  if (!demo && (e.key === storageKey || e.key === null)) {
    if (volatile) {
      conflict = true;
      storageHint.textContent = conflictHint;
      warnOnPage();
      return;
    }
    p = load(p);
    close();
    render(false);
  }
});
function checkDay() {
  if (
    !dialog.open &&
    p.lap.day < today() &&
    (p.lap.phase === "done" ||
      (p.lap.phase === "ask" &&
        !p.lap.lines.length &&
        p.round?.day !== p.lap.day))
  ) {
    resume(p, today());
    save();
    render(false);
  }
}
window.addEventListener("pageshow", checkDay);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkDay();
});
setInterval(checkDay, 60000);
window.addEventListener("hashchange", () =>
  navigate(location.hash.slice(1), false),
);
navigate(location.hash.slice(1), false);
void account.resumeOAuth();
if (
  import.meta.env.PROD &&
  !document.querySelector('meta[name="portable"]') &&
  "serviceWorker" in navigator &&
  /^https?:$/.test(location.protocol)
) {
  window.addEventListener("load", () =>
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        window.addEventListener("online", () => {
          void reg.update().catch(() => {});
        });
      })
      .catch(() =>
        notify("Offline mode unavailable. You can still play online."),
      ),
  );
}
