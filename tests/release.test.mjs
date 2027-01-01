import test from "node:test";
import assert from "node:assert/strict";
import { callbackUrl } from "../src/rc/origin.ts";
import { stageHosts, release, boundary } from "../tools/release-stage.mjs";
test("PKCE returns only to the exact verifier origin", () => {
  for (const h of stageHosts)
    assert.equal(callbackUrl("https://" + h), "https://" + h + "/v5/");
  for (const s of [
    "https://witlap.tech",
    "https://staging.witlap.tech.attacker.invalid",
    "https://user@staging.witlap.tech",
    "https://staging.witlap.tech:8443",
    "http://staging.witlap.tech",
    "https://staging.witlap.tech/",
  ])
    assert.throws(() => callbackUrl(s));
});
test("Access probe rejects public, foreign and non-login responses", async () => {
  await boundary(async () =>
    Response.redirect(
      "https://noisy-dream-e11b.cloudflareaccess.com/cdn-cgi/access/login/test",
    ),
  );
  for (const res of [
    new Response(),
    Response.redirect("https://example.org/"),
    Response.redirect("https://noisy-dream-e11b.cloudflareaccess.com/"),
  ])
    await assert.rejects(boundary(async () => res));
});
for (const mode of [
  "pass",
  "stale",
  "lost-binding",
  "bad-runtime",
  "post-fail",
  "race",
])
  test("Private deployment simulation " + mode, async () => {
    const sha = "a".repeat(40),
      switches = [];
    let id = "old",
      checks = 0,
      heads = 0;
    const data = {
      sha,
      source: "fixture",
      check() {
        if (++checks === 2 && mode === "post-fail") throw Error("Access");
      },
      head() {
        return mode === "stale" || (++heads === 2 && mode === "race")
          ? "b".repeat(40)
          : sha;
      },
      async call(path, body) {
        if (path === "/deployments") {
          if (body) {
            id = body.versions[0].version_id;
            switches.push(id);
          }
          return {
            deployments: [{ versions: [{ version_id: id, percentage: 100 }] }],
          };
        }
        if (path === "/versions") return { items: [{ id }] };
        if (path === "/versions?bindings_inherit=strict") {
          const m = JSON.parse(await body.get("metadata").text());
          assert.ok(m.keep_assets);
          assert.equal(
            m.bindings.filter((b) => b.type === "inherit").length,
            2,
          );
          return { id: "next" };
        }
        const next = path.endsWith("/next");
        const bindings = [
          { name: "ASSETS", type: "assets" },
          { name: "SHADOW_LAB", type: "plain_text" },
          { name: "V5_PUBLISHABLE", type: "secret_text" },
          { name: "V5_TICKET", type: "secret_text" },
        ];
        if (next && mode === "lost-binding") bindings.pop();
        return {
          annotations: { "workers/commit_sha": sha },
          resources: {
            bindings,
            script: { handlers: ["fetch"] },
            script_runtime: {
              compatibility_date: "2026-12-29",
              assets: {
                not_found_handling: "404-page",
                changed: next && mode === "bad-runtime",
              },
            },
          },
        };
      },
    };
    if (mode === "pass") assert.equal((await release(data)).active, "next");
    else await assert.rejects(release(data));
    assert.deepEqual(
      switches,
      mode === "pass" ? ["next"] : mode === "post-fail" ? ["next", "old"] : [],
    );
  });
