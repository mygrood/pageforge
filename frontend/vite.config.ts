import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    {
      name: 'pageforge-session',
      transformIndexHtml(html) {
        return command === 'serve'
          ? html.replace('__PAGEFORGE_TOKEN__', process.env.PAGEFORGE_API_TOKEN ?? '')
          : html;
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    cors: false,
    headers: {
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:*; frame-src 'self'; object-src 'none'; base-uri 'self'",
    },
    proxy: process.env.PAGEFORGE_API_URL ? {
      '/api': { target: process.env.PAGEFORGE_API_URL, changeOrigin: true },
    } : undefined,
  },
}));
