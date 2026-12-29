import { defineConfig, loadEnv } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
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
  return {
    plugins: [cloudflare()]
  };
});
