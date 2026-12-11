const SHELL_CACHE = 'mesa-shell-v8';
const IMAGE_CACHE = 'mesa-product-images-v1';
const APP_SHELL = ['/', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('mesa-shell-') && key !== SHELL_CACHE)
    .map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API data must always reach the PC: never serve stale catalogues or sessions.
  if (url.pathname.startsWith('/api/') || url.pathname === '/vendedor') return;

  const isImage = request.destination === 'image' || /\\.(?:avif|gif|jpe?g|png|webp)$/i.test(url.pathname);
  if (isImage) {
    event.respondWith(caches.open(IMAGE_CACHE).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        await cache.put(request, response.clone());
        const keys = await cache.keys();
        if (keys.length > 150) await Promise.all(keys.slice(0, keys.length - 150).map(key => cache.delete(key)));
      }
      return response;
    }).catch(() => new Response('', { status: 504 })));
    return;
  }

  event.respondWith(fetch(request).then(response => {
    if (response.ok && (request.mode === 'navigate' || /\\.(?:css|js|woff2?)$/i.test(url.pathname))) {
      const copy = response.clone();
      caches.open(SHELL_CACHE).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.match(request).then(cached => cached || caches.match('/'))));
});
