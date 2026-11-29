// Retire the former Home OS offline shell for existing installations.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      await caches.delete("homeos-v1");
      await self.registration.unregister();
      await self.clients.claim();
    })(),
  ),
);
