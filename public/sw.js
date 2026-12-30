const APP_CACHE = 'ultraman-dyna-app-v4';
const MODEL_CACHE = 'ultraman-dyna-models-v3';
const ROOT = self.registration.scope;

// Vite's hashed entry files load before the first worker takes control. Cache them
// together with the lazy TF.js chunk before publishing the corresponding HTML.
async function cacheShell(cache, response) {
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Invalid startup page');
  }
  const html = await response.clone().text();
  const assets = Array.from(html.matchAll(/(?:src|href)="(\.\/assets\/[^"?]+\.(?:css|js))"/g),
    ([, path]) => new URL(path, ROOT).href);
  if (!assets.length) return; // Vite development server
  const store = async (url) => {
    const hit = await cache.match(url);
    if (hit) return hit;
    const res = await fetch(url, { cache: 'force-cache' });
    if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
      throw new Error(`Missing startup asset: ${url}`);
    }
    await cache.put(url, res.clone());
    return res;
  };
  await Promise.all(assets.map(async (url) => {
    const res = await store(url);
    if (!url.includes('/assets/index-') || !url.endsWith('.js')) return;
    const js = await res.text();
    const chunks = new Set(Array.from(js.matchAll(/import\(["'](\.\/tfjs-[^"']+\.js)["']\)/g),
      ([, path]) => new URL(path, url).href));
    if (!chunks.size) throw new Error('Missing TF.js startup chunk');
    await Promise.all([...chunks].map(store));
  }));
  await store(new URL('manifest.webmanifest', ROOT).href);
  await cache.put(ROOT, response);
}

async function installShell() {
  const cache = await caches.open(APP_CACHE);
  await cacheShell(cache, await fetch(ROOT, { cache: 'no-cache' }));
  await self.skipWaiting();
}

self.addEventListener('install', (event) => event.waitUntil(installShell()));

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Preserve already downloaded v3 assets across the cache split.
    const old = 'ultraman-dyna-assets-v3';
    if (keys.includes(old)) {
      const legacy = await caches.open(old);
      const models = await caches.open(MODEL_CACHE);
      for (const req of await legacy.keys()) {
        if (!isModel(new URL(req.url)) || await models.match(req)) continue;
        const hit = await legacy.match(req);
        if (hit?.ok) await models.put(req, hit).catch(() => {});
      }
    }
    await Promise.all(keys.filter((key) => key !== APP_CACHE && key !== MODEL_CACHE &&
      /^ultraman-dyna-(assets|app)-v\d+$/.test(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isModel(url) {
  return /\/(models|audio|images)\//.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !url.href.startsWith(ROOT) || req.headers.has('range')) return;
  const path = url.pathname.slice(new URL(ROOT).pathname.length);
  if (path === '' || path === 'index.html') {
    const cachePromise = caches.open(APP_CACHE);
    const cachedPair = cachePromise
      .then((c) => c.match(ROOT))
      .then((hit) => (hit ? { response: hit, copy: hit.clone() } : { response: null, copy: null }))
      .catch(() => ({ response: null, copy: null }));
    const network = fetch(req, { cache: 'no-cache' });
    const update = network.then((res) => res.clone());
    event.respondWith(cachedPair.then(({ response }) => response || network));
    event.waitUntil(
      Promise.all([cachePromise, update, cachedPair])
        .then(async ([c, copy, { copy: prev }]) => {
          if (prev && (await prev.text()) === (await copy.clone().text())) return;
          await cacheShell(c, copy);
        })
        .catch(() => {})
    );
    return;
  }
  const model = isModel(url);
  if (!model && !path.startsWith('assets/') && path !== 'manifest.webmanifest') return;
  const result = (async () => {
    const cache = await caches.open(model ? MODEL_CACHE : APP_CACHE).catch(() => null);
    const hit = await cache?.match(req).catch(() => null);
    if (hit) return { response: hit };
    const response = await fetch(req);
    if (cache && response.status === 200 && !response.headers.get('content-type')?.includes('text/html')) {
      return { response, write: cache.put(req, response.clone()).catch(() => {}) };
    }
    return { response };
  })();
  event.respondWith(result.then(({ response }) => response));
  event.waitUntil(result.then(({ write }) => write).catch(() => {}));
});
