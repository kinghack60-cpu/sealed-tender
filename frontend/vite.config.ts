import { defineConfig } from 'vite';

// The app is published from the repository itself: GitHub Pages serves the built
// files out of docs/. Relative asset paths keep it working under /<repo>/.
export default defineConfig({
  base: './',
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
  optimizeDeps: { exclude: ['@zama-fhe/relayer-sdk'] },
  build: { target: 'esnext', chunkSizeWarningLimit: 4000, outDir: '../docs', emptyOutDir: false },
});
