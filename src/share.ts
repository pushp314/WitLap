// A spoiler-free local graphic. No raw answers, user text or identity.
import { report, dateLabel } from "./report.ts";
import { type Lap } from "./game.ts";
import { publicSiteHost } from "./config.ts";
export async function scoreCard(lap: Lap, sample = false) {
  const data = report(lap);
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext("2d");
  if (!g) throw Error("No graphics support");
  const pip = new Image();
  pip.src = "/winner.webp";
  await Promise.all([document.fonts.ready, pip.decode()]);
  const ink = "#20201e",
    burnt = "#b4400e";
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: string,
  ) {
    g!.beginPath();
    g!.roundRect(x, y, w, h, r);
    g!.fillStyle = color;
    g!.fill();
  }
  function line(
    t: string,
    x: number,
    y: number,
    n: number,
    color = ink,
    bold = 700,
    maxWidth?: number,
  ) {
    g!.fillStyle = color;
    g!.font = bold + " " + n + "px DM, sans-serif";
    g!.fillText(t, x, y, maxWidth);
  }
  box(0, 0, 1080, 1350, 0, "#faf9f6");
  line("WitLap", 78, 122, 66, ink, 850);
  line(sample ? "SAMPLE LAP" : dateLabel(lap.day), 710, 114, 32, "#55534e");
  box(69, 195, 942, 565, 70, "#ffead6");
  line("DAILY LAP", 128, 307, 34, burnt, 820);
  line(data.final + "/5", 112, 547, 207, ink, 850);
  line("First try  " + data.initial + "/5", 133, 647, 40);
  g.drawImage(pip, 531, 286, 446, 446);
  line("First try", 80, 884, 42);
  line("Final call", 80, 1004, 42);
  for (const [j, r] of data.rows.entries())
    for (const [row, correct] of [r.started, r.correct].entries()) {
      const x = 365 + j * 129,
        y = 819 + row * 121;
      box(x, y, 104, 94, 27, correct ? "#247858" : "#efe2d8");
      g.beginPath();
      g.strokeStyle = correct ? "white" : "#a74416";
      g.lineCap = "round";
      g.lineJoin = "round";
      g.lineWidth = 8;
      if (correct) {
        g.moveTo(x + 32, y + 47);
        g.lineTo(x + 46, y + 61);
        g.lineTo(x + 74, y + 32);
      } else {
        g.moveTo(x + 36, y + 31);
        g.lineTo(x + 68, y + 63);
        g.moveTo(x + 68, y + 31);
        g.lineTo(x + 36, y + 63);
      }
      g.stroke();
    }
  line("Would you trust Pip?", 75, 1190, 76, ink, 820);
  line(
    sample ? "Fictional responses" : publicSiteHost,
    80,
    1268,
    42,
    burnt,
    700,
    920,
  );
  return c.toDataURL("image/png");
}
