// Network first, cache as the fallback, so an online phone never sees an
// old version and an offline one still opens the plan.
const CACHE = "tc-v1";
// Cached on the first visit, so the page opens offline even if it was only
// opened once with a connection.
const CORE = ["./", "app.js", "style.css", "manifest.webmanifest", "icon-180.png", "icon-192.png", "data.enc"];
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(
        CORE.map((path) => {
          const url = new URL(path, self.registration.scope);
          return fetch(new Request(url.href, { cache: "reload" }))
            .then((res) => (res && res.ok ? c.put(new Request(url.origin + url.pathname), res) : null))
            .catch(() => null);
        }),
      ),
    ),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(url.pathname === "/" ? req : new Request(url.origin + url.pathname), copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(new Request(url.origin + url.pathname)).then((hit) => hit || caches.match(req))),
  );
});
