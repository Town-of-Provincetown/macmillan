// The offline copy is retired. A browser that installed it checks this file again.
// This version deletes the saved files, removes itself and reloads the open pages.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil((async () => {
  const scope = self.registration.scope;
  for (const name of await caches.keys()) {
    if (name.startsWith("meeting-") && name.includes(scope)) await caches.delete(name);
  }
  await self.registration.unregister();
  for (const page of await self.clients.matchAll({ type: "window" })) page.navigate(page.url);
})()));
