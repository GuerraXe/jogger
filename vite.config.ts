/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    // Relative base by default: the built site works at any path, including
    // https://<name>.github.io/<repo>/ on GitHub Pages. Override with VITE_BASE=/sub/path/.
    base: env.VITE_BASE || './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        manifest: false, // public/manifest.webmanifest (relative paths) is the manifest
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,webmanifest,woff2}'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    worker: { format: 'es' },
    build: { chunkSizeWarningLimit: 700 },
    // Fixed ports of its own, so Jogger never lands on another project's dev server address.
    server: { port: 5180, strictPort: true },
    preview: { port: 4180, strictPort: true },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'worker/**/*.test.ts'],
      css: false,
      testTimeout: 20000,
    },
  };
});
