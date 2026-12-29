import { defineConfig, loadEnv } from "vite";

const DEFAULT_PUBLIC_SITE_URL = "https://witlap.pusprajsharma314.workers.dev";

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

// Refuse common secret-key mistakes before Vite can inline them into a public bundle.
export default defineConfig(({ mode }) => {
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
        /^(sb_secret_|postgres(?:ql)?:\/\/)/i.test(value))
    )
      throw Error("Remove private credentials from VITE_ configuration.");
  }
  const siteUrl = resolveSiteUrl(env.VITE_PUBLIC_SITE_URL);
  const isStaging =
    mode === "staging" ||
    process.env.WITLAP_ENV === "staging" ||
    new URL(siteUrl).hostname.includes("witlap-staging");

  return {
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
      },
    ],
  };
});
