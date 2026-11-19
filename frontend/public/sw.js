const CACHE_NAME = 'mfd-cache-v1';
const STATIC_ASSETS = [
  '/',
  '/dashboard/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/fonts/inter-tight.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // NEVER cache API requests, anything carrying an Authorization header, or non-GET requests
  if (
    req.method !== 'GET' ||
    req.headers.has('Authorization') ||
    req.url.includes('/v1/') ||
    req.url.includes('supabase.co') ||
    req.url.includes(':8000')
  ) {
    return;
  }

  // Cache first for static assets, network fallback
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req))
  );
});
