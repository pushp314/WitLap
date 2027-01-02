// Only the immutable application shell may fall back offline. No RPC, Access, lesson,
// user, parameterized, redirect, or dynamic response enters this cache.
const cacheName = "witlap-stage-v5-rc4-3-__REV__";
const urls = [
  "/v5/",
  "/v5/style.css",
  "/v5/entry.js",
  "/v5/app.webmanifest",
  "/mark.svg",
  "/pip.webp",
  "/reader.webp",
  "/winner.webp",
  "/icon-180.png",
  "/icon-192.png",
  "/icon-512.png",
  "/assets/dm-sans-latin-wght-normal-DZLx6dj7.woff2",
  "/assets/plus-jakarta-sans-latin-wght-normal-Bt7XTwU7.woff2",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      try {
        await Promise.all(
          urls.map(async (path) => {
            const r = await fetch(path, {
              cache: "reload",
              redirect: "error",
              credentials: "same-origin",
            });
            if (
              r.status !== 200 ||
              r.type !== "basic" ||
              r.redirected ||
              !!r.headers.get("Content-Type")?.includes("text/html") !==
                (path === "/v5/")
            )
              throw Error("Shell unavailable");
            await cache.put(path, r);
          }),
        );
        await self.skipWaiting();
      } catch (e) {
        await caches.delete(cacheName);
        throw e;
      }
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith("witlap-stage-v5-") && k !== cacheName)
          await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const r = e.request,
    u = new URL(r.url);
  if (
    r.method !== "GET" ||
    r.cache === "no-store" ||
    u.origin !== location.origin ||
    u.search ||
    !urls.includes(u.pathname)
  )
    return;
  e.respondWith(
    (async () => {
      const cached = await caches.match(r, { cacheName });
      if (r.mode === "navigate")
        return fetch(r).catch((err) => {
          if (cached) return cached;
          throw err;
        });
      return cached || fetch(r);
    })(),
  );
});
