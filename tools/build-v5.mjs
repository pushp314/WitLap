import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { build } from "esbuild";
const dir = ".wrangler/v5";
fs.mkdirSync(dir, { recursive: true });
const source = (name) => fs.readFileSync("src/v5/" + name, "utf8");
const bundle = async (path, platform = "browser") =>
  (
    await build({
      entryPoints: [path],
      bundle: true,
      format: "esm",
      platform,
      minify: true,
      write: false,
      target: "es2022",
    })
  ).outputFiles[0].text;
const lessonCSS = "src/think/lesson.css";
const shell = {
  "/v5/": ["text/html; charset=utf-8", source("index.html")],
  "/v5/entry.js": [
    "text/javascript; charset=utf-8",
    await bundle("src/v5/entry.ts"),
  ],
  "/v5/style.css": [
    "text/css; charset=utf-8",
    source("style.css") +
      (fs.existsSync(lessonCSS)
        ? "\n" + fs.readFileSync(lessonCSS, "utf8")
        : ""),
  ],
  "/v5/app.webmanifest": [
    "application/manifest+json",
    JSON.stringify({
      name: "WitLap · Private preview",
      short_name: "WitLap V5",
      id: "/v5/",
      start_url: "/v5/",
      scope: "/v5/",
      display: "standalone",
      background_color: "#faf9f6",
      theme_color: "#faf9f6",
      lang: "en-IN",
      icons: [192, 512].map((size) => ({
        src: "/icon-" + size + ".png",
        sizes: size + "x" + size,
        type: "image/png",
      })),
    }),
  ],
};
shell["/v5/connect.js"] = [
  "text/javascript; charset=utf-8",
  await bundle("src/rc/connect.ts"),
];
const stamp = createHash("sha256")
  .update(JSON.stringify(shell) + source("sw.js"))
  .digest("hex")
  .slice(0, 16);
shell["/v5/sw.js"] = [
  "text/javascript; charset=utf-8",
  source("sw.js").replace("__REV__", stamp),
];
const lesson = process.argv.includes("--with-private-pip")
  ? JSON.parse(fs.readFileSync(dir + "/series.json", "utf8"))
  : process.argv.includes("--with-private-r1")
    ? JSON.parse(fs.readFileSync(dir + "/lesson.json", "utf8"))
    : {};
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const commit = git("rev-parse", "--verify", "HEAD");
if (!/^[a-f0-9]{40}$/.test(commit)) throw Error("Expected Git commit SHA");
const dirty = git(
  "status",
  "--porcelain",
  "--",
  "src",
  "worker",
  "tools/build-v5.mjs",
  "package-lock.json",
);
const buildInfo = {
  release: "5.0.0-rc.3",
  commit,
  environment: "staging",
  builtAt: new Date().toISOString(),
  buildId:
    "rc3-" +
    commit.slice(0, 12) +
    "-" +
    stamp.slice(0, 12) +
    (dirty ? "-local" : "") +
    (Object.keys(lesson).length ? "-media" : ""),
};
fs.writeFileSync(dir + "/version.json", JSON.stringify(buildInfo) + "\n");
fs.writeFileSync(
  dir + "/files.js",
  "export const shell=" +
    JSON.stringify(
      gzipSync(JSON.stringify(shell), { level: 9 }).toString("base64"),
    ) +
    ",lesson=" +
    JSON.stringify(lesson) +
    ",buildInfo=" +
    JSON.stringify(buildInfo) +
    ";",
);
const js = await bundle("worker/v5.ts", "neutral");
if (
  /npkqqghuqrfftumsvbkg|sb_secret_|service_role|GOCSPX-/.test(
    js + JSON.stringify(shell),
  ) ||
  js.includes("SIM-BLOCK-") ||
  js.includes("SIM-WORKSHOP")
)
  throw Error("Isolation check failed");
fs.writeFileSync(dir + "/stage.mjs", js);
console.log("V5 shell", stamp, "private assets", Object.keys(lesson).length);
