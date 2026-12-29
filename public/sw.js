const CACHE_NAME = 'ultraman-dyna-assets-v1';

const IMMUTABLE_PREFIXES = ['/mediapipe/', '/models/', '/audio/', '/assets/'];

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept service worker script itself
  if (url.pathname.endsWith('/sw.js')) return;

  // Heavy static assets (MediaPipe WASM/model, 3D GLB, voice MP3s, hashed bundles): Cache-First!
  const isImmutable = IMMUTABLE_PREFIXES.some((prefix) => url.pathname.includes(prefix));
  if (isImmutable) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: false });
        if (cached) return cached;
        const resp = await fetch(req);
        if (resp && resp.ok && resp.status === 200) {
          cache.put(req, resp.clone()).catch(() => {});
        }
        return resp;
      })
    );
    return;
  }

  // HTML navigation & manifest: Network-First so new deployments appear right away, with offline cache fallback
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('.webmanifest')) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req))
    );
  }
});
