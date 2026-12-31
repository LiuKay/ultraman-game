const BUILD_ID = '__APP_BUILD_ID__';
const APP_CACHE = `ultraman-dyna-app-${BUILD_ID}`;
const MODEL_CACHE = 'ultraman-dyna-models-v3';
const ROOT = self.registration.scope;
const NAV_NETWORK_TIMEOUT_MS = 1800;

function isModel(url) {
  return /\/(models|audio|images)\//.test(url.pathname);
}

function isOldAppCacheKey(key) {
  return key !== APP_CACHE && key !== MODEL_CACHE && /^ultraman-dyna-(assets|app)-/.test(key);
}

function isValidHtmlResponse(res) {
  return Boolean(res && res.ok && res.headers.get('content-type')?.includes('text/html'));
}

async function storeAsset(cache, url) {
  const hit = await cache.match(url);
  if (hit) return hit;

  // Reuse unchanged hashed Vite chunks (e.g. three-*.js, tfjs-*.js) from any previous app cache
  // so app updates don't re-download ~400 KB of unchanged vendor code over slow networks.
  const crossHit = await caches.match(url).catch(() => null);
  if (crossHit && crossHit.ok && !crossHit.headers.get('content-type')?.includes('text/html')) {
    await cache.put(url, crossHit.clone()).catch(() => {});
    return crossHit;
  }

  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`Missing startup asset: ${url}`);
  }
  await cache.put(url, res.clone());
  return res;
}

// Cache the new HTML shell and its Vite entry assets atomically, then pre-cache lazy chunks best-effort.
async function cacheShell(cache, response) {
  if (!isValidHtmlResponse(response)) {
    throw new Error('Invalid startup page');
  }
  const html = await response.clone().text();
  const assets = Array.from(
    html.matchAll(/(?:src|href)="(\.\/assets\/[^"?]+\.(?:css|js))"/g),
    ([, path]) => new URL(path, ROOT).href
  );
  if (!assets.length) return false; // Vite development server

  const entryResults = await Promise.all(
    assets.map(async (url) => ({ url, res: await storeAsset(cache, url) }))
  );

  // Publish the fresh HTML as soon as the core entry assets referenced by index.html are cached.
  await cache.put(ROOT, response.clone());

  // Best-effort: copy or fetch lazy TF.js chunk & manifest without blocking HTML cache updates.
  const extraTasks = [storeAsset(cache, new URL('manifest.webmanifest', ROOT).href).catch(() => {})];
  for (const { url, res } of entryResults) {
    if (!url.includes('/assets/index-') || !url.endsWith('.js')) continue;
    try {
      const js = await res.clone().text();
      const chunks = new Set(
        Array.from(js.matchAll(/["'](\.\/tfjs-[^"']+\.js)["']/g), ([, p]) => new URL(p, url).href)
      );
      for (const chunkUrl of chunks) {
        extraTasks.push(storeAsset(cache, chunkUrl).catch(() => {}));
      }
    } catch {
      // Non-fatal: runtime fetch handler will still cache lazy chunks on demand.
    }
  }
  await Promise.all(extraTasks);
  return true;
}

async function notifyClients(message) {
  try {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) {
      client.postMessage(message);
    }
  } catch {
    // Non-fatal
  }
}

async function installShell() {
  try {
    const cache = await caches.open(APP_CACHE);
    const res = await fetch(ROOT, { cache: 'no-store', credentials: 'same-origin' });
    await cacheShell(cache, res);
  } catch {
    // Never fail SW install if network stalls; fetch handler will populate cache on demand.
  }
  await self.skipWaiting();
}

self.addEventListener('install', (event) => {
  event.waitUntil(installShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // Preserve already downloaded v3 assets across legacy cache split.
      const old = 'ultraman-dyna-assets-v3';
      if (keys.includes(old)) {
        const legacy = await caches.open(old);
        const models = await caches.open(MODEL_CACHE);
        for (const req of await legacy.keys()) {
          if (!isModel(new URL(req.url)) || (await models.match(req))) continue;
          const hit = await legacy.match(req);
          if (hit?.ok) await models.put(req, hit).catch(() => {});
        }
      }
      // Prune all previous app caches while ALWAYS preserving MODEL_CACHE.
      await Promise.all(keys.filter(isOldAppCacheKey).map((key) => caches.delete(key)));
      await self.clients.claim();
      await notifyClients({ type: 'SW_ACTIVATED', buildId: BUILD_ID });
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'CLEAR_APP_CACHE') {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k !== MODEL_CACHE && /^ultraman-dyna-(assets|app)-/.test(k))
            .map((k) => caches.delete(k))
        );
        event.ports?.[0]?.postMessage({ ok: true });
      })()
    );
  }
});

async function handleNavigation(event) {
  const req = event.request;
  const appCache = await caches.open(APP_CACHE).catch(() => null);
  const cachedHit =
    (await appCache?.match(ROOT).catch(() => null)) ||
    (await caches.match(ROOT).catch(() => null));

  // Use URL string instead of navigate Request object so Safari/Chrome accept cache:'no-store'.
  const networkPromise = fetch(req.url, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'follow',
  }).then((res) => {
    if (!isValidHtmlResponse(res)) {
      throw new Error(`Invalid navigation response: ${res?.status}`);
    }
    return res;
  });

  // If no cache yet, wait for network directly.
  if (!cachedHit) {
    const fresh = await networkPromise;
    if (appCache) {
      event.waitUntil(cacheShell(appCache, fresh.clone()).catch(() => {}));
    }
    return fresh;
  }

  // Network-First with short timeout:
  // - Online & responsive (< 1.8s): serves latest HTML on the VERY FIRST open!
  // - Offline (fast reject) or slow Cloudflare (> 1.8s): serves cached HTML immediately,
  //   then finishes background update and notifies the client if HTML changed.
  const cachedHtmlPromise = cachedHit.clone().text().catch(() => '');
  let timeoutId;
  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve({ timedOut: true }), NAV_NETWORK_TIMEOUT_MS);
  });

  const raced = await Promise.race([
    networkPromise.then(
      (res) => ({ res }),
      () => ({ failed: true })
    ),
    timeoutPromise,
  ]);
  clearTimeout(timeoutId);

  if (raced.res) {
    if (appCache) {
      event.waitUntil(cacheShell(appCache, raced.res.clone()).catch(() => {}));
    }
    return raced.res;
  }

  // Fallback to cached HTML immediately; if network only timed out, keep updating in background.
  if (raced.timedOut && appCache) {
    event.waitUntil(
      networkPromise
        .then(async (fresh) => {
          const [prevHtml, nextHtml] = await Promise.all([
            cachedHtmlPromise,
            fresh.clone().text().catch(() => ''),
          ]);
          const updated = await cacheShell(appCache, fresh.clone()).catch(() => false);
          if (updated && prevHtml && nextHtml && prevHtml !== nextHtml) {
            await notifyClients({ type: 'APP_UPDATED', buildId: BUILD_ID });
          }
        })
        .catch(() => {})
    );
  }
  return cachedHit;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !url.href.startsWith(ROOT) || req.headers.has('range')) return;
  const path = url.pathname.slice(new URL(ROOT).pathname.length);
  if (path === '' || path === 'index.html') {
    event.respondWith(handleNavigation(event));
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
