import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Changes with every build, so the app can tell when it was updated.
const BUILD = Date.now().toString(36);

// The fonts of the default look, in the two alphabets the app is written in.
const DEFAULT_FONTS = ['manrope-latin-wght', 'manrope-cyrillic-wght', 'oswald-latin-wght', 'oswald-cyrillic-wght', 'archivo-latin-wdth', 'unbounded-cyrillic-wght'];

/** Tells the service worker which files this build has, and which of them to store for offline use at once. */
function offlineFiles() {
  let outDir;
  return {
    name: 'offline-files',
    apply: 'build',
    configResolved: (c) => void (outDir = path.resolve(c.root, c.build.outDir)),
    writeBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/')).map((f) => '/' + f);
      const now = files.filter((f) => /\.(js|css)$/.test(f) || DEFAULT_FONTS.some((n) => f.startsWith(`/assets/${n}-`)));
      if (now.filter((f) => f.endsWith('.woff2')).length !== DEFAULT_FONTS.length) this.error('A default font is missing from the build: check DEFAULT_FONTS in vite.config.js');
      const values = { "'__SW_BUILD__'": BUILD, "'__SW_INSTALL__'": now, "'__SW_LATER__'": files.filter((f) => !now.includes(f)) };
      const sw = path.join(outDir, 'sw.js');
      let code = fs.readFileSync(sw, 'utf8');
      for (const [mark, value] of Object.entries(values)) {
        if (!code.includes(mark)) this.error(`${mark} is missing from public/sw.js`);
        code = code.replace(mark, () => JSON.stringify(value));
      }
      fs.writeFileSync(sw, code);
    }
  };
}

export default defineConfig({
  plugins: [svelte(), offlineFiles()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: { target: 'es2020', assetsInlineLimit: 0 },
  test: { alias: { 'vitest-environment-client': fileURLToPath(new URL('./test/client-env.js', import.meta.url)) } },
  server: { proxy: { '/api': 'http://localhost:8787' } }
});
