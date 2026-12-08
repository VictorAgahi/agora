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
            options: {
              cacheName: 'agora-api',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 60, maxAgeSeconds: 7 * 24 * 3600 },
              plugins: [
                {
                  // Marque la reponse servie depuis le cache : pour la page (src/utils/api.ts), elle ne prouve
                  // pas que le backend est reveille (VM en veille, requete retenue par la passerelle).
                  cachedResponseWillBeUsed: async ({ cachedResponse }) => {
                    if (!cachedResponse) return cachedResponse;
                    const headers = new Headers(cachedResponse.headers);
                    headers.set('X-Agora-Cache', '1');
                    const exposed = headers.get('Access-Control-Expose-Headers');
                    headers.set('Access-Control-Expose-Headers', exposed ? `${exposed}, X-Agora-Cache` : 'X-Agora-Cache');
                    return new Response(cachedResponse.body, {
                      status: cachedResponse.status,
                      statusText: cachedResponse.statusText,
                      headers,
                    });
                  },
                },
              ],
            },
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
