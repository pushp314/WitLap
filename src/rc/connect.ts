import { callbackUrl } from "./origin.ts";
// Loaded only on account interaction or session recovery. No analytics or service role.
import { AuthClient } from "@supabase/auth-js";
import type { Profile } from "../v5/model.ts";
const origin = "https://ngyqmqecdmkygsajvvia.supabase.co",
  key = "witlap-rc1-auth",
  intent = key + "-start";
const request = (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(input instanceof Request ? input.url : input.toString());
  if (u.origin !== origin) throw Error("origin");
  return fetch(input, {
    ...init,
    signal: AbortSignal.timeout(10000),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
  });
};
export type Book = {
  slug: string;
  title: string;
  edition: number;
  total: number;
};
export type Copy = { version: string; state: Profile; updated: string };
export function forget() {
  for (const name of [key, key + "-code-verifier", key + "-user", intent])
    sessionStorage.removeItem(name);
}
export async function connect() {
  const config = await fetch("/v5/config", {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  const apikey = (await config.json()).key;
  if (!config.ok || !/^sb_publishable_[\w-]+$/.test(apikey))
    throw Error("config");
  const auth = new AuthClient({
    url: origin + "/auth/v1",
    headers: { apikey, Authorization: "Bearer " + apikey },
    fetch: request,
    flowType: "pkce",
    storageKey: key,
    storage: sessionStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  });
  async function owner(id?: string) {
    const {
      data: { session },
    } = await auth.getSession();
    if (!session) throw Error("sign-in");
    const {
      data: { user },
      error,
    } = await auth.getUser(session.access_token);
    if (error || !user || user.id !== session.user.id || (id && user.id !== id))
      throw Error("identity");
    return { token: session.access_token, id: user.id };
  }
  async function api<T>(id: string, fn: string, body: unknown): Promise<T> {
    const { token } = await owner(id);
    const res = await request(origin + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        apikey,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error(res.status === 409 ? "stale" : "denied");
    const value = await res.json();
    if ((await auth.getSession()).data.session?.user.id !== id)
      throw Error("identity");
    return value;
  }
  return {
    async login(stillOpen: () => boolean) {
      if (!crypto.subtle || !isSecureContext) throw Error("pkce");
      const { data, error } = await auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl(location.origin),
          skipBrowserRedirect: true,
        },
      });
      if (error || !data.url) throw Error("signin");
      const u = new URL(data.url);
      if (
        u.origin !== origin ||
        u.pathname !== "/auth/v1/authorize" ||
        u.searchParams.get("code_challenge_method")?.toLowerCase() !== "s256"
      )
        throw Error("pkce");
      if (!stillOpen()) {
        sessionStorage.removeItem(key + "-code-verifier");
        return;
      }
      sessionStorage.setItem(intent, String(Date.now()));
      location.assign(u.href);
    },
    async resume(code: string | null) {
      if (code) {
        const elapsed = Date.now() - Number(sessionStorage.getItem(intent));
        sessionStorage.removeItem(intent);
        if (
          !Number.isFinite(elapsed) ||
          elapsed < 0 ||
          elapsed > 600000 ||
          !sessionStorage.getItem(key + "-code-verifier")
        ) {
          sessionStorage.removeItem(key + "-code-verifier");
          throw Error("expired");
        }
        const { error } = await auth.exchangeCodeForSession(code);
        if (error) throw Error("exchange");
      }
      return (await owner()).id;
    },
    async logout() {
      try {
        await auth.signOut({ scope: "local" });
      } finally {
        forget();
      }
    },
    read: (id: string) =>
      api<Copy | null>(id, "witlap_rc1_sync", {
        op: "read",
        expected: null,
        doc: null,
      }),
    save: (id: string, doc: Profile, expected: string | null) =>
      api<Copy>(id, "witlap_rc1_sync", { op: "save", expected, doc }),
    shelf: (id: string) => api<Book[]>(id, "witlap_rc1_shelf", {}),
    page: (id: string, book_slug: string, page_no: number) =>
      api<{ body: string; total: number }>(id, "read_book_page", {
        book_slug,
        page_no,
      }),
  };
}
export type Connection = Awaited<ReturnType<typeof connect>>;
