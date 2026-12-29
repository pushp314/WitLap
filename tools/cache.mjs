import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Map /index.html to canonical "/" so Cloudflare Workers Static Assets never
// serves a 307 redirect into the precache (which breaks navigate requests).
const files = readdirSync("dist", { recursive: true, withFileTypes: true })
  .filter((x) => x.isFile())
  .map((f) => f.parentPath.slice(4).split("\\").join("/") + "/" + f.name)
  .filter(
    (x) =>
      ![
        "/_headers",
        "/.assetsignore",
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
for (const file of files) hash.update(file).update(readFileSync("dist" + file));
const shell = files.map((f) => (f === "/index.html" ? "/" : f)).sort();
const sw = readFileSync("tools/worker.js", "utf8");
if (!sw.includes("__BUILD__") || !/\/\*SHELL\*\/\s*\[\]/.test(sw)) {
  throw new Error("Missing __BUILD__ or /*SHELL*/[] marker in tools/worker.js");
}
writeFileSync(
  "dist/sw.js",
  sw
    .replace("__BUILD__", hash.update(sw).digest("hex").slice(0, 16))
    .replace(/\/\*SHELL\*\/\s*\[\]/, JSON.stringify(shell)),
);
