import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { loadEnv } from "vite";

export const ENVIRONMENTS = {
  staging: {
    name: "staging",
    expectedProjectRef: "ngyqmqecdmkygsajvvia",
    expectedSupabaseOrigin: "https://ngyqmqecdmkygsajvvia.supabase.co",
    forbiddenProjectRefs: ["npkqqghuqrfftumsvbkg"],
    expectedSiteOrigin: "https://staging.witlap.tech",
    expectedWorkerName: "witlap-staging",
    outDir: "dist-staging",
    allowedBranches: ["develop/v5"],
    noindex: true,
  },
  production: {
    name: "production",
    expectedProjectRef: "npkqqghuqrfftumsvbkg",
    expectedSupabaseOrigin: "https://npkqqghuqrfftumsvbkg.supabase.co",
    forbiddenProjectRefs: ["ngyqmqecdmkygsajvvia"],
    expectedSiteOrigin: "https://witlap.tech",
    expectedWorkerName: "witlap",
    outDir: "dist-production",
    allowedBranches: ["main", "v4/launch-candidate"],
    noindex: false,
  },
};

const SECRET_KEY_RE = /(SERVICE_ROLE|PRIVATE_KEY|SECRET|DATABASE_URL)/i;
const SECRET_VAL_RE =
  /^(sb_secret_|postgres(?:ql)?:\/\/|GOCSPX-|-----BEGIN [A-Z ]+PRIVATE KEY-----)/;
const BUNDLE_SECRET_RE =
  /(sb_secret_[A-Za-z0-9_-]{8,}|service_role|GOCSPX-[A-Za-z0-9_-]+|postgres(?:ql)?:\/\/[^\s"'`]+|-----BEGIN [A-Z ]+PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/;
const PUBLISHABLE_KEY_RE = /^sb_publishable_[A-Za-z0-9_-]+$/;

function fail(message) {
  console.error(`[env-guard] ERROR: ${message}`);
  process.exit(1);
}

function readJsonc(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  // Strip // line comments and /* */ block comments safely outside strings
  const stripped = raw.replace(
    /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g,
    (match, str) => (str ? match : ""),
  );
  return JSON.parse(stripped);
}

function normalizeHttpsOrigin(raw, label) {
  const value = (raw || "").trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    fail(`${label} must be a valid HTTPS origin URL.`);
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.origin !== value ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    fail(
      `${label} must be an HTTPS origin with no path, query, or fragment.`,
    );
  }
  return parsed.origin;
}

function assertNoSecretsInEnv(env) {
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("VITE_") || !value) continue;
    if (SECRET_KEY_RE.test(key) || SECRET_VAL_RE.test(value)) {
      fail(`Forbidden secret-like value detected in ${key}.`);
    }
  }
}

function verifyWranglerTarget(cfg) {
  const wranglerPath = path.resolve(process.cwd(), "wrangler.jsonc");
  if (!fs.existsSync(wranglerPath)) {
    fail("wrangler.jsonc not found.");
  }
  const wrangler = readJsonc(wranglerPath);
  const envBlock = wrangler?.env?.[cfg.name];
  if (!envBlock) {
    fail(`Missing env.${cfg.name} block in wrangler.jsonc.`);
  }
  if (envBlock.name !== cfg.expectedWorkerName) {
    fail(
      `wrangler.jsonc env.${cfg.name}.name is "${envBlock.name}", expected "${cfg.expectedWorkerName}".`,
    );
  }
  if (
    envBlock.main !== (cfg.name === "staging" ? "worker/v5.ts" : "worker/index.ts") ||
    envBlock.assets?.binding !== "ASSETS" ||
    envBlock.preview_urls !== false ||
    envBlock.routes || envBlock.route || wrangler.routes || wrangler.route ||
    (cfg.name === "staging" && (
      envBlock.workers_dev !== true ||
      envBlock.vars?.SHADOW_LAB !== "true" ||
      JSON.stringify(envBlock.assets.run_worker_first) !== '["/v5","/v5/*"]'
    ))
  ) fail("Unexpected Worker entry point, routes, asset or runtime settings.");
  const expectedDir = `./${cfg.outDir}`;
  if (envBlock.assets?.directory !== expectedDir) {
    fail(
      `wrangler.jsonc env.${cfg.name}.assets.directory is "${envBlock.assets?.directory}", expected "${expectedDir}".`,
    );
  }
}

function verifyTestEnv() {
  const prodRef = ENVIRONMENTS.production.expectedProjectRef;
  for (const key of ["VITE_SUPABASE_URL", "SUPABASE_URL", "DATABASE_URL"]) {
    const val = process.env[key] || "";
    if (val.includes(prodRef)) {
      fail(
        `Refusing to run tests with production Supabase reference in ${key}.`,
      );
    }
  }
  const testEnv = loadEnv("test", process.cwd(), "VITE_");
  assertNoSecretsInEnv(testEnv);
  if ((testEnv.VITE_SUPABASE_URL || "").includes(prodRef)) {
    fail(
      "Refusing to run tests: loaded VITE_SUPABASE_URL points to production.",
    );
  }
  console.log("[env-guard] Test environment check passed (no production ref).");
}

function verifyEnv(target) {
  const cfg = ENVIRONMENTS[target];
  if (!cfg) {
    fail(`Unknown target "${target}". Expected "staging" or "production".`);
  }
  const env = loadEnv(target, process.cwd(), "VITE_");
  assertNoSecretsInEnv(env);

  if (!env.VITE_PUBLIC_SITE_URL) {
    fail(`Missing VITE_PUBLIC_SITE_URL for ${target} (check .env.${target}.local).`);
  }
  const siteOrigin = normalizeHttpsOrigin(
    env.VITE_PUBLIC_SITE_URL,
    "VITE_PUBLIC_SITE_URL",
  );
  if (siteOrigin !== cfg.expectedSiteOrigin) {
    fail(
      `VITE_PUBLIC_SITE_URL origin is "${siteOrigin}", expected "${cfg.expectedSiteOrigin}" for ${target}.`,
    );
  }

  if (!env.VITE_SUPABASE_URL) {
    fail(`Missing VITE_SUPABASE_URL for ${target} (check .env.${target}.local).`);
  }
  const supaOrigin = normalizeHttpsOrigin(
    env.VITE_SUPABASE_URL,
    "VITE_SUPABASE_URL",
  );
  if (supaOrigin !== cfg.expectedSupabaseOrigin) {
    fail(
      `VITE_SUPABASE_URL origin is "${supaOrigin}", expected "${cfg.expectedSupabaseOrigin}" for ${target}.`,
    );
  }

  if (!env.VITE_SUPABASE_PUBLISHABLE_KEY) {
    fail(
      `Missing VITE_SUPABASE_PUBLISHABLE_KEY for ${target} (check .env.${target}.local).`,
    );
  }
  if (!PUBLISHABLE_KEY_RE.test(env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
    fail(
      `VITE_SUPABASE_PUBLISHABLE_KEY for ${target} must use the sb_publishable_ format.`,
    );
  }

  verifyWranglerTarget(cfg);
  console.log(
    `[env-guard] Env verified for ${target} (supabase=${cfg.expectedProjectRef}, worker=${cfg.expectedWorkerName}, outDir=${cfg.outDir}).`,
  );
}

function verifyDeploy(target) {
  const cfg = ENVIRONMENTS[target];
  if (!cfg) {
    fail(`Unknown target "${target}". Expected "staging" or "production".`);
  }
  verifyWranglerTarget(cfg);

  // Branch guardrail (workflow safety check — NOT a security boundary; scoped tokens enforce real access control).
  if (cfg.allowedBranches) {
    let branch = "";
    try {
      branch = execSync("git rev-parse --abbrev-ref HEAD", {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch {
      fail("Unable to determine current Git branch for deploy check.");
    }
    if (!cfg.allowedBranches.includes(branch)) {
      fail(
        `Refusing ${target} deploy from branch "${branch}". Allowed branches: ${cfg.allowedBranches.join(", ")}.`,
      );
    }
    console.log(
      `[env-guard] Branch guardrail passed (${branch}). Reminder: branch checks are not a security boundary; use scoped tokens.`,
    );
  }

  const outPath = path.resolve(process.cwd(), cfg.outDir);
  for (const required of [
    "index.html",
    "sw.js",
    "_headers",
    ".witlap-build.json",
  ]) {
    if (!fs.existsSync(path.join(outPath, required))) {
      fail(`Missing ${cfg.outDir}/${required}. Run npm run build:${target} first.`);
    }
  }

  let stamp;
  try {
    stamp = JSON.parse(
      fs.readFileSync(path.join(outPath, ".witlap-build.json"), "utf8"),
    );
  } catch {
    fail(`Invalid JSON in ${cfg.outDir}/.witlap-build.json.`);
  }
  if (
    stamp.target !== cfg.name ||
    stamp.supabaseRef !== cfg.expectedProjectRef ||
    stamp.siteOrigin !== cfg.expectedSiteOrigin ||
    stamp.workerName !== cfg.expectedWorkerName ||
    stamp.outDir !== cfg.outDir
  ) {
    fail(
      `Build stamp mismatch in ${cfg.outDir}/.witlap-build.json. Rebuild with npm run build:${target}.`,
    );
  }

  const html = fs.readFileSync(path.join(outPath, "index.html"), "utf8");
  const hasNoIndex = /<meta\s+name="robots"\s+content="noindex,\s*nofollow"/i.test(
    html,
  );
  if (cfg.noindex && !hasNoIndex) {
    fail(`${cfg.outDir}/index.html is missing noindex, nofollow for staging.`);
  }
  if (!cfg.noindex && hasNoIndex) {
    fail(`${cfg.outDir}/index.html must not contain noindex for production.`);
  }
  if (!html.includes(`href="${cfg.expectedSiteOrigin}/"`)) {
    fail(
      `${cfg.outDir}/index.html canonical URL does not match ${cfg.expectedSiteOrigin}/.`,
    );
  }

  const headers = fs.readFileSync(path.join(outPath, "_headers"), "utf8");
  if (headers.includes("https://*.supabase.co")) {
    fail(`${cfg.outDir}/_headers still contains wildcard https://*.supabase.co.`);
  }
  if (!headers.includes(cfg.expectedSupabaseOrigin)) {
    fail(
      `${cfg.outDir}/_headers CSP does not allow ${cfg.expectedSupabaseOrigin}.`,
    );
  }
  for (const forbidden of cfg.forbiddenProjectRefs) {
    if (headers.includes(forbidden)) {
      fail(
        `${cfg.outDir}/_headers CSP contains forbidden project ref ${forbidden}.`,
      );
    }
  }

  const sw = fs.readFileSync(path.join(outPath, "sw.js"), "utf8");
  if (/const\s+SHELL\s*=\s*\[[^\]]*"\/index\.html"/.test(sw)) {
    fail(`${cfg.outDir}/sw.js must not precache /index.html.`);
  }
  if (sw.includes(".witlap-build.json")) {
    fail(`${cfg.outDir}/sw.js must not precache .witlap-build.json.`);
  }

  const assetsDir = path.join(outPath, "assets");
  if (!fs.existsSync(assetsDir)) {
    fail(`Missing ${cfg.outDir}/assets directory.`);
  }
  let foundTargetRef = false;
  for (const file of fs.readdirSync(assetsDir)) {
    if (!file.endsWith(".js")) continue;
    const code = fs.readFileSync(path.join(assetsDir, file), "utf8");
    if (code.includes(`${cfg.expectedProjectRef}.supabase.co`)) {
      foundTargetRef = true;
    }
    for (const forbidden of cfg.forbiddenProjectRefs) {
      if (code.includes(forbidden)) {
        fail(
          `${cfg.outDir}/assets/${file} contains forbidden Supabase ref ${forbidden}.`,
        );
      }
    }
    if (BUNDLE_SECRET_RE.test(code)) {
      fail(`${cfg.outDir}/assets/${file} matched a secret pattern.`);
    }
  }
  if (!foundTargetRef) {
    fail(
      `${cfg.outDir}/assets/*.js does not contain expected host ${cfg.expectedProjectRef}.supabase.co.`,
    );
  }

  console.log(
    `[env-guard] Deploy verification passed for ${target} (${cfg.outDir} -> ${cfg.expectedWorkerName}).`,
  );
}

// Run as CLI only when invoked directly.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , cmd, target] = process.argv;
  if (cmd === "--verify-test-env") verifyTestEnv();
  else if (cmd === "--verify-staging-target") verifyWranglerTarget(ENVIRONMENTS.staging);
  else if (cmd === "--verify-env") verifyEnv(target);
  else if (cmd === "--verify-deploy") verifyDeploy(target);
  else fail("Usage: node tools/env-guard.mjs --verify-test-env | --verify-staging-target | --verify-env <env> | --verify-deploy <env>");
}
