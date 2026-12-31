// PS01.2, private review. Never import a manifest or question bank in this module.
export type Item = {
  id: string;
  name: string;
  q: string;
  key: string | string[];
  hint: string;
  why: string;
  mode: "recall" | "num" | "machine" | "lights" | "order" | "choice";
  study?: string[];
  labels?: string[];
  tokens?: string[];
  start?: string | number;
  target?: number;
  unit?: string;
  clues?: string[];
  table?: (string | number)[][];
};
type Lesson = {
  id: string;
  title: string;
  page: number;
  answer: number;
  rule: string;
  items: Item[];
  steps?: string[];
  transcript?: string[];
};
const list = (v: string | string[]) => (Array.isArray(v) ? v : [v]);
const norm = (s: string) => s.normalize("NFKC").trim().toLowerCase();
export function grade(t: Item, answers: string[]) {
  const values = answers.map(norm),
    keys = list(t.key).map(norm);
  if (!values.length || values.some((x) => !x || x.length > 80)) return false;
  switch (t.mode) {
    case "num":
      return (
        values.length === 1 &&
        /^\d{1,8}(?:\.\d{1,6})?$/.test(values[0]) &&
        Number(values[0]) === Number(keys[0])
      );
    case "lights": {
      const lamps = String(t.start).split("").map(Number);
      if (
        new Set(values).size !== values.length ||
        !values.every((v) => /^[1-9]$/.test(v) && Number(v) <= lamps.length)
      )
        return false;
      for (const v of values)
        for (let i = 0; i < lamps.length; i++)
          if (Math.abs(i + 1 - Number(v)) <= 1) lamps[i] ^= 1;
      return lamps.every((x) => x === 1);
    }
    case "machine": {
      let n = Number(t.start);
      if (values.length !== keys.length) return false;
      for (const v of values) {
        if (!t.tokens?.includes(v) || !/^([×+−])\d+$/.test(v)) return false;
        const x = Number(v.slice(1));
        n = v[0] === "×" ? n * x : v[0] === "+" ? n + x : n - x;
        if (!Number.isSafeInteger(n) || n < 0) return false;
      }
      return n === t.target;
    }
    case "choice":
    case "order":
    case "recall":
      return (
        keys.length === values.length && keys.every((x, i) => x === values[i])
      );
    default:
      return false;
  }
}
const base = "/v5/series/";
const path = (id: string) => {
  if (!/^(?:R[1-4]|C[1-3]|A[1-6]|G[12]|X|index)$/.test(id))
    throw Error("lesson");
  return base + id;
};
async function get(id: string) {
  const r = await fetch(path(id) + ".json", {
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok || !r.headers.get("content-type")?.startsWith("application/json"))
    throw Error("Private lesson unavailable");
  return r.json();
}
type Mark = "assisted" | "revealed" | "correct" | "tried";
type Tools = {
  safe: (t: unknown) => string;
  button: (a: string, t: string, s?: string) => string;
  panel: (s: string) => void;
  sheet: HTMLElement;
  read: () => Record<string, Mark>;
  save: (id: string, mark: Mark) => Promise<boolean>;
};
export function series({ safe, button, panel, sheet, read, save }: Tools) {
  let lesson: Lesson | undefined,
    t: Item | undefined,
    help = false,
    hidden = false,
    picked: string[] = [],
    generation = 0,
    guided = false;
  const btn = (id: string, label: string, kind = "") =>
    button("learn:" + id, label, kind);
  const lessons = () => btn("list", "All lessons", "quiet");
  const back = () => btn("menu", "Back to lesson", "quiet");
  const prose = (a: unknown[]) =>
    a.map((x) => "<p>" + safe(x) + "</p>").join("");
  function reset() {
    generation++;
    lesson = undefined;
    t = undefined;
    guided = false;
    hidden = false;
    help = false;
    picked = [];
  }
  function menu() {
    const l = lesson!,
      marks = read(),
      next = l.items.findIndex((x) => !marks[x.id]);
    t = undefined;
    panel(
      "<h2>" +
        safe(l.title) +
        "</h2><p>" +
        safe(l.rule) +
        "</p>" +
        (l.steps
          ? btn("watch", "Watch Pip · 20 seconds") +
            btn("step:0", "Step by step") +
            btn("text", "Read transcript")
          : "") +
        "<h3>Unscored practice</h3>" +
        l.items
          .map((x, i) =>
            btn(
              "try:" + i,
              (marks[x.id] ? "Review · " : i === next ? "Next · " : "") +
                x.name,
              i === next ? "cta" : "",
            ),
          )
          .join("") +
        '<a class="button" target="_blank" rel="noopener noreferrer" href="' +
        base +
        "workbook.pdf#page=" +
        l.page +
        '">Workbook · page ' +
        l.page +
        "</a>" +
        lessons(),
    );
  }
  function inputs() {
    const x = t!;
    if (x.mode === "recall" || x.mode === "num") {
      const labels = x.labels || [x.unit || "Answer"];
      return (
        '<form id="pipTry" autocomplete="off">' +
        labels
          .map(
            (s) =>
              "<label>" +
              safe(s) +
              '<input required maxlength="80" spellcheck="false" autocapitalize="off" inputmode="' +
              (x.mode === "num" ? "decimal" : "text") +
              '"></label>',
          )
          .join("") +
        '<button class="cta" type="submit">Check answer</button></form>'
      );
    }
    const tokens =
      x.mode === "lights"
        ? [...String(x.start)].map((_, i) => String(i + 1))
        : x.tokens!;
    return (
      '<p aria-live="polite">' +
      safe(picked.join(" → ") || "Select your answer") +
      '</p><div class="tokenGrid">' +
      tokens.map((v, i) => btn("pick:" + i, v)).join("") +
      "</div>" +
      btn("undo", "Undo last choice", "quiet") +
      btn("submit", "Check answer", "cta")
    );
  }
  function task() {
    const x = t!;
    const table = x.table
      ? '<div class="tableScroll"><table>' +
        x.table
          .map(
            (row, i) =>
              "<tr>" +
              row
                .map((v) =>
                  i
                    ? "<td>" + safe(v) + "</td>"
                    : '<th scope="col">' + safe(v) + "</th>",
                )
                .join("") +
              "</tr>",
          )
          .join("") +
        "</table></div>"
      : "";
    const study = x.study && !hidden;
    panel(
      "<h2>" +
        safe(x.name) +
        "</h2><p>" +
        safe(x.q) +
        "</p>" +
        table +
        prose(x.clues || []) +
        (study
          ? prose(x.study!) + btn("hide", "Hide and recall", "cta")
          : inputs() +
            (help
              ? '<p role="status">' + safe(x.hint) + "</p>"
              : btn("hint", "Show hint")) +
            (x.study ? btn("again", "Study again") : "")) +
        btn("answer", "Show worked answer", "quiet") +
        back(),
    );
  }
  async function submit(values: string[], reveal = false) {
    const x = t!,
      l = lesson!,
      g = generation;
    if (!reveal && (!values.length || values.some((v) => !v.trim()))) return;
    const correct = !reveal && grade(x, values),
      prior = read()[x.id];
    const mark = reveal
      ? "revealed"
      : help || guided
        ? "assisted"
        : correct
          ? "correct"
          : "tried";
    if (!prior && !(await save(x.id, mark))) return;
    if (g !== generation) return;
    const next = l.items.findIndex((y) => !read()[y.id]);
    t = undefined;
    panel(
      "<h2>" +
        (reveal
          ? "Worked example"
          : correct
            ? "That works"
            : "Try the reasoning") +
        "</h2><p>" +
        safe(list(x.key).join(" → ")) +
        "</p><p>" +
        safe(x.why) +
        "</p><p>Unscored · " +
        (prior ? "Review · first attempt kept" : mark) +
        "</p>" +
        (next >= 0
          ? btn("try:" + next, "Try " + l.items[next].name, "cta")
          : "") +
        '<a class="button" href="' +
        base +
        "workbook.pdf#page=" +
        l.answer +
        '" target="_blank" rel="noopener noreferrer">Answers · page ' +
        l.answer +
        "</a>" +
        back() +
        lessons(),
    );
  }
  async function go(op: string, arg: string) {
    const n = Number(arg);
    if (op === "list") {
      reset();
      const g = generation;
      panel("<p>Opening lessons…</p>");
      const index = (await get("index")) as Lesson[];
      if (g !== generation) return;
      panel(
        "<h2>Learn with Pip</h2><p>Private review · 15 lessons and a mixed set</p>" +
          index.map((l) => btn("open:" + l.id, l.title)).join(""),
      );
      return;
    }
    if (op === "open") {
      reset();
      const g = generation;
      const data = await get(arg);
      if (g !== generation || data.id !== arg) return;
      lesson = data;
      menu();
      return;
    }
    if (!lesson) return;
    const l = lesson,
      p = path(l.id);
    if (op === "menu") return menu();
    if (op === "try" && l.items[n]) {
      t = l.items[n];
      hidden = false;
      help = false;
      picked = [];
      return task();
    }
    if (l.steps && l.transcript && ["watch", "text", "step"].includes(op)) {
      guided = true;
      const media =
        op === "watch"
          ? '<video controls playsinline preload="metadata" poster="' +
            p +
            '.jpg" src="' +
            p +
            '.mp4"><track kind="captions" default srclang="en" label="English" src="' +
            p +
            '.vtt"></video>' +
            btn("text", "Read transcript")
          : op === "text"
            ? prose(l.transcript)
            : "<p>Step " +
              (n + 1) +
              ' of 3</p><img class="pipStep" src="' +
              p +
              n +
              '.jpg" alt=""><p>' +
              safe(l.steps[n]) +
              "</p>" +
              (n < 2 ? btn("step:" + (n + 1), "Next step") : "");
      panel("<h2>" + safe(l.title) + "</h2>" + media + back());
      const v = sheet.querySelector("video");
      if (v)
        v.onerror = () => {
          if (v.isConnected)
            v.replaceWith("Video unavailable. Read the transcript below.");
        };
      return;
    }
    if (!t) return;
    if (op === "answer") return submit([], true);
    if (op === "submit") return submit(picked);
    const values = Array.from(sheet.querySelectorAll("input"), (i) => i.value);
    if (op === "hide") hidden = true;
    else if (op === "again") {
      hidden = false;
      help = true;
    } else if (op === "hint") help = true;
    else if (op === "undo") picked.pop();
    else if (op === "pick") {
      const token = t.mode === "lights" ? String(n + 1) : t.tokens?.[n];
      if (!token || picked.length > 15) return;
      if (t.mode === "choice") picked = [];
      if (t.mode !== "machine" && picked.includes(token)) return;
      picked.push(token);
    } else return;
    task();
    if (op === "hint")
      sheet.querySelectorAll("input").forEach((e, i) => {
        e.value = values[i] || "";
      });
  }
  return { go, submit, reset };
}
