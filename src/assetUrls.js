export const ASSET_CACHE_NAME = 'ultraman-dyna-models-v3';

const GH_REPO_PREFIX = 'LiuKay/ultraman-game@a38cb51/public/';
const MIRROR_BASES = [
  { name: '国内加速节点', base: `https://cdn.jsdmirror.com/gh/${GH_REPO_PREFIX}` },
  { name: 'Fastly 备用节点', base: `https://fastly.jsdelivr.net/gh/${GH_REPO_PREFIX}` },
];
const MIRROR_KEY = 'ultraman-dyna-mirror';
const MIRROR_TTL = 6 * 60 * 60 * 1000;

function readPreferredMirror() {
  try {
    const saved = JSON.parse(localStorage.getItem(MIRROR_KEY));
    if (saved?.expires > Date.now() && Number.isInteger(saved.idx) && MIRROR_BASES[saved.idx]) {
      return saved.idx;
    }
  } catch { /* Storage may be unavailable. */ }
  return 0;
}

let preferredMirrorIdx = readPreferredMirror();

function rememberMirror(idx) {
  preferredMirrorIdx = idx;
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify({ idx, expires: Date.now() + MIRROR_TTL }));
  } catch { /* Keep the in-memory preference. */ }
}

function isLocalDevHost() {
  if (typeof location === 'undefined') return true;
  const h = location.hostname;
  if (
    h === 'localhost' || h === '127.0.0.1' || h === '[::1]' ||
    /^192\.168\./.test(h) || /^10\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  ) return true;
  return ['origin', 'off'].includes(new URLSearchParams(location.search).get('cdn'));
}

export function getCanonicalAssetUrl(relPath) {
  return new URL(relPath.replace(/^\/+/, ''), document.baseURI).href;
}

export function getCandidateAssetUrls(relPath) {
  const clean = relPath.replace(/^\/+/, '');
  const origin = { url: getCanonicalAssetUrl(clean), label: '源站节点', timeoutMs: 0, idx: -1 };
  if (isLocalDevHost()) return [{ ...origin, label: '本地服务' }];
  const mirrors = MIRROR_BASES.map((_, i) => {
    const idx = (preferredMirrorIdx + i) % MIRROR_BASES.length;
    const m = MIRROR_BASES[idx];
    return { url: m.base + clean, label: m.name, timeoutMs: 4500, idx };
  });
  return [...mirrors, origin];
}

async function openAssetCache() {
  try {
    if (window.isSecureContext) return await window.caches.open(ASSET_CACHE_NAME);
  } catch { /* CacheStorage is optional. */ }
  return null;
}

export async function checkOfflineReady() {
  const cache = await openAssetCache();
  if (!cache) return false;
  const files = [
    'models/movenet-v4/model.json',
    'models/movenet-v4/group1-shard1of2.bin',
    'models/movenet-v4/group1-shard2of2.bin',
    'models/ultraman-dyna.glb',
  ];
  try {
    const hits = await Promise.all(files.map((file) => cache.match(getCanonicalAssetUrl(file))));
    return hits.every((hit) => hit?.status === 200);
  } catch {
    return false;
  }
}

async function download(cand, { onProgress, expectNotHtml = true, expectedBytes }) {
  const ctrl = cand.idx >= 0 ? new AbortController() : null;
  const abort = () => ctrl.abort();
  let timer = ctrl ? setTimeout(abort, cand.timeoutMs) : null;
  let speedTimer;
  try {
    const resp = await fetch(cand.url, { mode: 'cors', cache: 'force-cache', signal: ctrl?.signal });
    clearTimeout(timer);
    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok || (expectNotHtml && contentType.includes('text/html'))) {
      throw new Error(`Invalid asset response: ${resp.status} ${contentType}`);
    }
    const total = Number(resp.headers.get('content-length')) || expectedBytes || 0;
    let received = 0;
    const resetIdle = () => {
      clearTimeout(timer);
      timer = setTimeout(abort, 2500);
    };
    if (ctrl) {
      resetIdle();
      let start = performance.now();
      let baseline = 0;
      speedTimer = setInterval(() => {
        const now = performance.now();
        const speed = (received - baseline) * 1000 / (now - start);
        if ((!total || received < total * 0.8) && speed < 40 * 1024) abort();
        start = now;
        baseline = received;
      }, 3000);
    }

    // Monitor GLB and audio streams too, even without a progress callback.
    const reader = resp.body?.getReader?.();
    let bytes;
    if (reader) {
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value?.byteLength) continue;
        if (ctrl) resetIdle();
        chunks.push(value);
        received += value.byteLength;
        onProgress?.(received, total, cand.label);
      }
      bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      bytes = new Uint8Array(await resp.arrayBuffer());
      onProgress?.(bytes.byteLength, total, cand.label);
    }
    if (ctrl?.signal.aborted || !bytes.byteLength) throw new Error('Incomplete asset');
    return { bytes, contentType };
  } catch (err) {
    ctrl?.abort();
    throw err;
  } finally {
    clearTimeout(timer);
    clearInterval(speedTimer);
  }
}

export async function fetchAssetArrayBuffer(relPath, options = {}) {
  const canonicalUrl = getCanonicalAssetUrl(relPath);
  const cache = await openAssetCache();
  if (cache) {
    const hit = await cache.match(canonicalUrl).catch(() => null);
    const ab = await hit?.arrayBuffer().catch(() => null);
    if (ab?.byteLength) {
      options.onProgress?.(ab.byteLength, ab.byteLength, '本机缓存');
      return { buffer: ab, fromCache: true, sourceLabel: '本机缓存' };
    }
  }

  let lastErr;
  const candidates = options.originOnly
    ? [{ url: canonicalUrl, label: '源站节点', timeoutMs: 0, idx: -1 }]
    : getCandidateAssetUrls(relPath);
  for (const cand of candidates) {
    try {
      const { bytes, contentType } = await download(cand, options);
      if (cand.idx >= 0) rememberMirror(cand.idx);
      if (cache) {
        const storeResp = new Response(bytes, {
          headers: {
            'Content-Type': contentType || options.mime || 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
        await cache.put(canonicalUrl, storeResp).catch(() => {});
      }
      return { buffer: bytes.buffer, fromCache: false, sourceLabel: cand.label };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
