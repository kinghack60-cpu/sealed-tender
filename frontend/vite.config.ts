import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
  optimizeDeps: { exclude: ['@zama-fhe/relayer-sdk'] },
  build: { target: 'esnext', chunkSizeWarningLimit: 4000 },
});
