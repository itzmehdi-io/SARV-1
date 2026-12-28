/*
 * سرو service worker — app-shell caching only.
 *
 * Only same-origin static assets (the offline page, manifest, icons, hashed
 * bundles, fonts and public images) are cached. HTML navigations are never
 * stored; when the network is down they fall back to /offline.html. API calls,
 * authenticated areas, card-token pages, React Router `.data` requests and any
 * non-GET request are left completely untouched so private data can never end
 * up in a shared cache.
 */

const VERSION = "v1";
const SHELL_CACHE = `sarv-shell-${VERSION}`;
const ASSET_CACHE = `sarv-assets-${VERSION}`;

const PRECACHE_URLS = [
  "/offline.html",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

/** Paths that must never be read from or written to any cache. */
const PRIVATE_PATH = [
  /^\/api(\/|$)/,
  /^\/admin(\/|$)/,
  /^\/me(\/|$)/,
  /^\/pass(\/|$)/,
  /^\/apply(\/|$)/,
  /^\/log(\/|$)/,
  /^\/login(\/|$)/,
  /^\/register(\/|$)/,
  /^\/logout(\/|$)/,
  /^\/support(\/|$)/,
];

function isPrivatePath(pathname) {
  if (pathname.endsWith(".data")) return true;
  return PRIVATE_PATH.some((pattern) => pattern.test(pathname));
}

function isCacheableAsset(request, url) {
  if (request.method !== "GET") return false;
  if (url.origin !== self.location.origin) return false;
  if (isPrivatePath(url.pathname)) return false;
  if (url.pathname === "/sw.js" || url.pathname === "/offline.html") {
    return false;
  }
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/brand/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/theme-init.js" ||
    url.pathname === "/favicon.svg"
  ) {
    return true;
  }
  return (
    request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "font" ||
    request.destination === "image" ||
    request.destination === "manifest"
  );
}

function offlineResponse() {
  return caches.match("/offline.html").then(
    (cached) =>
      cached ||
      new Response(
        "<!doctype html><html lang=\"fa\" dir=\"rtl\"><meta charset=\"utf-8\"><title>آفلاین</title><body style=\"font-family:sans-serif;padding:2rem;text-align:center\"><h1>اتصال اینترنت برقرار نیست</h1><p>لطفاً اتصال خود را بررسی کرده و دوباره تلاش کنید.</p><p><a href=\"/\">تلاش دوباره</a></p></body></html>",
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
      ),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([SHELL_CACHE, ASSET_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith("sarv-shell-") ||
                  key.startsWith("sarv-assets-")) &&
                !keep.has(key),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // HTML navigations: always network-first and never cached (not even for
  // private pages). Only a failed network request falls back to the generic
  // precached offline page, so no page HTML is ever stored on the device.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => offlineResponse()));
    return;
  }

  if (isPrivatePath(url.pathname)) return;
  if (!isCacheableAsset(request, url)) return;

  // Hashed build output never changes under the same URL: cache-first.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok && response.type === "basic") {
            const copy = response.clone();
            void caches
              .open(ASSET_CACHE)
              .then((cache) => cache.put(request, copy))
              .catch(() => {});
          }
          return response;
        });
      }),
    );
    return;
  }

  // Other shell/static files: network-first so updates show up, with the
  // cached copy as the offline fallback.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          void caches
            .open(ASSET_CACHE)
            .then((cache) => cache.put(request, copy))
            .catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request)
          .then((cached) => cached || Response.error()),
      ),
  );
});
