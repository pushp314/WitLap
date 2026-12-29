import { createClient, type SupportedStorage } from "@supabase/supabase-js";
import type { Player } from "./progress.ts";

export type Row = { revision: string; saved_at: string; payload: Player };
export type OAuthIntent = "account" | "interest" | "books";
export type OAuthCallbackResult =
  | { status: "none" }
  | { status: "signed_in"; intent: OAuthIntent }
  | { status: "cancelled"; intent: OAuthIntent; message: string }
  | { status: "error"; intent: OAuthIntent; message: string };
export type AuthInitResult = OAuthCallbackResult | { status: "restored" };

export class SyncError extends Error {}

export const AUTH_STORAGE_KEY = "witlap-auth";
const PENDING_KEY = "witlap:oauth:pending";
const PENDING_TTL_MS = 10 * 60 * 1000;
const REFRESH_BUFFER_MS = 60 * 1000;
const VALID_INTENTS: readonly OAuthIntent[] = ["account", "interest", "books"];

type PendingFlow = { intent: OAuthIntent; ageConfirmed: true; startedAt: number };
type SimpleStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type MinimalSession = {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  user?: { id?: string; email?: string | null } | null;
} | null;

export type OAuthClient = {
  signInWithOAuth: (params: {
    provider: "google";
    options: {
      redirectTo: string;
      skipBrowserRedirect: true;
      queryParams?: Record<string, string>;
    };
  }) => Promise<{ data: { url?: string | null } | null; error: unknown }>;
  exchangeCodeForSession: (
    authCode: string,
    options?: { flowId?: string },
  ) => Promise<{ data: { session?: MinimalSession } | null; error: unknown }>;
  getSession?: () => Promise<{
    data: { session?: MinimalSession } | null;
    error: unknown;
  }>;
  refreshSession?: () => Promise<{
    data: { session?: MinimalSession } | null;
    error: unknown;
  }>;
  signOut: (options?: {
    scope?: "local" | "global" | "others";
  }) => Promise<unknown>;
  onAuthStateChange?: (
    callback: (event: string, session: MinimalSession) => void,
  ) => unknown;
};

/**
 * Storage adapter for @supabase/supabase-js PKCE auth:
 * - Temporary PKCE verifier keys (`*-code-verifier`) stay in sessionStorage
 *   (per-tab, deleted immediately after callback/cancel/error/logout).
 * - Session keys (`witlap-auth`) persist in localStorage so authenticated
 *   sessions survive normal reloads, new tabs, and browser restarts, with a
 *   safe in-memory fallback when browser storage is unavailable.
 */
export function createAuthStorage(
  tempStorage: SimpleStorage | undefined =
    typeof sessionStorage !== "undefined" ? sessionStorage : undefined,
  sessionStorageArea: SimpleStorage | undefined =
    typeof window !== "undefined" && typeof localStorage !== "undefined"
      ? localStorage
      : undefined,
) {
  const memory = new Map<string, string>();
  const trackedVerifierKeys = new Set<string>();
  const isVerifierKey = (key: string) => key.endsWith("-code-verifier");

  const adapter: SupportedStorage & {
    hasVerifier: (storageKey: string, flowId?: string) => boolean;
    clearVerifiers: (storageKey: string) => void;
    clearSession: (storageKey: string) => void;
    clearMemory: () => void;
  } = {
    getItem(key: string) {
      if (isVerifierKey(key)) {
        try {
          return tempStorage?.getItem(key) ?? null;
        } catch {
          return null;
        }
      }
      if (sessionStorageArea) {
        try {
          const val = sessionStorageArea.getItem(key);
          if (val !== null) return val;
        } catch {
          /* fall back to memory */
        }
      }
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (isVerifierKey(key)) {
        trackedVerifierKeys.add(key);
        try {
          tempStorage?.setItem(key, value);
        } catch {
          /* ignore storage restrictions */
        }
        return;
      }
      memory.set(key, value);
      if (sessionStorageArea) {
        try {
          sessionStorageArea.setItem(key, value);
        } catch {
          /* keep in memory if storage is blocked or full */
        }
      }
    },
    removeItem(key: string) {
      if (isVerifierKey(key)) {
        trackedVerifierKeys.delete(key);
        try {
          tempStorage?.removeItem(key);
        } catch {
          /* ignore storage restrictions */
        }
        return;
      }
      memory.delete(key);
      if (sessionStorageArea) {
        try {
          sessionStorageArea.removeItem(key);
        } catch {
          /* ignore storage restrictions */
        }
      }
    },
    hasVerifier(storageKey: string, flowId?: string) {
      try {
        if (!tempStorage) return false;
        if (
          flowId &&
          tempStorage.getItem(`${storageKey}-flow-${flowId}-code-verifier`)
        ) {
          return true;
        }
        return !!tempStorage.getItem(`${storageKey}-code-verifier`);
      } catch {
        return false;
      }
    },
    clearVerifiers(storageKey: string) {
      for (const key of [...trackedVerifierKeys]) {
        trackedVerifierKeys.delete(key);
        try {
          tempStorage?.removeItem(key);
        } catch {
          /* ignore */
        }
      }
      try {
        if (!tempStorage) return;
        if ("length" in tempStorage && "key" in tempStorage) {
          const full = tempStorage as Storage;
          const stale: string[] = [];
          for (let i = 0; i < full.length; i++) {
            const k = full.key(i);
            if (k && k.startsWith(storageKey) && isVerifierKey(k))
              stale.push(k);
          }
          for (const k of stale) full.removeItem(k);
        } else {
          tempStorage.removeItem(`${storageKey}-code-verifier`);
          tempStorage.removeItem(`${storageKey}-flows-code-verifier`);
        }
      } catch {
        /* ignore */
      }
    },
    clearSession(storageKey: string) {
      memory.delete(storageKey);
      if (sessionStorageArea) {
        try {
          sessionStorageArea.removeItem(storageKey);
        } catch {
          /* ignore */
        }
      }
    },
    clearMemory() {
      memory.clear();
    },
  };
  return adapter;
}

function safeOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return parsed.origin;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function readPending(
  storage: SimpleStorage | undefined,
  now: number,
): PendingFlow | null {
  try {
    const raw = storage?.getItem(PENDING_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<PendingFlow>;
    if (
      !data ||
      data.ageConfirmed !== true ||
      !VALID_INTENTS.includes(data.intent as OAuthIntent) ||
      typeof data.startedAt !== "number" ||
      now < data.startedAt ||
      now - data.startedAt > PENDING_TTL_MS
    ) {
      return null;
    }
    return {
      intent: data.intent as OAuthIntent,
      ageConfirmed: true,
      startedAt: data.startedAt,
    };
  } catch {
    return null;
  }
}

function clearPending(storage: SimpleStorage | undefined) {
  try {
    storage?.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

function hasAuthParams(parsed: URL): boolean {
  const hash = parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash;
  const hashParams = new URLSearchParams(hash.includes("=") ? hash : "");
  const check = (params: URLSearchParams) =>
    params.has("code") ||
    params.has("error") ||
    params.has("error_code") ||
    params.has("error_description") ||
    params.has("access_token") ||
    params.has("refresh_token");
  return check(parsed.searchParams) || check(hashParams);
}

function safeFlowId(raw: string | null): string | undefined {
  if (!raw) return undefined;
  return /^[a-zA-Z0-9_-]{1,64}$/.test(raw) ? raw : undefined;
}

function isRetryableAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; status?: number; message?: string };
  if (e.name === "AuthRetryableFetchError") return true;
  if (typeof e.status === "number" && (e.status === 0 || e.status >= 500))
    return true;
  return /failed to fetch|network|timeout/i.test(e.message || "");
}

function isExpiredOrExpiring(session: MinimalSession, nowMs: number): boolean {
  if (!session?.expires_at) return false;
  return nowMs >= session.expires_at * 1000 - REFRESH_BUFFER_MS;
}

export type BackupApiOptions = {
  storage?: ReturnType<typeof createAuthStorage>;
  pendingStorage?: SimpleStorage;
  authClient?: OAuthClient;
  navigate?: (target: string) => void;
  replaceUrl?: (cleanUrl: string) => void;
  now?: () => number;
  listenStorage?: boolean;
};

export function backupApi(
  origin: string,
  key: string,
  send: typeof fetch = fetch,
  options: BackupApiOptions = {},
) {
  const url = origin.replace(/\/$/, "");
  const enabled =
    /^https:\/\/[a-z0-9.-]+$/i.test(url) &&
    /^sb_publishable_[a-zA-Z0-9_-]+$/.test(key);
  const storage = options.storage ?? createAuthStorage();
  const pendingStorage =
    options.pendingStorage ??
    (typeof sessionStorage !== "undefined" ? sessionStorage : undefined);
  const now = options.now ?? (() => Date.now());
  const navigate =
    options.navigate ?? ((target: string) => window.location.assign(target));
  const replaceUrl =
    options.replaceUrl ??
    ((clean: string) => {
      try {
        history.replaceState(null, "", clean);
      } catch {
        /* ignore restricted history */
      }
    });

  const safeFetch: typeof fetch = (input, init) =>
    send(input, {
      ...init,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });

  const authClient: OAuthClient | undefined = options.authClient
    ? options.authClient
    : enabled
      ? createClient(url, key, {
          auth: {
            flowType: "pkce",
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
            storageKey: AUTH_STORAGE_KEY,
            storage,
            debug: false,
          },
          global: {
            fetch: safeFetch,
          },
        }).auth
      : undefined;

  let jwt = "",
    address = "",
    userId = "",
    expiresAt: number | undefined,
    ready = !enabled,
    initPromise: Promise<AuthInitResult> | undefined,
    refreshPromise: Promise<boolean> | undefined;

  const listeners = new Set<() => void>();
  function emit() {
    for (const fn of listeners) {
      try {
        fn();
      } catch {
        /* ignore subscriber error */
      }
    }
  }

  function applySession(session: MinimalSession) {
    if (session?.access_token) {
      jwt = session.access_token;
      address = session.user?.email || "";
      userId = session.user?.id || "";
      expiresAt =
        typeof session.expires_at === "number" ? session.expires_at : undefined;
    } else {
      jwt = "";
      address = "";
      userId = "";
      expiresAt = undefined;
    }
  }

  function clearLocalAuth() {
    applySession(null);
    storage.clearSession(AUTH_STORAGE_KEY);
    storage.clearMemory();
    storage.clearVerifiers(AUTH_STORAGE_KEY);
    clearPending(pendingStorage);
  }

  function syncFromStorage() {
    try {
      const raw = storage.getItem(AUTH_STORAGE_KEY);
      if (typeof raw !== "string" || !raw) {
        applySession(null);
        emit();
        return;
      }
      const parsed = JSON.parse(raw) as MinimalSession;
      if (parsed?.access_token) applySession(parsed);
      else applySession(null);
      emit();
    } catch {
      applySession(null);
      emit();
    }
  }

  authClient?.onAuthStateChange?.((event, session) => {
    if (event === "SIGNED_OUT") {
      applySession(null);
      emit();
      return;
    }
    if (event === "INITIAL_SESSION" && !session?.access_token) {
      // Do not clobber an in-flight OAuth callback exchange.
      return;
    }
    if (session?.access_token) {
      applySession(session);
      emit();
    }
  });

  if (
    options.listenStorage !== false &&
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function"
  ) {
    window.addEventListener("storage", (e) => {
      if (e.key === AUTH_STORAGE_KEY || e.key === null) {
        syncFromStorage();
      }
    });
  }

  async function tryRefreshSession(): Promise<boolean> {
    if (!authClient?.refreshSession) return false;
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      try {
        const res = await authClient.refreshSession!();
        const session = res?.data?.session;
        if (session?.access_token) {
          applySession(session);
          emit();
          return true;
        }
        if (res?.error && isRetryableAuthError(res.error)) {
          return false;
        }
        clearLocalAuth();
        emit();
        return false;
      } catch (err) {
        if (isRetryableAuthError(err)) return false;
        clearLocalAuth();
        emit();
        return false;
      } finally {
        refreshPromise = undefined;
      }
    })();
    return refreshPromise;
  }

  async function call(
    path: string,
    method: string,
    body?: object,
    retried = false,
  ): Promise<any> {
    if (!enabled || !jwt)
      throw new SyncError("Sign in with Google to manage your backup.");
    // Proactively refresh an expired/soon-expiring access token before calling API.
    if (
      !retried &&
      expiresAt !== undefined &&
      now() >= expiresAt * 1000 - REFRESH_BUFFER_MS
    ) {
      await tryRefreshSession();
      if (!jwt) throw new SyncError("Please sign in again.");
    }
    const response = await safeFetch(url + path, {
      method,
      headers: {
        apikey: key,
        Authorization: "Bearer " + jwt,
        "Content-Type": "application/json",
        ...(path.startsWith("/rest")
          ? { Prefer: "return=representation" }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(18000),
    });
    if (response.status === 401 && !retried) {
      const refreshed = await tryRefreshSession();
      if (refreshed && jwt) return call(path, method, body, true);
    }
    if (response.status === 401 || response.status === 403) {
      if (response.status === 401) {
        clearLocalAuth();
        void authClient?.signOut({ scope: "local" }).catch(() => {});
        emit();
      }
      throw new SyncError(
        response.status === 401
          ? "Please sign in again."
          : "Access denied for this request.",
      );
    }
    if (response.status === 429)
      throw new SyncError(
        "Too many attempts. Please wait before trying again.",
      );
    if (response.status === 409)
      throw new SyncError(
        "A copy already exists. Refresh to see the latest version.",
      );
    if (!response.ok)
      throw new SyncError(
        "Could not update Supabase. Check the connection and database setup.",
      );
    const result = await response.text();
    return result ? JSON.parse(result) : null;
  }

  const path = "/rest/v1/lap_backups";
  function prev(rev: string) {
    if (!/^[a-f0-9-]{36}$/i.test(rev))
      throw new SyncError("Invalid revision. Refresh and try again.");
    return "?revision=eq." + rev;
  }
  async function one(rows: Row[]) {
    if (!Array.isArray(rows) || rows.length !== 1)
      throw new SyncError(
        "Your backup changed on another device. Refresh before continuing.",
      );
    return rows[0];
  }

  async function handleOAuthCallbackImpl(
    currentHref: string = typeof location !== "undefined" ? location.href : "",
  ): Promise<OAuthCallbackResult> {
    if (!enabled || !authClient || !currentHref) return { status: "none" };
    let parsed: URL;
    try {
      parsed = new URL(currentHref);
    } catch {
      return { status: "none" };
    }
    if (!hasAuthParams(parsed)) return { status: "none" };

    const pending = readPending(pendingStorage, now());
    const intent: OAuthIntent = pending?.intent ?? "account";
    clearPending(pendingStorage);

    const cleanHash =
      intent === "books" ? "#books" : intent === "interest" ? "#plans" : "";
    replaceUrl(parsed.pathname + cleanHash);

    const hash = parsed.hash.startsWith("#")
      ? parsed.hash.slice(1)
      : parsed.hash;
    const hashParams = new URLSearchParams(hash.includes("=") ? hash : "");
    if (
      hashParams.has("access_token") ||
      hashParams.has("refresh_token") ||
      parsed.searchParams.has("access_token") ||
      parsed.searchParams.has("refresh_token")
    ) {
      storage.clearVerifiers(AUTH_STORAGE_KEY);
      return {
        status: "error",
        intent,
        message: "Sign-in response could not be verified. Please try again.",
      };
    }

    const errorParam =
      parsed.searchParams.get("error") ||
      parsed.searchParams.get("error_code") ||
      hashParams.get("error") ||
      hashParams.get("error_code");
    if (errorParam) {
      storage.clearVerifiers(AUTH_STORAGE_KEY);
      if (errorParam === "access_denied") {
        return {
          status: "cancelled",
          intent,
          message:
            "Google sign-in was cancelled. Your local progress is unchanged.",
        };
      }
      return {
        status: "error",
        intent,
        message: "Couldn’t complete Google sign-in. Please try again.",
      };
    }

    const code = parsed.searchParams.get("code");
    const flowId = safeFlowId(parsed.searchParams.get("sb_flow_id"));
    if (!code || !pending || !storage.hasVerifier(AUTH_STORAGE_KEY, flowId)) {
      storage.clearVerifiers(AUTH_STORAGE_KEY);
      return {
        status: "error",
        intent,
        message:
          "This sign-in link has expired or could not be verified. Please try again.",
      };
    }

    try {
      const res = await authClient.exchangeCodeForSession(
        code,
        flowId ? { flowId } : undefined,
      );
      if (res?.error || !res?.data?.session?.access_token) {
        clearLocalAuth();
        return {
          status: "error",
          intent,
          message: "Couldn’t complete Google sign-in. Please try again.",
        };
      }
      applySession(res.data.session);
      emit();
      return { status: "signed_in", intent };
    } catch {
      clearLocalAuth();
      return {
        status: "error",
        intent,
        message: "Couldn’t complete Google sign-in. Please try again.",
      };
    } finally {
      storage.clearVerifiers(AUTH_STORAGE_KEY);
    }
  }

  async function restoreSessionImpl(): Promise<boolean> {
    if (!enabled || !authClient?.getSession) return false;
    try {
      const res = await authClient.getSession();
      const session = res?.data?.session;
      if (!session?.access_token) {
        applySession(null);
        return false;
      }
      applySession(session);
      if (isExpiredOrExpiring(session, now()) && authClient.refreshSession) {
        await tryRefreshSession();
      }
      return !!jwt;
    } catch (err) {
      if (!isRetryableAuthError(err)) applySession(null);
      return false;
    }
  }

  return {
    enabled,
    get ready() {
      return ready;
    },
    get address() {
      return address;
    },
    get userId() {
      return userId;
    },
    get signedIn() {
      return !!jwt;
    },
    onChange(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    initializeAuth(
      currentHref: string = typeof location !== "undefined"
        ? location.href
        : "",
    ): Promise<AuthInitResult> {
      if (initPromise) return initPromise;
      initPromise = (async () => {
        try {
          if (!enabled || !authClient) return { status: "none" as const };
          const cb = await handleOAuthCallbackImpl(currentHref);
          if (cb.status !== "none") return cb;
          const restored = await restoreSessionImpl();
          return restored
            ? ({ status: "restored" } as const)
            : ({ status: "none" } as const);
        } finally {
          ready = true;
          emit();
        }
      })();
      return initPromise;
    },
    handleOAuthCallback: handleOAuthCallbackImpl,
    restoreSession: restoreSessionImpl,
    async signInWithGoogle(
      intent: OAuthIntent = "account",
      ageConfirmed = false,
      currentOrigin: string = typeof location !== "undefined"
        ? location.origin
        : "",
    ) {
      if (!enabled || !authClient)
        throw new SyncError("Google sign-in is not configured in this build.");
      if (!ageConfirmed)
        throw new SyncError("Confirm that you are 18 or older to continue.");
      const redirectOrigin = safeOrigin(currentOrigin);
      if (!redirectOrigin)
        throw new SyncError("Google sign-in requires HTTPS or localhost.");
      storage.clearVerifiers(AUTH_STORAGE_KEY);
      const pending: PendingFlow = {
        intent,
        ageConfirmed: true,
        startedAt: now(),
      };
      try {
        pendingStorage?.setItem(PENDING_KEY, JSON.stringify(pending));
      } catch {
        throw new SyncError(
          "Enable browser session storage to sign in with Google.",
        );
      }
      try {
        const res = await authClient.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: redirectOrigin + "/",
            skipBrowserRedirect: true,
            queryParams: { prompt: "select_account" },
          },
        });
        const target = res?.data?.url;
        if (res?.error || !target)
          throw new SyncError("Could not start Google sign-in.");
        const parsedTarget = new URL(target);
        if (
          parsedTarget.protocol !== "https:" ||
          parsedTarget.origin !== new URL(url).origin
        ) {
          throw new SyncError("Unexpected sign-in destination.");
        }
        navigate(parsedTarget.toString());
      } catch (err) {
        clearPending(pendingStorage);
        storage.clearVerifiers(AUTH_STORAGE_KEY);
        if (err instanceof SyncError) throw err;
        throw new SyncError("Could not start Google sign-in. Try again.");
      }
    },
    async readPage(slug: string, page: number) {
      if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 5000 ||
        !/^[a-z0-9-]{1,96}$/.test(slug)
      )
        throw new SyncError("Invalid book or page.");
      const data = await call("/rest/v1/rpc/read_book_page", "POST", {
        book_slug: slug,
        page_no: page,
      });
      if (!data) return null;
      if (
        typeof data.body !== "string" ||
        Array.from(data.body).length > 12000 ||
        !Number.isSafeInteger(data.total) ||
        data.total < page ||
        data.total > 5000
      )
        throw new SyncError("Page is unavailable.");
      return { body: data.body, total: data.total as number };
    },
    async logout() {
      try {
        await authClient?.signOut({ scope: "local" });
      } finally {
        clearLocalAuth();
        emit();
      }
    },
    async get() {
      const rows: Row[] = await call(
        path + "?select=revision,saved_at,payload&limit=1",
        "GET",
      );
      return rows[0];
    },
    async save(payload: Player, rev?: string) {
      return one(
        await call(path + (rev ? prev(rev) : ""), rev ? "PATCH" : "POST", {
          payload,
        }),
      );
    },
    async remove(rev: string) {
      return one(await call(path + prev(rev), "DELETE"));
    },
    async interested() {
      return (
        (await call("/rest/v1/plus_interest?select=monthly_inr&limit=1", "GET"))
          .length > 0
      );
    },
    async signal(on: boolean) {
      await call(
        "/rest/v1/plus_interest" + (on ? "" : "?monthly_inr=eq.149"),
        on ? "POST" : "DELETE",
        on ? { monthly_inr: 149 } : undefined,
      );
    },
  };
}
