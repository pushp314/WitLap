import http from "node:http";
import fs from "node:fs";
import worker from "./candidate.mjs";
const origin = "http://127.0.0.1:5212";
const data = JSON.parse(fs.readFileSync("inputs/day.json"));
const files = new Map();
for (const rel of fs.readdirSync("shell", { recursive: true })) {
  const n = rel.replaceAll("\\", "/");
  if (!fs.statSync("shell/" + n).isFile()) continue;
  const type = {
    woff2: "font/woff2",
    webp: "image/webp",
    svg: "image/svg+xml",
    png: "image/png",
  }[n.split(".").pop()];
  if (type) files.set("/" + n, [fs.readFileSync("shell/" + n), type]);
}
globalThis.fetch = async (url, opts) => {
  if (!String(url).endsWith("/rpc/witlap_v5_today") || opts.method !== "POST")
    throw Error("Offline");
  return Response.json(data);
};
const env = {
  V5_TICKET: "offline",
  V5_PUBLISHABLE: "sb_publishable_fixture",
  ASSETS: {
    fetch: async (req) => {
      const asset = files.get(new URL(req.url).pathname);
      return asset
        ? new Response(asset[0], { headers: { "Content-Type": asset[1] } })
        : new Response("Legacy route stub", { status: 404 });
    },
  },
};
http
  .createServer(async (req, res) => {
    try {
      if (
        req.headers.host !== "127.0.0.1:5212" ||
        !["GET", "HEAD"].includes(req.method) ||
        !req.url.startsWith("/") ||
        req.url.startsWith("//")
      )
        throw Error();
      const path = new URL(req.url, origin).pathname;
      if (path === "/probe.mjs") {
        res.writeHead(200, {
          "Content-Type": "text/javascript",
          "Cache-Control": "no-store",
        });
        return res.end(fs.readFileSync("probe.mjs"));
      }
      if (["/v5/config", "/v5/connect.js"].includes(path)) throw Error();
      const response = await worker.fetch(
        new Request(origin + req.url, { method: req.method }),
        env,
      );
      const h = new Headers(response.headers);
      h.set(
        "Content-Security-Policy",
        "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      );
      res.writeHead(response.status, Object.fromEntries(h));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(403);
      res.end();
    }
  })
  .listen(5212, "127.0.0.1", () =>
    console.log(origin + "/v5/ · private synthetic loopback"),
  );
