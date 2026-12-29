import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const outDir = process.argv[2] || "dist";
const normalizedOutDir = path.resolve(outDir);

// Map /index.html to canonical "/" so Cloudflare Workers Static Assets never
// serves a 307 redirect into the precache (which breaks navigate requests).
const files = readdirSync(normalizedOutDir, { recursive: true, withFileTypes: true })
  .filter((x) => x.isFile())
  .map((f) => {
    const rel = path.relative(normalizedOutDir, path.join(f.parentPath, f.name));
    return "/" + rel.split(path.sep).join("/");
  })
  .filter(
    (x) =>
      ![
        "/_headers",
        "/.assetsignore",
        "/.witlap-build.json",
        "/404.html",
        "/sw.js",
        "/social.jpg",
        "/pip-intro.mp4",
        "/wrangler.json",
        "/wrangler.jsonc",
        "/wrangler.toml",
      ].includes(x) &&
      !/^\/(?:\.env|\.dev\.vars)(?:$|\.)/i.test(x) &&
      !x.endsWith(".map"),
  )
  .sort();

const hash = createHash("sha256");
for (const file of files)
  hash.update(file).update(readFileSync(path.join(normalizedOutDir, file.slice(1))));
const shell = files.map((f) => (f === "/index.html" ? "/" : f)).sort();
const sw = readFileSync("tools/worker.js", "utf8");
if (!sw.includes("__BUILD__") || !/\/\*SHELL\*\/\s*\[\]/.test(sw)) {
  throw new Error("Missing __BUILD__ or /*SHELL*/[] marker in tools/worker.js");
}
writeFileSync(
  path.join(normalizedOutDir, "sw.js"),
  sw
    .replace("__BUILD__", hash.update(sw).digest("hex").slice(0, 16))
    .replace(/\/\*SHELL\*\/\s*\[\]/, JSON.stringify(shell)),
);
