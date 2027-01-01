import { defineConfig } from 'vite';

// base './' lets the production build run from any sub-folder.
export default defineConfig({
  base: './',
  server: { port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
