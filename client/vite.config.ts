import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
      manifest: {
        name: 'Trip Engine',
        short_name: 'TripEngine',
        description: 'Real-time travel execution assistant',
        theme_color: '#0a0a0a',
        background_color: '#0a0a0a',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        runtimeCaching: [
          {
            urlPattern: /\/api\/trips\/.+\/whats-next/,
            handler: 'NetworkFirst',
            options: { cacheName: 'whats-next-cache', expiration: { maxAgeSeconds: 300 } },
          },
          {
            urlPattern: /\/api\/trips\/.+\/graph/,
            handler: 'NetworkFirst',
            options: { cacheName: 'graph-cache', expiration: { maxAgeSeconds: 60 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@trip-engine/shared': '../shared/types/index.ts',
    },
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
