import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";

const ENV_TARGETS = {
  staging: {
    projectRef: "ngyqmqecdmkygsajvvia",
    supabaseOrigin: "https://ngyqmqecdmkygsajvvia.supabase.co",
    siteOrigin: "https://witlap-staging.pusprajsharma314.workers.dev",
    workerName: "witlap-staging",
    outDir: "dist-staging",
    noindex: true,
  },
  production: {
    projectRef: "npkqqghuqrfftumsvbkg",
    supabaseOrigin: "https://npkqqghuqrfftumsvbkg.supabase.co",
    siteOrigin: "https://witlap.pusprajsharma314.workers.dev",
    workerName: "witlap",
    outDir: "dist-production",
    noindex: false,
  },
};

const DEFAULT_PUBLIC_SITE_URL = ENV_TARGETS.production.siteOrigin;

function resolveSiteUrl(raw: string | undefined): string {
  const value = (raw || DEFAULT_PUBLIC_SITE_URL).trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw Error("VITE_PUBLIC_SITE_URL must be a valid HTTPS origin URL.");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    throw Error(
      "VITE_PUBLIC_SITE_URL must be an HTTPS origin with no path, query, or fragment.",
    );
  }
  return parsed.origin;
}

// Refuse common secret-key mistakes and cross-environment mismatches before Vite bundles anything.
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const supplied = env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (supplied && !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(supplied))
    throw Error(
      "Use the public Supabase publishable key. Never add server credentials to VITE_ variables.",
    );
  for (const [key, value] of Object.entries(env)) {
    if (
      value &&
      (/(SERVICE_ROLE|PRIVATE_KEY|SECRET|DATABASE_URL)/i.test(key) ||
        /^(sb_secret_|postgres(?:ql)?:\/\/|GOCSPX-)/i.test(value))
    )
      throw Error("Remove private credentials from VITE_ configuration.");
  }

  const target =
    mode === "staging" || mode === "production" ? ENV_TARGETS[mode] : null;
  const supaUrl = (env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");

  // Local dev server and test builds must never point at the production Supabase project.
  if (
    (command === "serve" || mode === "test") &&
    supaUrl.includes(ENV_TARGETS.production.projectRef)
  ) {
    throw Error(
      "Local dev/test must use staging or blank config, never the production Supabase project.",
    );
  }

  if (target) {
    if (supaUrl !== target.supabaseOrigin) {
      throw Error(
        `Mode "${mode}" requires VITE_SUPABASE_URL=${target.supabaseOrigin}.`,
      );
    }
    if (!supplied) {
      throw Error(
        `Mode "${mode}" requires VITE_SUPABASE_PUBLISHABLE_KEY in .env.${mode}.local.`,
      );
    }
  }

  const siteUrl = resolveSiteUrl(env.VITE_PUBLIC_SITE_URL || target?.siteOrigin);
  if (target && siteUrl !== target.siteOrigin) {
    throw Error(
      `Mode "${mode}" requires VITE_PUBLIC_SITE_URL=${target.siteOrigin}.`,
    );
  }

  const outDir = target ? target.outDir : "dist";
  const isStaging = Boolean(target?.noindex);
  const cspConnect = target
    ? `${target.supabaseOrigin} https://challenges.cloudflare.com`
    : supaUrl
      ? `${resolveSiteUrl(supaUrl)} https://challenges.cloudflare.com`
      : "https://challenges.cloudflare.com";

  return {
    server: {
      host: "127.0.0.1",
      port: 5179,
      strictPort: true,
    },
    build: {
      outDir,
      emptyOutDir: true,
    },
    plugins: [
      {
        name: "witlap-site-meta",
        transformIndexHtml(html) {
          let out = html.replaceAll("__PUBLIC_SITE_URL__", siteUrl);
          if (isStaging) {
            out = out.replace(
              "</head>",
              '    <meta name="robots" content="noindex, nofollow" />\n  </head>',
            );
          }
          return out;
        },
        closeBundle() {
          if (command !== "build") return;
          const headersPath = path.resolve(process.cwd(), outDir, "_headers");
          if (fs.existsSync(headersPath)) {
            const raw = fs.readFileSync(headersPath, "utf8");
            if (!raw.includes("https://*.supabase.co")) {
              throw Error(
                "Expected https://*.supabase.co placeholder in _headers template.",
              );
            }
            const next = raw.replace(
              "https://*.supabase.co https://challenges.cloudflare.com",
              cspConnect,
            );
            if (next.includes("https://*.supabase.co")) {
              throw Error("Failed to remove wildcard Supabase origin from CSP.");
            }
            fs.writeFileSync(headersPath, next);
          }
          if (target) {
            const stamp = {
              target: mode,
              supabaseRef: target.projectRef,
              siteOrigin: target.siteOrigin,
              workerName: target.workerName,
              outDir: target.outDir,
              builtAt: new Date().toISOString(),
            };
            fs.writeFileSync(
              path.resolve(process.cwd(), outDir, ".witlap-build.json"),
              JSON.stringify(stamp, null, 2) + "\n",
            );
          }
        },
      },
    ],
  };
});
