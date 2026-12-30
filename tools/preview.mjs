// Rebuild the standalone playtest file from the guest output of npm run check.
import fs from "node:fs";
const read = (p) => fs.readFileSync("dist" + p, "utf8");
const data = (p, mime) =>
  "data:" + mime + ";base64," + fs.readFileSync("dist" + p).toString("base64");
let html = read("/index.html");
import { build } from "vite";
const result = await build({
  // Inline only. Do not select production or rewrite dist/_headers a second time.
  mode: "test",
  configFile: false,
  envDir: false,
  logLevel: "error",
  build: {
    write: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const script = result.output.find((x) => x.type === "chunk" && x.isEntry).code;
const css = read(html.match(/href="(\/assets\/[^"]+\.css)"/)[1]).replace(
  /url\(["']?(\/assets\/[^"')]+\.woff2)["']?\)/g,
  (_, p) => "url(" + data(p, "font/woff2") + ")",
);
if (script.includes("</script>"))
  throw Error("Inline script requires escaping");
html = html
  .replace("<head>", '<head><meta name="portable" content="true">')
  .replace(/<link rel="(?:apple-touch-icon|manifest)"[^>]+>/g, "")
  .replace(/<link rel="stylesheet"[^>]+>/, () => "<style>" + css + "</style>")
  .replace(/<script type="module"[^>]+><\/script>/, "")
  .replace(
    "</body>",
    () => '<script type="module">' + script + "</script></body>",
  )
  .replaceAll("/mark.svg", data("/mark.svg", "image/svg+xml"));
for (const k of [
  "bag",
  "pip",
  "clock",
  "book",
  "ticket",
  "reader",
  "coder",
  "detective",
  "winner",
]) {
  const path = "/" + k + ".webp";
  if (!html.includes(path)) throw Error("Missing asset " + k);
  html = html.replaceAll(path, data(path, "image/webp"));
}
for (const name of ["hello", "check", "choose", "ready"]) {
  const path = "/pip-" + name + ".mp3";
  html = html.replaceAll(path, data(path, "audio/mpeg"));
}
html = html.replaceAll("/pip-intro.mp4", data("/pip-intro.mp4", "video/mp4"));
fs.writeFileSync("WitLap_Preview.html", html);
