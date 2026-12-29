import { UltramanGame } from './game.js';

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href;
    navigator.serviceWorker.register(swUrl).catch(() => {
      // Non-fatal: app still works normally without SW
    });
  });
}

new UltramanGame();
