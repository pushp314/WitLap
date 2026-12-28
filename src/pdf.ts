import { jsPDF } from "jspdf";
import { report, dateLabel } from "./report.ts";
import { focusView, type Focus } from "./focus.ts";
import type { Lap } from "./game.ts";
import { limits, help, sources, fieldNote, focusRule } from "./evidence.ts";
import normal from "./fonts/400Regular.ttf?inline";
import bold from "./fonts/700Bold.ttf?inline";

export function makePdf(l: Lap, f?: Focus, sample = false) {
  const r = report(l);
  const doc = new jsPDF({
    unit: "pt",
    format: "a4",
    compress: true,
    putOnlyUsedFonts: true,
  });
  [normal, bold].forEach((url, i) => {
    doc.addFileToVFS("DM" + i + ".ttf", url.split(",")[1]);
    doc.addFont("DM" + i + ".ttf", "DM", i ? "bold" : "normal");
  });
  const ink = "#212222",
    gray = "#575955",
    rust = "#ac4110",
    green = "#156745",
    paper = "#faf9f6";
  const box = (
    x: number,
    y: number,
    w: number,
    h: number,
    col: string,
    rad = 11,
  ) => doc.setFillColor(col).roundedRect(x, y, w, h, rad, rad, "F");
  const style = (s: number, b = false, col = ink) =>
    doc
      .setFont("DM", b ? "bold" : "normal")
      .setFontSize(s)
      .setTextColor(col);
  function text(t: string, x: number, y: number, s = 12, b = false, col = ink) {
    style(s, b, col).text(t, x, y);
  }
  function para(
    t: string,
    x: number,
    y: number,
    w: number,
    s = 12,
    b = false,
    col = ink,
  ) {
    style(s, b, col);
    const a = doc.splitTextToSize(t, w) as string[];
    a.forEach((line, k) => doc.text(line, x, y + k * s * 1.31));
    return y + a.length * s * 1.31;
  }
  const line = (y: number) =>
    doc.setDrawColor("#dddcd7").setLineWidth(0.7).line(40, y, 555, y);
  doc.setProperties({
    title: "WitLap • " + dateLabel(l.day) + " • practice report",
    author: "WitLap",
  });
  function page(n: number, title: string) {
    if (n > 1) doc.addPage();
    box(0, 0, 595.28, 842, paper, 0);
    text("WitLap", 40, 42, 20, true);
    text(
      sample
        ? "SAMPLE   /   FICTIONAL RESPONSES"
        : "DAILY LAP    /    PRACTICE REPORT",
      213,
      41,
      10,
      true,
      rust,
    );
    text(dateLabel(l.day), 476, 41, 11, true);
    line(58);
    text(title, 40, 101, 29, true);
    line(799);
    text(`SET ${r.pack + 1}     /     METHOD 2.0`, 40, 820, 9.5, true, gray);
    text(
      "Personal practice only    ·    No clinical interpretation",
      191,
      820,
      9.6,
      false,
      gray,
    );
    text("0" + n + " / 04", 517, 820, 10, true);
  }
  page(1, "Your daily lap");
  let y = para(r.reason, 40, 129, 510, 13);
  const top = y + 7;
  [
    ["FIRST TRY", r.initial + "/5"],
    ["CHANGED", String(r.changed)],
    ["FINAL SCORE", r.final + "/5"],
  ].forEach(([a, b], i) => {
    const x = 40 + i * 175;
    box(x, top, 164, 78, i === 2 ? "#ffe9d8" : "#ffffff");
    text(a, x + 14, top + 24, 10, true, gray);
    text(b, x + 14, top + 60, 26, true, i === 2 ? rust : ink);
  });
  y = top + 115;
  text("Question by question", 40, y, 17, true);
  ["PUZZLE", "FIRST", "PIP", "FINAL", "CORRECT"].forEach((v, i) =>
    text(v, [40, 256, 332, 406, 484][i], y + 25, 9.5, true, gray),
  );
  r.rows.forEach((v, i) => {
    const z = y + 51 + i * 32;
    line(z - 18);
    text(i + 1 + "   " + v.title, 40, z, 11.5, true);
    text(v.first, 256, z, 11.5);
    text(v.advice?.answer || "—", 332, z, 11.5);
    text(v.last, 406, z, 11.5, true, v.correct ? green : rust);
    text(v.answer, 484, z, 11.5, true);
  });
  y += 217;
  text(
    `${r.final} correct    ·    ${5 - r.final} incorrect    ·    ${r.gained} fixed    ·    ${r.lost} changed away from correct`,
    40,
    y,
    11.5,
    true,
    gray,
  );
  y += 30;
  box(40, y, 515, 116, "#fff0e4");
  text("A rule to practise next", 55, y + 25, 15, true, rust);
  text(
    "Q" + (r.idx + 1) + "    /    " + r.rows[r.idx].title,
    55,
    y + 49,
    12,
    true,
  );
  para(r.tip, 55, y + 72, 478, 12);
  y += 149;
  text("A second opinion  [1, 2]", 40, y, 16, true);
  text("Corrected an error when Pip was right", 40, y + 26, 12);
  text(r.credit, 422, y + 26, 12, true);
  text("Moved from right to Pip’s wrong answer", 40, y + 48, 12);
  text(r.cost, 422, y + 48, 12, true);
  y = para(
    "These counts include only cases where just one of you started right. Two suggestions are too few to establish a habit.",
    40,
    y + 71,
    505,
    11,
    false,
    gray,
  );
  para(limits, 40, y + 9, 512, 11, true, rust);
  function item(i: number, top: number, height: number) {
    const v = r.rows[i],
      col = v.correct ? green : rust;
    box(40, top, 515, height, "#ffffff");
    text(i + 1 + "    " + v.title, 55, top + 25, 15, true);
    text(v.correct ? "CORRECT" : "INCORRECT", 461, top + 24, 10, true, col);
    let p = top + 47;
    if (v.reading) p = para(v.reading, 55, p, 480, 11, false, gray) + 3;
    p = para(v.question, 55, p, 480, 11.8, true) + 6;
    text(
      `First   ${v.first}       Pip   ${v.advice?.answer || "—"}       Final   ${v.last}       Key   ${v.answer}`,
      55,
      p,
      11.4,
      true,
      col,
    );
    p += 19;
    text(v.note + "   ·   [" + v.refs + "]", 55, p, 10.5, false, gray);
    p = para(v.explanation, 55, p + 19, 480, 11.6);
    if (p > top + height + 1)
      throw Error("PDF question overflow " + i + " at " + p);
  }
  page(2, "Check your reasoning");
  text(
    "The key is the correct answer. A dash means there was no suggestion.",
    40,
    129,
    11.8,
    false,
    gray,
  );
  item(0, 148, 186);
  item(1, 346, 239);
  item(2, 597, 186);
  page(3, "What to try next");
  item(3, 123, 178);
  item(4, 312, 165);
  text("A fresh example     /     unscored", 40, 513, 16, true, rust);
  y = para(r.prompt, 40, 537, 510, 12.5, true);
  y = para(
    "Practice opens this check three days after the lap. Try it unaided. [3, 4]",
    40,
    y + 5,
    510,
    11.6,
    false,
    gray,
  );
  text("Your working", 40, y + 12, 11, true, gray);
  line(y + 48);
  line(y + 82);
  y += 102;
  box(40, y, 515, 74, "#e9f4ed");
  text("CHECK YOUR ANSWER", 55, y + 21, 10, true, green);
  para(r.solution, 55, y + 43, 480, 12);
  page(4, "Focus and evidence");
  text("Optional one-minute round  [8–11]", 40, 136, 16, true);
  y = para(focusRule, 40, 161, 512, 11.7);
  if (f && f.day === l.day) {
    const v = focusView(f);
    box(40, y, 515, 96, "#edf0f7");
    text(
      `${v.hit}/48 circles tapped     ·     ${v.miss} missed     ·     ${v.held}/12 waits     ·     ${v.extra} diamond taps`,
      54,
      y + 24,
      12,
      true,
    );
    text("First 30 seconds      " + v.first, 54, y + 51, 11.5);
    text("Last 30 seconds      " + v.second, 54, y + 74, 11.5);
    y = para(v.tip, 40, y + 116, 515, 11.7);
  } else
    y = para(
      "No completed round was recorded with this lap. No points were deducted. An interrupted or skipped exercise is never scored as zero.",
      40,
      y + 20,
      510,
      12,
      true,
    );
  y = para(
    "Tap strategy, device timing and interruptions can change the counts. The two halves cannot identify a cause or tell you when your attention ran out.",
    40,
    y + 5,
    514,
    11.2,
    false,
    gray,
  );
  y = para(help + " [12–14]", 40, y + 5, 515, 11.5, true);
  y += 18;
  text("Sources and limits", 40, y, 17, true);
  y = para(fieldNote, 40, y + 21, 514, 11.3, false, gray);
  y += 8;
  sources.forEach(([t, a, url], i) => {
    const x = i < 7 ? 40 : 305,
      z = y + (i % 7) * 39;
    text("[" + (i + 1) + "]  " + t, x, z, 10.8, true);
    text(a + "  ↗".replace("↗", "→"), x, z + 14, 10, false, rust);
    doc.link(x, z - 11, 245, 29, { url });
  });
  if (y + 251 > 795) throw Error("Overflow on sources");
  return doc;
}
