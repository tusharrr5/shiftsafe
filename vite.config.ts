import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const apiPort = Number(process.env.API_PORT ?? 8787);

export default defineConfig({
  root: 'web',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'ShiftSafe: winter shift planner',
        short_name: 'ShiftSafe',
        description: 'Plan your shift around winter: hour-by-hour fog, cold, wind and air quality for delivery riders in Delhi NCR.',
        lang: 'en-IN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F6F8FB',
        theme_color: '#0B1729',
        icons: [
          { src: 'icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Only the static app shell is cached. API responses (which carry anonymous session tokens
        // and plan data) are never put in the shared service-worker cache; the app keeps its own
        // clearly-labelled offline copy of the last forecast in localStorage instead.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Scripts riders never need (Greek, Cyrillic, Vietnamese) are left out of the precache.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  build: { outDir: '../dist/web', emptyOutDir: true },
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
});
