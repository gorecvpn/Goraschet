// ГораСчёт PWA Service Worker v10:
// 1) При установке прекэширует /offline, /offline.html И все /_next/static/* JS/CSS чанки.
// 2) Немедленная активация (self.skipWaiting + clients.claim) — исправления и обновления приходят сразу.
// 3) AbortController-таймауты (10 с) для навигаций и RSC-запросов: не ложно обрывают мобильную сеть и не зависают в офлайне.
// 4) Network-first кэш HTML всех основных страниц кабинета (PAGES_CACHE) — без интернета показывается полная страница кабинета.
// 5) Background Sync ("goraschet-offline-sync") и Web Push.
// 6) Никогда не кэширует /api/* и не-GET запросы. При выходе кэш страниц очищается (CLEAR_PAGES_CACHE).
const CACHE = "goraschet-pwa-v15";
const PAGES_CACHE = "goraschet-pages-v15";
const BASE_PRECACHE = ["/manifest.webmanifest", "/icon.svg", "/offline.html"];
const NAVIGATE_TIMEOUT_MS = 10000;
const RSC_TIMEOUT_MS = 10000;
const PRECACHE_TIMEOUT_MS = 10000;
const CACHEABLE_PAGES = [
  "/dashboard",
  "/today",
  "/clients",
  "/clients/new",
  "/payments",
  "/payments/new",
  "/contracts",
  "/contracts/new",
  "/debtors",
  "/calculator",
  "/reports",
  "/profit",
  "/investors",
  "/products",
  "/suppliers",
  "/showcase",
  "/cashboxes",
  "/journal",
  "/staff",
  "/salary",
  "/applications",
  "/reminders",
  "/blacklist",
  "/settings",
  "/audit",
  "/export",
  "/about",
];

function isCacheablePage(pathname) {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return CACHEABLE_PAGES.indexOf(clean) !== -1;
}

async function fetchWithTimeout(input, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, Object.assign({}, init || {}, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function cachedPageOrOffline(url) {
  try {
    const pages = await caches.open(PAGES_CACHE);
    const hit = (await pages.match(url.pathname)) || (await pages.match(url.pathname.replace(/\/+$/, "") || "/"));
    if (hit) return hit;
  } catch {
    // ignore cache errors
  }
  const cachedOffline = await caches.match("/offline");
  if (cachedOffline) return cachedOffline;
  const cachedHtml = await caches.match("/offline.html");
  if (cachedHtml) return cachedHtml;
  return new Response("Offline", { status: 503, statusText: "Offline" });
}

async function precacheOfflineShell(cache) {
  await Promise.allSettled(BASE_PRECACHE.map((url) => cache.add(url)));
  try {
    const res = await fetchWithTimeout(
      "/offline",
      { cache: "reload", credentials: "same-origin" },
      PRECACHE_TIMEOUT_MS,
    );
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
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("message", (event) => {
  if (!event.data) return;
  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data.type === "CLEAR_PAGES_CACHE") {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith("goraschet-pages-")).map((key) => caches.delete(key))),
      ),
    );
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE &&
                key !== PAGES_CACHE &&
                (key.startsWith("goraschet-pwa-") || key.startsWith("goraschet-v") || key.startsWith("goraschet-pages-")),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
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

  // Next.js App Router RSC-запросы (клиентские переходы): защита от бесконечного зависания без сети.
  if (req.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) {
    event.respondWith(fetchWithTimeout(req, undefined, RSC_TIMEOUT_MS).catch(() => Response.error()));
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetchWithTimeout(req, undefined, NAVIGATE_TIMEOUT_MS)
        .then((res) => {
          if (res && (res.status === 502 || res.status === 503 || res.status === 504)) {
            return cachedPageOrOffline(url);
          }
          if (res && res.ok && !res.redirected && url.pathname === "/offline") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put("/offline", copy)).catch(() => {});
          }
          // Кэшируем только успешный HTML самой страницы кабинета (не редирект на /login).
          if (
            res &&
            res.ok &&
            !res.redirected &&
            isCacheablePage(url.pathname) &&
            (res.headers.get("content-type") || "").indexOf("text/html") !== -1
          ) {
            const copy = res.clone();
            const key = url.pathname.replace(/\/+$/, "") || url.pathname;
            caches.open(PAGES_CACHE).then((c) => c.put(key, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cachedPageOrOffline(url)),
    );
  }
});
