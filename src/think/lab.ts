import { Journal } from "./device.ts";
import { activity, allowsDemo } from "./activities.ts";
import { catalogue, insights, showLesson, suggestion, today } from "./view.ts";
import {
  lesson,
  lessons,
  progress,
  recommend,
  record,
  replay,
  numberAnswer,
  problem,
  type Action,
  type Move,
} from "./engine.ts";
import type { Profile } from "../v5/model.ts";
import { dayIndex } from "../v5/model.ts";

type Host = {
  render: (focus?: boolean) => void;
  out: (s: string) => void;
  panel: (s: string) => void;
  page: () => number;
  closed: () => boolean;
  button: (key: string, text: string, style?: string) => string;
  enter: (id: string) => void;
};
export function createLab(h: Host) {
  const j = new Journal(),
    b = h.button,
    games = activity(h.panel, b);
  let owner = "",
    id = "",
    busy = false,
    reading = 0,
    timer = 0;
  let prefs = {
    saved: [] as string[],
    quiet: false,
    large: false,
    haptic: false,
    dark: false,
    guest: false,
    invited: false,
  };
  const apply = () => {
    const el = document.documentElement.classList;
    for (const k of ["quiet", "large", "dark"] as const)
      el.toggle("pref-" + k, prefs[k]);
  };
  const prefKey = () => "witlap:rc3:prefs:" + owner;
  function save() {
    apply();
    try {
      localStorage.setItem(prefKey(), JSON.stringify(prefs));
    } catch {
      h.out("Preferences will last until this tab closes.");
    }
  }
  function leave() {
    reading++;
    window.clearInterval(timer);
    timer = 0;
    games.reset();
  }
  async function load(db: IDBDatabase | undefined, user: string) {
    leave();
    owner = user;
    id = "";
    let v: any;
    try {
      v = JSON.parse(localStorage.getItem(prefKey()) || "{}");
    } catch {}
    prefs = {
      saved: lessons
        .filter((t) => Array.isArray(v?.saved) && v.saved.includes(t.id))
        .map((t) => t.id),
      quiet: v?.quiet === true,
      large: v?.large === true,
      haptic: v?.haptic === true,
      dark: v?.dark === true,
      guest: v?.guest === true,
      invited: v?.invited === true,
    };
    apply();
    await j.open(db, user);
  }
  const warning = () =>
    j.locked
      ? '<p role="alert">Another tab changed these lessons or the log is unreadable. Reload before continuing. No history was replaced.</p>' +
        b("reload", "Reload saved copy")
      : j.local
        ? '<p role="status">Lesson storage unavailable. Progress lasts in this tab only.</p>'
        : "";
  const welcome = () =>
    owner === "guest" && !prefs.guest
      ? '<section class="signin">' +
        b("acct:signin", "Continue with Google") +
        b("lab:guest", "Continue as guest", "quiet") +
        "</section>"
      : "";
  const invite = () =>
    owner === "guest" && !prefs.invited
      ? '<div class="panel"><h2>Keep your lap safe</h2><p>Sign in to compare and back up Daily Laps. Skill Dojo stays on this device.</p>' +
        b("acct:signin", "Continue with Google") +
        b("lab:dismiss", "Maybe later", "quiet") +
        "</div>"
      : "";
  const extra = (p: Profile) => {
    const rows = progress(j.book, today()),
      complete = rows.filter((x) => x.complete),
      due = rows.filter((x) => x.ready);
    const streak = new Set(p.history.map((l) => dayIndex(l.packet.date)));
    let d = today() - (streak.has(today()) ? 0 : 1),
      count = 0;
    while (streak.has(d--)) count++;
    const toggle = (k: "large" | "quiet" | "haptic" | "dark", label: string) =>
      '<button aria-pressed="' +
      prefs[k] +
      '" data-a="lab:toggle:' +
      k +
      '">' +
      label +
      " · " +
      (prefs[k] ? "On" : "Off") +
      "</button>";
    return (
      '<section class="panel">' +
      "<h2>Free membership</h2><p>Daily Lap streak · " +
      count +
      " days<br>Multiplication lessons completed · " +
      complete.length +
      "<br>Multiplication reviews due · " +
      due.length +
      "</p>" +
      due.map((x) => b("lab:open:" + x.id, "Return to " + x.title)).join("") +
      b("lab:plans", "Compare membership options") +
      "</section>" +
      "<details><summary>Saved techniques · " +
      prefs.saved.length +
      "</summary>" +
      (prefs.saved.map((x) => b("lab:open:" + x, lesson(x).title)).join("") ||
        "<p>Use Save technique inside a lesson.</p>") +
      "</details>" +
      "<details><summary>Learning &amp; appearance</summary>" +
      toggle("large", "Larger text") +
      toggle("quiet", "Reduce motion") +
      toggle("dark", "Dark appearance") +
      ("vibrate" in navigator ? toggle("haptic", "Tap feedback") : "") +
      "</details>" +
      "<details><summary>Data, privacy &amp; help</summary><p>Profiles are private. This browser keeps lesson attempts separately for each profile. The Daily Lap backup excludes lesson logs, settings and notebook work. One-hour results stay here and can be downloaded separately from Progress.</p>" +
      b("lab:export", "Download lesson log") +
      (owner.startsWith("account:")
        ? b("lab:import", "Copy missing guest lessons")
        : "") +
      "<p>For account deletion or feedback, contact the person who invited you to this private test. Request removal of your staging login and its backup. Never send a passcode. To remove device copies, first export every profile you need, sign out, then clear site data for this staging address. This removes all local profiles on this address.</p></details>" +
      "<details><summary>Install WitLap</summary><p>Open this page online in Chrome on Android and choose Install app or Add to Home screen from the menu. On iPhone, use Share in Safari, then Add to Home Screen. Open once online after installation. A new lap and sign-in require a connection.</p></details>" +
      '<details><summary>About WitLap</summary><p>Short practice for independent thinking. Private preview. Sample exercises only.</p><p id="build">Checking release…</p></details>'
    );
  };
  function plans() {
    h.panel(
      "<h2>Choose how you practise</h2><h3>Free</h3><p>Daily Lap, four multiplication techniques, one-hour practice, feedback, progress and reviews. Practise again whenever you like.</p><h3>Premium concept</h3><p>Explore a mixed set that asks you to switch methods. Extended collections and reading benefits are proposals.</p><p>Preview only. Payments are unavailable. No account access changes.</p>" +
        b("lab:preview", "Try a mixed set", "cta"),
    );
  }
  async function preview() {
    const epoch = ++reading;
    try {
      const r = await fetch("/v5/membership-preview.json", {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok || !allowsDemo(await r.json())) throw Error();
      if (epoch === reading && !h.closed()) games.run("open", "preview", true);
    } catch {
      if (epoch === reading && !h.closed())
        h.panel(
          "<h2>Preview unavailable</h2><p>Reconnect and try again. Free lessons are still available.</p>" +
            b("close", "Done"),
        );
    }
  }
  function about() {
    const el = document.getElementById("build");
    if (!el) return;
    void fetch("/v5/version.json", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    })
      .then(async (r) => {
        const v = await r.json();
        if (
          !r.ok ||
          v.environment !== "staging" ||
          !/^([a-f0-9]{40})$/.test(v.commit) ||
          !v.buildId.startsWith("rc4-3-" + v.commit.slice(0, 12) + "-") ||
          !/^[a-f0-9]{16}$/.test(v.shellDigest) ||
          !v.buildId.includes("-" + v.shellDigest.slice(0, 12))
        )
          throw Error();
        el.textContent =
          "WitLap " +
          v.release +
          " · Private staging · " +
          v.buildId +
          " · Built " +
          new Date(v.builtAt).toISOString();
      })
      .catch(() => {
        el.textContent = "Offline or release details unavailable.";
      });
  }
  function pace() {
    const output = document.querySelector("#time"),
      trigger = document.querySelector<HTMLButtonElement>(
        '[data-a="lab:timer"]',
      );
    if (!output || !trigger) return;
    if (timer) {
      clearInterval(timer);
      timer = 0;
      output.textContent = "";
      trigger.textContent = "Start optional 30 s timer";
      return;
    }
    const end = Date.now() + 30000;
    trigger.textContent = "Stop timer";
    output.textContent = "30 s";
    timer = window.setInterval(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left <= 0 || !output.isConnected) {
        clearInterval(timer);
        timer = 0;
        trigger.textContent = "Start optional 30 s timer";
        output.textContent = "Time’s up. Take as long as you need.";
      } else output.textContent = left + " s";
    }, 250);
  }
  async function move(op: Action, v?: number, c = 0) {
    if (busy || j.locked || !id) return;
    const t = lesson(id),
      s = replay(t, j.book.tracks[id]);
    if (op === "predict" && v !== t.factor)
      return h.out(
        t.split
          ? "Try dividing " + t.base + " into " + t.split + " equal groups."
          : "Start at 100 and count back one.",
      );
    if (op === "step" && v !== problem(t, s.n).whole)
      return h.out(
        "Multiply by " + t.base + " first. Check how many zeros you need.",
      );
    if ((s.last ?? 0) > today())
      return h.out(
        "Your device clock is earlier than your last attempt. Check the date.",
      );
    const m: Move =
      op === "answer"
        ? [today(), op, v!, c]
        : v === undefined
          ? [today(), op]
          : [today(), op, v];
    busy = true;
    try {
      await j.save(record(j.book, t.id, m));
      if (prefs.haptic && !prefs.quiet && op === "answer")
        navigator.vibrate?.(18);
    } finally {
      busy = false;
      clearInterval(timer);
      timer = 0;
      if (h.page() === 4 && op !== "begin") h.render();
      if (j.locked) h.render();
    }
  }
  async function submit(f: HTMLFormElement) {
    const data = new FormData(f);
    const n = numberAnswer(String(data.get("value")));
    if (n === null) return h.out("Enter a whole number of up to six digits.");
    await move(f.dataset.move as Action, n, Number(data.get("certainty") || 0));
  }
  function view() {
    if (j.locked) return warning();
    return (
      warning() +
      (id
        ? showLesson(j.book, id, prefs.saved.includes(id))
        : catalogue(j.book, prefs.saved))
    );
  }
  function setId(key: string) {
    leave();
    id = lessons.some((x) => x.id === key) ? key : "";
  }
  async function run(key: string) {
    const [area, op, arg] = key.split(":");
    if (busy) return;
    if (area === "case") return games.run(op, arg);
    if (op === "open") {
      const t = lesson(arg);
      h.enter(t.id);
      const s = replay(t, j.book.tracks[t.id]);
      if (s.last === null) await move("begin");
      else if (s.stage === "summary" && s.due !== null && s.due <= today())
        await move("review");
    } else if (op === "list") h.enter("");
    else if (op === "timer") pace();
    else if (op === "guest" || op === "dismiss") {
      prefs.guest = true;
      if (op === "dismiss") prefs.invited = true;
      save();
      h.render(false);
      h.out(
        op === "guest"
          ? "You’re playing as a guest."
          : "You can sign in later in Profile.",
      );
    } else if (op === "plans") plans();
    else if (op === "preview") await preview();
    else if (op === "save") {
      prefs.saved = prefs.saved.includes(id)
        ? prefs.saved.filter((x) => x !== id)
        : [...prefs.saved, id];
      save();
      h.render(false);
      document.querySelector<HTMLButtonElement>('[data-a="lab:save"]')?.focus();
    } else if (
      op === "toggle" &&
      (arg === "large" || arg === "quiet" || arg === "dark" || arg === "haptic")
    ) {
      prefs[arg] = !prefs[arg];
      save();
      const el = document.querySelector<HTMLButtonElement>(
        '[data-a="' + key + '"]',
      );
      if (el) {
        el.setAttribute("aria-pressed", String(prefs[arg]));
        el.textContent =
          el.textContent!.split(" · ")[0] + " · " + (prefs[arg] ? "On" : "Off");
      }
    } else if (op === "import") {
      h.panel(
        "<h2>Copy guest lessons?</h2><p>Only techniques missing in this profile will be copied. Both original logs stay on this device. Nothing is sent to the cloud.</p>" +
          b("lab:confirm", "Copy missing lessons") +
          b("close", "Cancel"),
      );
    } else if (op === "confirm") {
      const epoch = ++reading;
      const r = await j.mergeGuest();
      if (epoch === reading && !h.closed()) {
        h.render(false);
        h.panel(
          "<h2>Guest lessons</h2><p>Copied " +
            r.added +
            ". Kept " +
            r.conflicts +
            " different histories separate.</p>" +
            b("close", "Done"),
        );
      }
    } else if (op === "export") {
      const x = document.createElement("a");
      x.download = "witlap-skill-dojo.json";
      x.href = URL.createObjectURL(
        new Blob([JSON.stringify(j.book)], { type: "application/json" }),
      );
      x.click();
      setTimeout(() => URL.revokeObjectURL(x.href), 10000);
    } else
      await move(op as Action, arg === undefined ? undefined : Number(arg));
  }
  return {
    load,
    leave,
    setId,
    id: () => id,
    view,
    run,
    submit,
    welcome,
    invite,
    extra,
    about,
    busy: () => busy,
    nextLesson: () => (j.locked ? null : recommend(j.book, today())),
    evidence: () => (j.locked ? [] : progress(j.book, today())),
    insights: () => warning() + (j.locked ? "" : insights(j.book)),
    suggestion: () => warning() + (j.locked ? "" : suggestion(j.book)),
  };
}
