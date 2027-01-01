// Staging entry only. The V4 assets binding and its miss handler remain unchanged.
import original from "./index.ts";
import { validatePacket, type Packet } from "../src/v5/model.ts";
// @ts-ignore generated private assets, excluded from git
import { shell, lesson, buildInfo } from "../.wrangler/v5/files.js";

type Env = Parameters<typeof original.fetch>[1] & {
  V5_TICKET?: string;
  V5_PUBLISHABLE?: string;
  PIP_R1?: string;
  PIP_SERIES?: string;
  SHADOW_LAB?: string;
};
const security = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' blob:; connect-src 'self' https://ngyqmqecdmkygsajvvia.supabase.co; worker-src 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
function reply(
  body: BodyInit | null,
  status = 200,
  type = "application/json",
  cache = "private, no-store",
) {
  return new Response(body, {
    status,
    headers: { ...security, "Content-Type": type, "Cache-Control": cache },
  });
}
let decoded: Record<string, [string, string]> | undefined;
async function unwrap() {
  if (!decoded) {
    // Decode Base91 + deflate-raw + length-prefixed UTF-8 shell once per isolate.
    const { alphabet, packed } = shell;
    const raw: number[] = [];
    let b = 0,
      n = 0,
      v = -1;
    for (let i = 0; i < packed.length; i++) {
      const c = alphabet.indexOf(packed[i]);
      if (v < 0) v = c;
      else {
        v += c * 91;
        b |= v << n;
        n += (v & 8191) > 88 ? 13 : 14;
        do {
          raw.push(b & 255);
          b >>= 8;
          n -= 8;
        } while (n > 7);
        v = -1;
      }
    }
    if (v + 1) raw.push((b | (v << n)) & 255);
    const stream = new Blob([new Uint8Array(raw)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const dec = new TextDecoder();
    const readStr = (pos: [number]) => {
      const len = view.getUint32(pos[0]);
      pos[0] += 4;
      const out = dec.decode(buf.subarray(pos[0], pos[0] + len));
      pos[0] += len;
      return out;
    };
    const pos: [number] = [0];
    const map: Record<string, [string, string]> = {};
    while (pos[0] < buf.byteLength) {
      const key = readStr(pos);
      map[key] = [readStr(pos), readStr(pos)];
    }
    decoded = map;
  }
  return decoded!;
}
const route =
  "https://ngyqmqecdmkygsajvvia.supabase.co/rest/v1/rpc/witlap_v5_today";
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url),
      path = u.pathname;
    if (path !== "/v5" && !path.startsWith("/v5/"))
      return original.fetch(req, env);
    // Access protects both origins at the edge. The header is only a missing-
    // gateway tripwire. Never treat this header as a user identity or grant.
    const loopback = ["127.0.0.1", "localhost"].includes(u.hostname);
    if (
      !loopback &&
      ((u.origin !== "https://staging.witlap.tech" &&
        u.origin !== "https://witlap-staging.pusprajsharma314.workers.dev") ||
        !req.headers.get("Cf-Access-Jwt-Assertion"))
    )
      return reply(null, 404);
    if (!["GET", "HEAD"].includes(req.method)) return reply(null, 405);
    if (
      u.search &&
      ((path !== "/v5/" && path !== "/v5") ||
        (u.searchParams.has("code") && u.searchParams.size !== 1) ||
        u.search.length > 2048 ||
        ![...u.searchParams.keys()].every(
          (k) =>
            ["code", "error", "error_code", "error_description"].includes(k) &&
            u.searchParams.getAll(k).length === 1,
        ))
    )
      return reply(null, 400);
    if (path === "/v5") {
      const redirect = reply(null, 302);
      redirect.headers.set("Location", u.origin + "/v5/" + u.search);
      return redirect;
    }
    if (path === "/v5/version.json")
      return reply(req.method === "HEAD" ? null : JSON.stringify(buildInfo));
    if (path === "/v5/membership-preview.json")
      return reply(
        req.method === "HEAD"
          ? null
          : JSON.stringify({
              fixture: true,
              tier: "preview",
              grants: ["advanced-practice-demo"],
            }),
      );
    if (path === "/v5/config") {
      const key = env.V5_PUBLISHABLE;
      if (!key || !/^sb_publishable_[\w-]+$/.test(key)) return reply(null, 503);
      return reply(req.method === "HEAD" ? null : JSON.stringify({ key }));
    }
    const r1 =
      env.PIP_R1 === "true" && Object.hasOwn(lesson, "/v5/ps01.2/lesson.json");
    const series =
      loopback &&
      env.PIP_SERIES === "true" &&
      Object.hasOwn(lesson, "/v5/series/index.json");
    if (path === "/v5/features")
      return reply(
        req.method === "HEAD"
          ? null
          : JSON.stringify({
              r1,
              lab: env.SHADOW_LAB === "true",
              ...(series ? { series: true } : {}),
            }),
      );
    if (path === "/v5/today") {
      if (!env.V5_TICKET || !env.V5_PUBLISHABLE?.startsWith("sb_publishable_"))
        return reply(null, 503);
      try {
        const data = await fetch(route, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: env.V5_PUBLISHABLE,
            "x-witlap-stage": env.V5_TICKET,
          },
          body: "{}",
          redirect: "error",
          signal: AbortSignal.timeout(6000),
        });
        if (data.status === 204)
          return reply(req.method === "HEAD" ? null : "null");
        if (!data.ok) return reply(null, 503);
        const value = (await data.json()) as Packet | null;
        if (value !== null) validatePacket(value);
        return reply(req.method === "HEAD" ? null : JSON.stringify(value));
      } catch {
        return reply(null, 503);
      }
    }
    const files = await unwrap(),
      file = path === "/v5/qa/" ? "/v5/" : path;
    if (Object.hasOwn(files, file)) {
      const [type, value] = files[file];
      return reply(
        req.method === "HEAD" ? null : value,
        200,
        type,
        u.search ? "private, no-store" : "private, no-cache",
      );
    }
    if (
      ((r1 && path.startsWith("/v5/ps01.2/")) ||
        (series && path.startsWith("/v5/series/"))) &&
      Object.hasOwn(lesson, path)
    ) {
const [type, b64] = (lesson as Record<string, [string, string]>)[path],        bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") || "");
      if (range) {
        const first = Number(range[1]),
          last = Math.min(
            bytes.length - 1,
            range[2] ? Number(range[2]) : bytes.length - 1,
          );
        if (first > last) return reply(null, 416);
        const result = reply(
          req.method === "HEAD" ? null : bytes.slice(first, last + 1),
          206,
          type,
        );
        result.headers.set(
          "Content-Range",
          "bytes " + first + "-" + last + "/" + bytes.length,
        );
        result.headers.set("Accept-Ranges", "bytes");
        return result;
      }
      return reply(req.method === "HEAD" ? null : bytes, 200, type);
    }
    return reply(null, 404);
  },
};
