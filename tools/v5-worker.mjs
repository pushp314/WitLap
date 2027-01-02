// Network-free regression against the actual staged module. Never load local env.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../.wrangler/v5/stage.mjs";
import { workshop, dayPacket } from "./content/week.mjs";

const host = "staging.witlap.tech";
const fallback = "witlap-staging.pusprajsharma314.workers.dev";
const env = {
  V5_TICKET: "test-only",
  V5_PUBLISHABLE: "sb_publishable_fixture",
  ASSETS: { fetch: async () => new Response("unchanged", { status: 404 }) },
};
const get = (path, options = {}, bindings = env, hostname = host) =>
  worker.fetch(
    new Request("https://" + hostname + path, {
      ...options,
      headers: {
        "Cf-Access-Jwt-Assertion": "synthetic-edge-marker",
        ...options.headers,
      },
    }),
    bindings,
  );
const packet = dayPacket(workshop("2026-12-31"));
let calls = 0,
  source = packet;
globalThis.fetch = async (url, options) => {
  calls++;
  assert.equal(
    url,
    "https://ngyqmqecdmkygsajvvia.supabase.co/rest/v1/rpc/witlap_v5_today",
  );
  assert.equal(options.redirect, "error");
  assert.equal(options.method, "POST");
  assert.equal(options.body, "{}");
  assert.deepEqual(options.headers, {
    "Content-Type": "application/json",
    apikey: env.V5_PUBLISHABLE,
    "x-witlap-stage": "test-only",
  });
  return Response.json(source);
};
const version = JSON.parse(readFileSync(".wrangler/v5/version.json", "utf8"));
assert.deepEqual(Object.keys(version).sort(), [
  "buildId",
  "builtAt",
  "commit",
  "environment",
  "release",
  "shellDigest",
]);
assert.equal(version.environment, "staging");
assert.equal(version.release, "5.0.0-rc.4.3");
assert.match(version.commit, /^[0-9a-f]{40}$/);
assert.match(version.shellDigest, /^[0-9a-f]{16}$/);
assert.equal(version.builtAt, new Date(version.builtAt).toISOString());
assert.ok(
  version.buildId.startsWith(
    "rc4-3-" + version.commit.slice(0, 12) + "-" + version.shellDigest.slice(0, 12),
  ),
);
for (const hostname of [host, fallback]) {
  const origin = "https://" + hostname;
  for (const suffix of ["", "?code=fixture"]) {
    const res = await get("/v5" + suffix, {}, env, hostname);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), origin + "/v5/" + suffix);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
  }
  assert.equal((await get("/v5/", {}, env, hostname)).status, 200);
  for (const [path, expected] of [
    ["/v5/version.json", version],
    [
      "/v5/membership-preview.json",
      { fixture: true, tier: "preview", grants: ["advanced-practice-demo"] },
    ],
  ]) {
    const res = await get(path, {}, env, hostname);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await res.json(), expected);
    const head = await get(path, { method: "HEAD" }, env, hostname);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    assert.equal((await get(path + "?x=y", {}, env, hostname)).status, 400);
    assert.equal(
      (await get(path, { method: "POST" }, env, hostname)).status,
      405,
    );
  }
  for (const path of [
    "/v5",
    "/v5/",
    "/v5/version.json",
    "/v5/membership-preview.json",
    "/v5/config",
    "/v5/today",
  ]) {
    assert.equal(
      (await worker.fetch(new Request(origin + path), env)).status,
      404,
    );
    assert.equal(
      (
        await worker.fetch(
          new Request("http://" + hostname + path, {
            headers: { "Cf-Access-Jwt-Assertion": "fixture" },
          }),
          env,
        )
      ).status,
      404,
    );
  }
}
for (const denied of [
  "witlap.tech",
  "witlap.pusprajsharma314.workers.dev",
  host + ".invalid",
  host + ":8443",
  fallback + ".invalid",
  "test." + host,
]) {
  for (const path of [
    "/v5",
    "/v5/",
    "/v5/version.json",
    "/v5/membership-preview.json",
    "/v5/config",
    "/v5/today",
  ]) {
    assert.equal((await get(path, {}, env, denied)).status, 404);
  }
}
assert.equal((await get("/v5?next=bad")).status, 400);
assert.equal((await get("/v5/?code=one&error=two")).status, 400);
assert.equal(
  (await get("/v5/?error=denied&error_description=test")).status,
  200,
);
assert.equal((await get("/v5/", {}, env, "example.invalid")).status, 404);
assert.equal((await get("/v5/today?day=2030-01-01")).status, 400);
assert.equal((await get("/v5/today", { method: "POST" })).status, 405);
assert.equal((await get("/v5/today", {}, {})).status, 503);
assert.equal((await get("/v5/ps01.2/lesson.json")).status, 404);
assert.deepEqual(await (await get("/v5/features")).json(), {
  r1: false,
  lab: false,
});
assert.equal((await get("/v5/private")).status, 404);
assert.equal(
  (await get("/unrelated")).headers.get("cache-control"),
  "no-store",
);
for (const path of [
  "/v5/",
  "/v5/entry.js",
  "/v5/style.css",
  "/v5/sw.js",
  "/v5/app.webmanifest",
]) {
  const res = await get(path);
  assert.equal(res.status, 200);
  assert.match(
    res.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.match(res.headers.get("x-robots-tag"), /noindex/);
  assert.doesNotMatch(
    await res.text(),
    /sb_publishable_|test-only|V5_TICKET|SIM-Q-AA|\.supabase\.co/,
  );
}
assert.equal((await get("/v5/qa/")).status, 200);
assert.equal(
  (await get("/v5/?code=dummy")).headers.get("cache-control"),
  "private, no-store",
);
assert.equal((await get("/v5/?code=a&code=b")).status, 400);
assert.equal((await get("/v5/?next=unexpected")).status, 400);
assert.equal(
  (await get("/v5/config", {}, { ...env, V5_PUBLISHABLE: "invalid" })).status,
  503,
);
assert.deepEqual(await (await get("/v5/config")).json(), {
  key: env.V5_PUBLISHABLE,
});
assert.equal((await get("/v5/connect.js")).status, 200);
assert.equal(calls, 0);
const today = await get("/v5/today", {
  headers: {
    cookie: "ignored",
    authorization: "ignored",
    "x-witlap-stage": "ignored",
  },
});
assert.equal(today.status, 200);
assert.deepEqual(await today.json(), packet);
assert.equal(today.headers.get("cache-control"), "private, no-store");
assert.equal(today.headers.get("access-control-allow-origin"), null);
assert.equal(calls, 1);
source = null;
assert.equal(await (await get("/v5/today")).json(), null);
for (const invalid of [
  { ...packet, synthetic: false },
  { ...packet, reserve: [] },
  { ...packet, cards: [] },
  { ...packet, cards: [...packet.cards.slice(1), packet.cards[0]] },
]) {
  source = invalid;
  assert.equal((await get("/v5/today")).status, 503);
}
globalThis.fetch = async () => {
  throw Error("stub upstream unavailable");
};
assert.equal((await get("/v5/today")).status, 503);
const r1 = { ...env, PIP_R1: "true" };
if (process.argv.includes("--r1")) {
  const r = await get(
    "/v5/ps01.2/memory.mp4",
    { headers: { range: "bytes=0-99" } },
    r1,
  );
  assert.equal(r.status, 206);
  assert.equal((await r.arrayBuffer()).byteLength, 100);
  assert.match(
    await (await get("/v5/ps01.2/captions.vtt", {}, r1)).text(),
    /^WEBVTT/,
  );
  assert.equal(
    (
      await get(
        "/v5/ps01.2/memory.mp4",
        { headers: { range: "bytes=9999999-" } },
        r1,
      )
    ).status,
    416,
  );
} else {
  assert.equal((await get("/v5/ps01.2/memory.mp4", {}, r1)).status, 404);
  assert.ok(readFileSync(".wrangler/v5/stage.mjs").length < 115000);
}
console.log(
  "PASS Worker hostname, API, headers, strict projection, upstream failure, assets and flag gates",
);
