const CACHE_NAME = "steadlane-shell-v42";
const APP_SHELL = [
  "/",
  "/index.html",
  "/privacy",
  "/terms",
  "/src/styles.css?v=28",
  "/src/app.js?v=41",
  "/src/i18n.js",
  "/src/translations.js",
  "/src/i18n-page.js",
  "/src/auth.js?v=32",
  "/src/booking-api.js?v=28",
  "/src/map.js?v=34",
  "/src/travel-time.js?v=32",
  "/src/pricing.js?v=33",
  "/manifest.webmanifest",
  "/assets/steadlane-icon.svg",
];
const SHELL_PATHS = new Set(APP_SHELL.map((path) => new URL(path, self.location.origin).pathname));
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("steadlane-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (url.origin !== self.location.origin) return;

  if (!SHELL_PATHS.has(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        return (await caches.match(request))
          || (await caches.match("/index.html"))
          || caches.match("/");
      }
    })());
    return;
  }

  event.respondWith(
    caches.match(request).then(async (cached) => {
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        await caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }),
  );
});

function safeNotificationUrl(rawUrl) {
  try {
    const target = new URL(typeof rawUrl === "string" && rawUrl ? rawUrl : "/#ride-tracking-section", self.location.origin);
    return target.origin === self.location.origin ? target.href : new URL("/#ride-tracking-section", self.location.origin).href;
  } catch {
    return new URL("/#ride-tracking-section", self.location.origin).href;
  }
}

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      payload = { body: event.data.text() };
    }
  }
  const title = typeof payload.title === "string" && payload.title.trim()
    ? payload.title.trim()
    : "Steadlane ride update";
  const body = typeof payload.body === "string" && payload.body.trim()
    ? payload.body.trim()
    : "Open Steadlane to check your ride status.";
  const tag = typeof payload.tag === "string" && payload.tag.trim()
    ? payload.tag.trim()
    : "steadlane-ride-status";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      renotify: true,
      icon: "/assets/steadlane-icon.svg",
      badge: "/assets/steadlane-icon.svg",
      data: { url: safeNotificationUrl(payload.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = safeNotificationUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windowClients) {
      if (new URL(client.url).origin === self.location.origin && "focus" in client) {
        await client.focus();
        if ("navigate" in client && targetUrl !== client.url) {
          await client.navigate(targetUrl).catch(() => {});
        }
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl);
    }
  })());
});
