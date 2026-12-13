import { existsSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// The main page, plus every version that has its own index.html.
const pages: Record<string, string> = existsSync('index.html') ? { main: 'index.html' } : {};
for (const name of readdirSync('src/versions')) {
  const page = `src/versions/${name}/index.html`;
  if (existsSync(page)) pages[name] = page;
}

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900, rollupOptions: { input: pages } },
});
