import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';

// The site, and the pages its parts are built on until they're joined up.
const pages = ['index.html', 'src/app/table/index.html', 'src/app/rewind/index.html'].filter((page) => existsSync(page));

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900, rollupOptions: { input: pages } },
});
