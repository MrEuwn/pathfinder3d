import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // works from GitHub Pages subpaths and from file:// after build
  build: { target: 'es2022' },
  server: { port: 5173, host: true },
});
