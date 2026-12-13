// Network first, cache as the fallback, so an online phone never sees an
// old version and an offline one still opens the plan. A connection that
// hangs (weak signal, a station, Wi-Fi without internet) gets the saved copy
// after a short wait; the network copy still goes into the cache for next time.
const CACHE = "tc-v1";
const WAIT_MS = 3500;
// After one request has waited in vain, the next ones use the saved copy
// at once for a while, so a hanging connection costs one wait, not one per file.
const SLOW_MS = 30000;
let slowUntil = 0;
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
  const key = new Request(url.origin + url.pathname);
  const saved = () => caches.match(key).then((hit) => hit || caches.match(req));
  let stored = Promise.resolve();
  const network = fetch(req).then((res) => {
    if (res && res.ok) {
      slowUntil = 0;
      const copy = res.clone();
      stored = caches.open(CACHE).then((c) => c.put(url.pathname === "/" ? req : key, copy)).catch(() => {});
    }
    return res;
  });
  // Keep the worker alive until the network copy is saved, even when the
  // saved copy already answered.
  event.waitUntil(network.then(() => stored, () => {}));
  event.respondWith(
    new Promise((resolve, reject) => {
      let settled = false;
      const answer = (res) => {
        if (settled || !res) return false;
        settled = true;
        resolve(res);
        return true;
      };
      const timer = setTimeout(
        () =>
          saved()
            .then((hit) => {
              if (answer(hit)) slowUntil = Date.now() + SLOW_MS;
            })
            .catch(() => {}),
        Date.now() < slowUntil ? 0 : WAIT_MS,
      );
      network.then(
        (res) => {
          clearTimeout(timer);
          // A server error: the saved copy is better, if there is one.
          if (!res.ok && res.status >= 500) return saved().then((hit) => answer(hit) || answer(res), () => answer(res));
          answer(res);
        },
        (err) => {
          clearTimeout(timer);
          saved().then(
            (hit) => {
              if (!answer(hit) && !settled) {
                settled = true;
                reject(err);
              }
            },
            () => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            },
          );
        },
      );
    }),
  );
});
