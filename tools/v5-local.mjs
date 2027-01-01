// Local loopback only. Exercise the built Worker with fake headers and synthetic data.
// No requests leave the process and no staging credentials are read.
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { workshop, dayPacket } from "./content/week.mjs";
import worker from "../.wrangler/v5/stage.mjs";
import { ist } from "../src/v5/model.ts";

const packet = dayPacket(
  workshop(process.argv.includes("--hour-fixture") ? "2026-12-31" : ist()),
);
globalThis.fetch = async (url, opts) => {
  if (
    !String(url).endsWith("/rpc/witlap_v5_today") ||
    opts.headers["x-witlap-stage"] !== "local-only"
  )
    throw Error("Refused");
  return Response.json(packet);
};
const mime = {
  ".js": "text/javascript",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".css": "text/css",
  ".html": "text/html",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".mp4": "video/mp4",
};
const env = {
  PIP_SERIES: process.argv.includes("--series") ? "true" : "false",
  PIP_R1: process.argv.includes("--r1") ? "true" : "false",
  SHADOW_LAB: "true",
  V5_TICKET: "local-only",
  V5_PUBLISHABLE: "sb_publishable_test",
  ASSETS: {
    async fetch(req) {
      const path = new URL(req.url).pathname,
        base = resolve(
          process.argv.includes("--guest-assets") ? "dist" : "dist-staging",
        );
      const file = resolve(base, "." + (path === "/" ? "/index.html" : path));
      if (!file.startsWith(base + "/") || !existsSync(file))
        return new Response("Missing", { status: 404 });
      return new Response(readFileSync(file), {
        headers: {
          "Content-Type": mime[extname(file)] || "application/octet-stream",
        },
      });
    },
  },
};
const port = Number(process.env.TEST_PORT || 5198);
http
  .createServer(async (req, res) => {
    try {
      const result = await worker.fetch(
        new Request("http://127.0.0.1:" + port + req.url, {
          headers: req.headers,
          method: req.method,
        }),
        env,
      );
      res.writeHead(
        result.status,
        Object.fromEntries(result.headers.entries()),
      );
      const bytes = Buffer.from(await result.arrayBuffer());
      res.end(
        !process.argv.includes("--rc") && req.url === "/v5/"
          ? bytes.toString().replace("<html ", "<html data-qa ")
          : bytes,
      );
    } catch {
      res.writeHead(500);
      res.end();
    }
  })
  .listen(port, "127.0.0.1", () => console.log("Loopback V5 on " + port));
