import type { Player } from "./progress.ts";
export type Row = { revision: string; saved_at: string; payload: Player };
export class SyncError extends Error {}
export function backupApi(
  origin: string,
  key: string,
  send: typeof fetch = fetch,
) {
  const url = origin.replace(/\/$/, "");
  const enabled =
    /^https:\/\/[a-z0-9.-]+$/i.test(url) &&
    /^sb_publishable_[a-zA-Z0-9_-]+$/.test(key);
  let jwt = "",
    address = "";
  async function call(
    path: string,
    method: string,
    body?: object,
    auth = true,
  ) {
    if (!enabled || (auth && !jwt))
      throw new SyncError("Sign in to manage your backup.");
    const response = await send(url + path, {
      method,
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: {
        apikey: key,
        ...(auth ? { Authorization: "Bearer " + jwt } : {}),
        "Content-Type": "application/json",
        ...(path.startsWith("/rest")
          ? { Prefer: "return=representation" }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(18000),
    });
    if (response.status === 401 || response.status === 403) {
      if (auth) {
        jwt = "";
        address = "";
      }
      throw new SyncError(
        auth ? "Please sign in again." : "Check the email code and try again.",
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
        auth
          ? "Could not update Supabase. Check the connection and database setup."
          : "Check your email and code, or request a new one later.",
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
  return {
    enabled,
    get address() {
      return address;
    },
    get signedIn() {
      return !!jwt;
    },
    request: (email: string) =>
      call("/auth/v1/otp", "POST", { email, create_user: true }, false),
    async login(email: string, token: string) {
      const res = await call(
        "/auth/v1/verify",
        "POST",
        { email, token, type: "email" },
        false,
      );
      if (!res?.access_token)
        throw new SyncError("A new email code is required.");
      jwt = res.access_token;
      address = email;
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
        await call("/auth/v1/logout?scope=local", "POST");
      } finally {
        jwt = "";
        address = "";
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
