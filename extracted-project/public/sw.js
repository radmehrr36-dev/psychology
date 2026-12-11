/* آریاسازه · Service Worker
 * اصول امنیتی:
 *  - فقط درخواست‌های GET هم‌مبدأ (same-origin) بررسی می‌شوند؛ هیچ درخواست Supabase، Edge Function،
 *    Storage یا سرویس‌دهنده‌ی AI (که همگی cross-origin هستند) دیده یا کش نمی‌شود.
 *  - هیچ پاسخ دارای اطلاعات کاربر، توکن یا داده‌ی حساس کش نمی‌شود.
 *  - صفحه‌ی اصلی اپ (HTML) هرگز کش نمی‌شود (network-first بدون ذخیره) تا نسخه‌ی جدید بلافاصله دریافت شود؛
 *    در حالت آفلاین فقط صفحه‌ی ثابت offline.html نمایش داده می‌شود.
 *  - فقط دارایی‌های ثابت عمومی (تصاویر /images و /icons) با راهبرد stale-while-revalidate کش می‌شوند.
 */
const VERSION = "v1";
const STATIC_CACHE = `aria-static-${VERSION}`;
const PRECACHE = ["/offline.html", "/icons/icon-192.png", "/icons/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)).catch(() => undefined));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("aria-") && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// به‌روزرسانی نسخه فقط با تأیید کاربر در رابط کاربری فعال می‌شود
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (req.headers.has("authorization") || req.headers.has("apikey")) return;

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html").then((r) => r || new Response("آفلاین", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }))));
    return;
  }

  if (/^\/(images|icons)\//.test(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          const network = fetch(req)
            .then((res) => {
              if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
              return res;
            })
            .catch(() => cached);
          return cached || network;
        })
      )
    );
  }
});
