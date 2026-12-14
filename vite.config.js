import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    target: 'es2020', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0,
    rollupOptions: { input: { main: 'index.html', animlab: 'animlab.html', rigtest: 'rigtest/index.html' } }, // animlab.html: the animation browser
  },
  server: { host: true },
});
