import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
    plugins: [
        react(),
        VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['icons/icon.svg', 'icons/icon-192.svg', 'icons/icon-512.svg', 'icons/maskable.svg'],
            manifest: {
                name: 'Gastos Fijos',
                short_name: 'Gastos',
                description: 'PWA local para administrar gastos fijos personales o del hogar.',
                theme_color: '#f4f1ea',
                background_color: '#f4f1ea',
                display: 'standalone',
                orientation: 'portrait',
                start_url: '/',
                scope: '/',
                icons: [
                    { src: '/icons/icon-192.svg', sizes: '192x192', type: 'image/svg+xml' },
                    { src: '/icons/icon-512.svg', sizes: '512x512', type: 'image/svg+xml' },
                    { src: '/icons/maskable.svg', sizes: '512x512', type: 'image/svg+xml', purpose: 'maskable' }
                ]
            },
            workbox: {
                runtimeCaching: [
                    {
                        urlPattern: function (_a) {
                            var request = _a.request;
                            return request.mode === 'navigate';
                        },
                        handler: 'NetworkFirst',
                        options: {
                            cacheName: 'pages',
                            networkTimeoutSeconds: 3
                        }
                    }
                ]
            },
            devOptions: { enabled: true }
        })
    ]
});
