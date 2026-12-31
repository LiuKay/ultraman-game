import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

function computeBuildId(command) {
  if (command !== 'build') return 'dev';
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let gitSha = '';
  try {
    gitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    gitSha = Math.random().toString(36).slice(2, 8);
  }
  return `${stamp}-${gitSha}`;
}

function stampServiceWorkerPlugin(buildId) {
  let outDir = 'dist';
  return {
    name: 'stamp-service-worker',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const src = fs.readFileSync(swPath, 'utf8');
      const stamped = src.replaceAll('__APP_BUILD_ID__', buildId);
      fs.writeFileSync(swPath, stamped, 'utf8');
    },
  };
}

export default defineConfig(({ command }) => {
  const buildId = computeBuildId(command);
  return {
    // Relative base ensures the built static site works on root domains (Cloudflare/Vercel/EdgeOne)
    // AND subpaths (GitHub Pages /ultraman-game/) without broken asset paths.
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(buildId),
    },
    plugins: command === 'build' ? [stampServiceWorkerPlugin(buildId)] : [],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/@tensorflow')) return 'tfjs';
            if (id.includes('node_modules/three')) return 'three';
          },
        },
      },
    },
  };
});
