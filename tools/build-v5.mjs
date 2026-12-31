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
const shell = {
  "/v5/": ["text/html; charset=utf-8", source("index.html")],
  "/v5/entry.js": [
    "text/javascript; charset=utf-8",
    await bundle("src/v5/entry.ts"),
  ],
  "/v5/style.css": ["text/css; charset=utf-8", source("style.css")],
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
fs.writeFileSync(
  dir + "/files.js",
  "export const shell=" +
    JSON.stringify(
      gzipSync(JSON.stringify(shell), { level: 9 }).toString("base64"),
    ) +
    ",lesson=" +
    JSON.stringify(lesson) +
    ";",
);
const js = await bundle("worker/v5.ts", "neutral");
if (
  js.includes("npkqqghuqrfftumsvbkg") ||
  js.includes("SIM-BLOCK-") ||
  js.includes("SIM-WORKSHOP")
)
  throw Error("Isolation check failed");
fs.writeFileSync(dir + "/stage.mjs", js);
console.log("V5 shell", stamp, "private assets", Object.keys(lesson).length);
