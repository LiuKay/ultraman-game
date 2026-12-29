// Smart Multi-CDN Static Asset Loader for China Acceleration + Offline CacheStorage Persistence
// - Local dev (localhost / LAN IP): always loads directly from same-origin for instant local preview.
// - Production (Cloudflare Pages / public HTTPS): prioritizes China-friendly GitHub CDN mirrors
//   (cdn.jsdmirror.com -> fastly.jsdelivr.net) with automatic timeout failover to same-origin.

export const ASSET_CACHE_NAME = 'ultraman-dyna-assets-v3';

const GH_REPO_PREFIX = 'LiuKay/ultraman-game@main/public/';

const MIRROR_BASES = [
  { name: '国内加速节点', base: `https://cdn.jsdmirror.com/gh/${GH_REPO_PREFIX}`, timeoutMs: 4500 },
  { name: 'Fastly 备用节点', base: `https://fastly.jsdelivr.net/gh/${GH_REPO_PREFIX}`, timeoutMs: 5000 },
];

// Remember which mirror succeeded in this session so subsequent files don't waste retries
let preferredMirrorIdx = 0;

function isLocalDevHost() {
  if (typeof location === 'undefined') return true;
  const h = location.hostname;
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '[::1]' ||
    /^192\.168\./.test(h) ||
    /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  ) {
    return true;
  }
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('cdn') === 'origin' || params.get('cdn') === 'off') return true;
  } catch {
    // ignore
  }
  return false;
}

export function getCanonicalAssetUrl(relPath) {
  const clean = relPath.replace(/^\/+/, '');
  return new URL(clean, document.baseURI).href;
}

export function getCandidateAssetUrls(relPath) {
  const clean = relPath.replace(/^\/+/, '');
  const originUrl = getCanonicalAssetUrl(clean);
  if (isLocalDevHost()) {
    return [{ url: originUrl, label: '本地服务', timeoutMs: 0, idx: -1 }];
  }

  const orderedMirrors = [];
  for (let i = 0; i < MIRROR_BASES.length; i++) {
    const idx = (preferredMirrorIdx + i) % MIRROR_BASES.length;
    const m = MIRROR_BASES[idx];
    orderedMirrors.push({
      url: `${m.base}${clean}`,
      label: m.name,
      timeoutMs: m.timeoutMs,
      idx,
    });
  }
  orderedMirrors.push({ url: originUrl, label: '源站节点', timeoutMs: 0, idx: -1 });
  return orderedMirrors;
}

async function openAssetCache() {
  if (typeof window === 'undefined' || !('caches' in window) || !window.isSecureContext) {
    return null;
  }
  return window.caches.open(ASSET_CACHE_NAME).catch(() => null);
}

async function fetchSingleWithTimeout(url, timeoutMs) {
  if (!timeoutMs || typeof AbortController === 'undefined') {
    return fetch(url, { mode: 'cors', cache: 'force-cache' });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { mode: 'cors', cache: 'force-cache', signal: ctrl.signal });
    clearTimeout(timer);
    return resp;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

/**
 * Fetch a static public asset as ArrayBuffer with:
 * 1) CacheStorage lookup (under canonical same-origin URL)
 * 2) China CDN mirror priority + automatic failover to same-origin
 * 3) Streaming byte progress callback
 * 4) Automatic CacheStorage persistence for instant repeat visits
 */
export async function fetchAssetArrayBuffer(relPath, options = {}) {
  const { mime = 'application/octet-stream', onProgress = null, expectNotHtml = true } = options;
  const canonicalUrl = getCanonicalAssetUrl(relPath);
  const cache = await openAssetCache();

  if (cache) {
    const hit = await cache.match(canonicalUrl);
    if (hit) {
      const ab = await hit.arrayBuffer();
      if (ab.byteLength > 0) {
        if (onProgress) onProgress(ab.byteLength, ab.byteLength, '本机缓存');
        return { buffer: ab, fromCache: true, sourceLabel: '本机缓存' };
      }
    }
  }

  const candidates = getCandidateAssetUrls(relPath);
  let lastErr = null;

  for (const cand of candidates) {
    try {
      const resp = await fetchSingleWithTimeout(cand.url, cand.timeoutMs);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const contentType = resp.headers.get('content-type') || '';
      if (expectNotHtml && contentType.includes('text/html')) {
        throw new Error('Unexpected HTML response');
      }

      const headerLen = parseInt(resp.headers.get('content-length') || '0', 10);
      let bytes;

      if (resp.body && resp.body.getReader && onProgress) {
        const reader = resp.body.getReader();
        const chunks = [];
        let received = 0;
        let total = headerLen;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            if (received > total) total = received;
            onProgress(received, total, cand.label);
          }
        }
        bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
      } else {
        bytes = new Uint8Array(await resp.arrayBuffer());
        if (onProgress) onProgress(bytes.byteLength, bytes.byteLength, cand.label);
      }

      if (bytes.byteLength === 0) {
        throw new Error('Empty response body');
      }

      if (cand.idx >= 0) {
        preferredMirrorIdx = cand.idx;
      }

      if (cache) {
        const storeResp = new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': contentType || mime,
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
        await cache.put(canonicalUrl, storeResp).catch(() => {});
      }

      return { buffer: bytes.buffer, fromCache: false, sourceLabel: cand.label };
    } catch (err) {
      lastErr = err;
      // Try next mirror / fallback cleanly
    }
  }

  throw lastErr || new Error(`Failed to fetch asset: ${relPath}`);
}
