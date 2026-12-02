import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API runs beside the web server; the browser sees one address. The Host header
// is passed on unchanged, which the API compares with Origin to refuse other sites.
const proxy = {
  '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 4000}`, changeOrigin: false },
};

export default defineConfig({
  server: { proxy },
  preview: { proxy },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
});
