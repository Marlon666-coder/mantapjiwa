import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Base path:
 * - GitHub Actions sets BASE_PATH to "/<repository-name>/" (see .github/workflows/deploy.yml).
 * - Locally we fall back to a relative base ("./"), which also works when the build
 *   is served from any sub folder.
 */
const base = process.env.BASE_PATH && process.env.BASE_PATH.length > 0 ? process.env.BASE_PATH : './';

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
    // three.js + the Rapier WASM (inlined as base64) are large by nature.
    chunkSizeWarningLimit: 3000,
  },
  server: {
    host: true,
  },
  preview: {
    host: true,
  },
});
