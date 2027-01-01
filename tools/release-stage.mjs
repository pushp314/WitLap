// Deploy only the V5 module. Keep the existing private root and its asset binding.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

export const stageHosts = [
  "staging.witlap.tech",
  "witlap-staging.pusprajsharma314.workers.dev",
];
export function verifyVersion(v) {
  const r = v.resources;
  assert.deepEqual(r.bindings.map((b) => b.name + ":" + b.type).sort(), [
    "ASSETS:assets",
    "SHADOW_LAB:plain_text",
    "V5_PUBLISHABLE:secret_text",
    "V5_TICKET:secret_text",
  ]);
  assert.equal(r.script_runtime.compatibility_date, "2026-12-29");
  assert.equal(r.script_runtime.assets.not_found_handling, "404-page");
  assert.deepEqual(r.script.handlers, ["fetch"]);
}
export function buildMetadata(sha) {
  assert.match(sha, /^[a-f0-9]{40}$/);
  return {
    main_module: "worker.js",
    compatibility_date: "2026-12-29",
    keep_assets: true,
    bindings: [
      { name: "ASSETS", type: "assets" },
      { name: "SHADOW_LAB", type: "plain_text", text: "true" },
      { name: "V5_PUBLISHABLE", type: "inherit" },
      { name: "V5_TICKET", type: "inherit" },
    ],
    annotations: {
      "workers/message": "Private V5 " + sha.slice(0, 12),
      "workers/commit_sha": sha,
    },
  };
}
export async function boundary(request = fetch) {
  for (const host of stageHosts) {
    for (const path of [
      "/v5",
      "/v5/",
      "/v5/version.json",
      "/v5/entry.js",
      "/v5/config",
      "/v5/today",
      "/v5/qa/",
      "/v5/membership-preview.json",
    ]) {
      const r = await request("https://" + host + path, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(r.status, 302, "Expected Access redirect on " + host + path);
      const u = new URL(r.headers.get("location"));
      assert.equal(u.origin, "https://noisy-dream-e11b.cloudflareaccess.com");
      assert.ok(u.pathname.startsWith("/cdn-cgi/access/login/"));
    }
  }
}
export async function release({ call, head, check, sha, source }) {
  const current = async () => {
    const d = (await call("/deployments")).deployments[0];
    assert.equal(d.versions.length, 1);
    assert.equal(d.versions[0].percentage, 100);
    return d.versions[0].version_id;
  };
  await check();
  assert.equal(await head(), sha, "Superseded staging run");
  const previous = await current();
  const old = await call("/versions/" + previous);
  verifyVersion(old);
  assert.equal(
    (await call("/versions")).items[0].id,
    previous,
    "Reconcile unpublished Worker versions first",
  );
  const body = new FormData();
  body.append(
    "metadata",
    new Blob([JSON.stringify(buildMetadata(sha))], {
      type: "application/json",
    }),
  );
  body.append(
    "worker.js",
    new Blob([source], { type: "application/javascript+module" }),
    "worker.js",
  );
  const candidate = await call("/versions?bindings_inherit=strict", body);
  const next = await call("/versions/" + candidate.id);
  verifyVersion(next);
  assert.deepEqual(next.resources.script_runtime, old.resources.script_runtime);
  assert.equal(next.annotations["workers/commit_sha"], sha);
  assert.equal(await current(), previous);
  assert.equal(await head(), sha, "Newer revision arrived during upload");
  const deploy = (id) =>
    call("/deployments", {
      strategy: "percentage",
      versions: [{ version_id: id, percentage: 100 }],
    });
  await deploy(candidate.id);
  try {
    assert.equal(await current(), candidate.id);
    await check();
  } catch (e) {
    if ((await current()) === candidate.id) await deploy(previous);
    throw e;
  }
  return { previous, active: candidate.id, sha };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {
    CF_STAGING_TOKEN: token,
    CF_STAGING_ACCOUNT: id,
    GITHUB_SHA: sha,
    GITHUB_REF: ref,
  } = process.env;
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.ok(token && ref === "refs/heads/develop/v5");
  const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
  const build = JSON.parse(readFileSync(".wrangler/v5/version.json"));
  assert.equal(git("rev-parse", "HEAD"), sha);
  assert.equal(build.commit, sha);
  assert.equal(build.environment, "staging");
  assert.doesNotMatch(build.buildId, /local|media/);
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  const call = async (path, body) => {
    const form = body instanceof FormData;
    const res = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
        id +
        "/workers/scripts/witlap-staging" +
        path,
      {
        method: body ? "POST" : "GET",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + token,
          ...(form ? {} : { "content-type": "application/json" }),
        },
        body: form ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      },
    );
    const r = await res.json();
    if (!res.ok || !r.success)
      throw Error("Cloudflare " + path + " failed (" + res.status + ")");
    return r.result;
  };
  console.log(
    await release({
      call,
      check: boundary,
      head: () =>
        git(
          "ls-remote",
          "https://github.com/pushp314/WitLap.git",
          "refs/heads/develop/v5",
        ).split(/\s+/)[0],
      sha,
      source: readFileSync(".wrangler/v5/stage.mjs"),
    }),
  );
}
