import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发时前端由 Vite 提供，API 与 Vditor 运行时资源由后端提供
const backend = process.env.MARKNOTE_API ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: true },
      '/notes': { target: backend, changeOrigin: true },
      '/vditor': { target: backend, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
