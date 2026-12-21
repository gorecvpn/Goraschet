// ГораСчёт PWA Service Worker v3:
// 1) При установке прекэширует /offline И все его /_next/static/* JS/CSS чанки (работает в авиарежиме с 1-го запуска).
// 2) Поддерживает Background Sync ("goraschet-offline-sync") для досылки очереди оплат.
// 3) Поддерживает Web Push (Android Chrome + iOS 16.4+ PWA) и клики по уведомлениям.
// 4) Плавное самообновление: при наличии активного SW ждёт команды SKIP_WAITING от UI.
// 5) Никогда не кэширует /api/* и не-GET запросы.
const CACHE = "goraschet-pwa-v4";
const BASE_PRECACHE = ["/manifest.webmanifest", "/icon.svg"];

async function precacheOfflineShell(cache) {
  await Promise.allSettled(BASE_PRECACHE.map((url) => cache.add(url)));
  try {
    const res = await fetch("/offline", { cache: "reload", credentials: "same-origin" });
    if (!res || !res.ok) return;
    await cache.put("/offline", res.clone());
    const html = await res.text();
    const assets = Array.from(new Set(html.match(/\/_next\/static\/[^"'\s<>)]+/g) || []));
    await Promise.allSettled(
      assets.map(async (assetUrl) => {
        const hit = await cache.match(assetUrl);
        if (!hit) await cache.add(assetUrl);
      }),
    );
  } catch {
    // если сеть пропала во время установки — попробуем при следующей навигации
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => precacheOfflineShell(cache))
      .then(() => {
        // При самой первой установке активируемся сразу; при обновлении ждём кнопку «Обновить»
        if (!self.registration.active) {
          return self.skipWaiting();
        }
      }),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE && (key.startsWith("goraschet-pwa-") || key.startsWith("goraschet-v")))
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("sync", (event) => {
  if (event.tag === "goraschet-offline-sync") {
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: "GORASCHET_SYNC_NOW" });
        }
      }),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = {
    title: "ГораСчёт",
    body: "Новое напоминание по оплатам",
    url: "/dashboard",
    tag: "goraschet-general",
    badge: 1,
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        data = {
          title: typeof parsed.title === "string" && parsed.title ? parsed.title : data.title,
          body: typeof parsed.body === "string" ? parsed.body : data.body,
          url: typeof parsed.url === "string" && parsed.url ? parsed.url : data.url,
          tag: typeof parsed.tag === "string" && parsed.tag ? parsed.tag : data.tag,
          badge: typeof parsed.badge === "number" && parsed.badge >= 0 ? Math.floor(parsed.badge) : 1,
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text) data.body = text;
      } catch {
        // fallback to default body
      }
    }
  }
  event.waitUntil(
    Promise.allSettled([
      self.registration.showNotification(data.title, {
        body: data.body,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: data.url },
        tag: data.tag,
        renotify: true,
      }),
      self.navigator && typeof self.navigator.setAppBadge === "function"
        ? self.navigator.setAppBadge(data.badge > 0 ? data.badge : 1)
        : Promise.resolve(),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl =
    (event.notification.data && typeof event.notification.data.url === "string" && event.notification.data.url) ||
    "/dashboard";
  const targetUrl = rawUrl.startsWith("/") ? rawUrl : "/dashboard";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      const targetHref = new URL(targetUrl, self.location.origin).href;
      for (const client of windowClients) {
        if ("focus" in client) {
          if ("navigate" in client && client.url !== targetHref) {
            return client.navigate(targetUrl).then(() => client.focus()).catch(() => client.focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && url.pathname === "/offline") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put("/offline", copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match("/offline").then((cached) => cached || caches.match("/offline.html")),
        ),
    );
  }
});
