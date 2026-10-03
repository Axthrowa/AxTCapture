import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 39000,
    proxy: {
      '/api': {
        target: 'http://localhost:38400',
        changeOrigin: true
      },
      '/ws': {
        target: 'ws://localhost:38400',
        ws: true
      },
      '/media': {
        target: 'http://localhost:38400',
        changeOrigin: true
      }
    }
  }
});
