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
    headers: { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' },
    proxy: process.env.PAGEFORGE_API_URL ? {
      '/api': { target: process.env.PAGEFORGE_API_URL, changeOrigin: true },
    } : undefined,
  },
}));
