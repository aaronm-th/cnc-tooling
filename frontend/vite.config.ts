import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import path from 'path';
import { defineConfig } from 'vite';

// Im Dev-Container heißt das Backend "backend", lokal ohne Docker localhost:8142 (siehe PORTS.md)
const backendUrl = process.env.BACKEND_URL || 'http://localhost:8142';

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      output: {
        // CodeMirror in eigenen Chunk: wird gecacht und nur im Editor geladen
        manualChunks: (id) => (id.includes('@codemirror') || id.includes('@lezer') ? 'codemirror' : undefined),
      },
    },
  },
  server: {
    // Wie in Produktion (nginx) werden /api und /admin an Django durchgereicht
    proxy: {
      '/api': backendUrl,
      '/admin': backendUrl,
      '/static': backendUrl,
    },
  },
});
