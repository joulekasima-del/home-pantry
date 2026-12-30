// Offline support: the app opens instantly from the phone's cache (even with no internet),
// and quietly downloads any newer version in the background for next time.
const CACHE = "pantry-v7";
const SHELL = ["./", "index.html", "app.js", "manifest.json", "icon.svg",
  "fonts/Hollerbrush-Black.woff2", "fonts/Fridgenote-Regular.woff2", "fonts/Jotwell-Regular.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

// Other apps share this web address, so only clear this app's own old caches.
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("pantry-") && k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // GitHub sync and Claude always go to the network

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const fromNetwork = fetch(req)
      .then((res) => { if (res.ok) cache.put(req, res.clone()); return res; })
      .catch(() => null);

    if (cached) { e.waitUntil(fromNetwork); return cached; }
    const res = await fromNetwork;
    if (res) return res;
    // Offline and not cached: opening the app should still show the app.
    if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
    return Response.error();
  })());
});
