import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false, // on garde public/manifest.json
      workbox: {
        navigateFallbackDenylist: [/^\/api\//, /^\/sse/, /^\/messages/],
        runtimeCaching: [
          {
            // Liste et recettes : réseau d'abord, dernier état connu en magasin sans réseau.
            urlPattern: ({ url, request }) =>
              request.method === 'GET' && url.pathname.startsWith('/api/') && url.pathname !== '/api/stream',
            handler: 'NetworkFirst',
            options: { cacheName: 'agora-api', networkTimeoutSeconds: 4, expiration: { maxEntries: 60, maxAgeSeconds: 7 * 24 * 3600 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/sse': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
});
