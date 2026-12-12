// Read-only network fallback for a pack explicitly installed by the presenter.
// Only canonical shell navigations can have query parameters (e.g. public views).
const scope = self.registration.scope;
const index = scope + "index.html";
const pointer = scope + "meeting-active";
const metadata = "meeting-meta:" + scope;
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(scope) ||
      request.headers.has("authorization") || request.cache === "no-store") return;
  const url = new URL(request.url);
  const path = url.pathname.slice(new URL(scope).pathname.length);
  const shell = request.mode === "navigate" && (path === "" || path === "index.html");
  if (!shell && (url.search || !/^(assets|data)\//.test(path))) return;
  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request);
      if (response.ok) return response;
    } catch { /* disconnected */ }
    const saved = await caches.match(pointer, { cacheName: metadata });
    if (saved) {
      const { name } = await saved.json();
      const hit = await caches.match(shell ? index : request, { cacheName: name });
      if (hit) return hit;
    }
    return response || Response.error();
  })());
});
