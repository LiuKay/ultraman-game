import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures the built static site works on root domains (Cloudflare/Vercel/EdgeOne)
  // AND subpaths (GitHub Pages /ultraman-game/) without broken asset paths.
  base: './',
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
});
