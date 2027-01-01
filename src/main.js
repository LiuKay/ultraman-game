import { UltramanGame } from './game.js';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
window.__ULTRAMAN_APP_VERSION__ = APP_VERSION;

// Strip temporary cache-busting query param after a manual force refresh so URL stays clean.
try {
  const url = new URL(window.location.href);
  if (url.searchParams.has('_r')) {
    url.searchParams.delete('_r');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
} catch {
  // Non-fatal
}

const game = new UltramanGame(APP_VERSION);
if (typeof location !== 'undefined' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
  window.__ultramanGame = game;
}

if ('serviceWorker' in navigator && window.isSecureContext) {
  let lastUpdateCheck = 0;

  const requestUpdateCheck = (reg) => {
    if (!reg) return;
    const now = Date.now();
    if (now - lastUpdateCheck < 15000) return;
    lastUpdateCheck = now;
    reg.update().catch(() => {});
  };

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'APP_UPDATED') {
      game.notifyUpdateAvailable(data.buildId || 'app-updated');
      return;
    }
    if (data.type === 'SW_ACTIVATED') {
      const incoming = data.buildId;
      if (
        incoming &&
        incoming !== '__APP_BUILD_ID__' &&
        APP_VERSION !== 'dev' &&
        incoming !== APP_VERSION
      ) {
        game.notifyUpdateAvailable(incoming);
      }
    }
  });

  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href;
    navigator.serviceWorker
      .register(swUrl, { updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              worker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });

        requestUpdateCheck(reg);

        // Critical for iPad Safari / Home Screen PWAs that stay suspended in memory across releases.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            requestUpdateCheck(reg);
          }
        });
        window.addEventListener('pageshow', (e) => {
          if (e.persisted) requestUpdateCheck(reg);
        });
      })
      .catch(() => {
        // Non-fatal: app still works normally without SW
      });
  });
}
