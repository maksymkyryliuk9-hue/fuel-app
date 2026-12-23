import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  // Changes with every build, so the app can tell when it was updated.
  define: { __BUILD__: JSON.stringify(Date.now().toString(36)) },
  build: { target: 'es2020', assetsInlineLimit: 0 },
  test: { alias: { 'vitest-environment-client': fileURLToPath(new URL('./test/client-env.js', import.meta.url)) } },
  server: { proxy: { '/api': 'http://localhost:8787' } }
});
