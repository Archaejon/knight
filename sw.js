// Knight of the Torah — offline support.
// The app shell and its hashed assets are cached; pages fall back to the cached shell when offline.
// Sefaria texts and fonts are kept after first use, so what you have studied stays readable offline.
//
// VERSION holds fc32d9098a, which vite.config.ts replaces with a hash of the built files: every
// release gets its own cache name, so a new build can never be served out of an old cache.

const VERSION = 'knight-fc32d9098a';
// Fonts and Sefaria responses outlive a release, so they live in their own caches, newest kept.
const FONTS = 'knight-fonts';
const SEFARIA = 'knight-sefaria';
const RUNTIME_LIMIT = 200;
// Paths are relative to the service worker, so the app works at the site root or under a sub-path.
const BASE = new URL('./', self.location).pathname;
const SHELL = ['./', './manifest.webmanifest', './icons/emblem.svg', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('knight-') && k !== VERSION && k !== FONTS && k !== SEFARIA)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// Store a response, keeping at most `limit` entries in that cache (the oldest are dropped first).
async function store(cache, request, res, limit = 0) {
  await cache.put(request, res.clone());
  if (!limit) return;
  const keys = await cache.keys();
  if (keys.length <= limit) return;
  await Promise.all(keys.slice(0, keys.length - limit).map((key) => cache.delete(key)));
}

async function networkFirst(request, fallbackKey, cacheName = VERSION, limit = 0) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) await store(cache, fallbackKey ?? request, res, limit);
    return res;
  } catch {
    const hit = await cache.match(fallbackKey ?? request);
    if (hit) return hit;
    throw new Error('offline');
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') await store(cache, request, res);
  return res;
}

async function staleWhileRevalidate(request, cacheName = VERSION, limit = 0) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then(async (res) => {
      if (res.ok || res.type === 'opaque') await store(cache, request, res, limit);
      return res;
    })
    .catch(() => hit);
  return hit ?? fresh;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate') { event.respondWith(networkFirst(req, BASE)); return; }
  if (url.origin === self.location.origin && url.pathname.startsWith(`${BASE}assets/`)) { event.respondWith(cacheFirst(req)); return; }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { event.respondWith(staleWhileRevalidate(req, FONTS, RUNTIME_LIMIT)); return; }
  if (url.hostname === 'www.sefaria.org' && url.pathname.startsWith('/api/')) { event.respondWith(networkFirst(req, undefined, SEFARIA, RUNTIME_LIMIT)); return; }
  if (url.origin === self.location.origin) event.respondWith(staleWhileRevalidate(req));
});
