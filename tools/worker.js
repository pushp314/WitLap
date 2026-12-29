const cacheName = "witlap-__BUILD__",
  shell = /*SHELL*/ [];

// Upgrade cleanly even with another tab open. Keep only the most recent
// previous cache's hashed /assets/* chunks for lazy PDF exports in open tabs.
const previous = async () =>
  (await caches.keys()).filter(
    (n) => /^witlap-[a-f0-9]{16}$/.test(n) && n !== cacheName,
  );

const isCacheable = (res, expectHtml = false) =>
  !!res &&
  res.ok &&
  res.status === 200 &&
  res.type === "basic" &&
  !res.redirected &&
  (!expectHtml ||
    (res.headers.get("content-type") || "")
      .toLowerCase()
      .includes("text/html"));

const isAuthOrDynamic = (url) => {
  const path = url.pathname;
  if (
    path.startsWith("/auth/") ||
    path.startsWith("/rest/") ||
    path.startsWith("/cdn-cgi/")
  )
    return true;
  const q = url.searchParams;
  return (
    q.has("code") ||
    q.has("error") ||
    q.has("error_code") ||
    q.has("sb_flow_id") ||
    q.has("access_token") ||
    q.has("refresh_token")
  );
};

self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      try {
        await Promise.all(
          shell.map(async (path) => {
            // Reject redirects (e.g., Cloudflare Access 302 or /index.html 307)
            // so login pages or redirected responses never poison the cache.
            const res = await fetch(path, {
              cache: "reload",
              redirect: "error",
              credentials: "same-origin",
            });
            if (!isCacheable(res, path === "/")) {
              throw new Error("Uncacheable shell response for " + path);
            }
            await cache.put(path, res);
          }),
        );
      } catch (err) {
        await caches.delete(cacheName);
        throw err;
      }
      await self.skipWaiting();
    })(),
  ),
);

self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      const prev = await previous();
      for (const k of prev.slice(0, -1)) await caches.delete(k);
      // Purge any legacy HTML entries (such as a redirected /index.html from
      // older builds) from the single retained previous cache.
      const kept = prev.at(-1);
      if (kept) {
        const old = await caches.open(kept);
        await Promise.all([old.delete("/index.html"), old.delete("/")]);
      }
      await self.clients.claim();
    })(),
  ),
);

self.addEventListener("fetch", (event) => {
  const r = event.request;
  if (r.method !== "GET" || r.cache === "no-store") return;
  const url = new URL(r.url);
  if (url.origin !== location.origin || isAuthOrDynamic(url)) return;

  // Network-first for all document navigations: preserves Cloudflare Access
  // redirects, auth cookies, HTTP error codes, and browser redirect semantics.
  // Never caches runtime HTML responses; falls back to the verified precached
  // "/" shell only when the network itself is genuinely unreachable.
  if (r.mode === "navigate") {
    event.respondWith(
      fetch(r).catch(async () => {
        if (url.pathname !== "/" && url.pathname !== "/index.html") {
          throw new Error("Network unavailable");
        }
        const cache = await caches.open(cacheName);
        const fallback = await cache.match("/");
        if (isCacheable(fallback, true)) return fallback;
        throw new Error("Offline shell unavailable");
      }),
    );
    return;
  }

  const path = url.pathname;
  if (shell.includes(path)) {
    event.respondWith(
      caches.open(cacheName).then(async (c) => {
        const cached = await c.match(path);
        if (isCacheable(cached, path === "/")) return cached;
        return fetch(r);
      }),
    );
  } else if (path.startsWith("/assets/")) {
    event.respondWith(
      (async () => {
        for (const k of await previous()) {
          const prior = await (await caches.open(k)).match(path);
          if (isCacheable(prior)) return prior;
        }
        return fetch(r);
      })(),
    );
  }
});
