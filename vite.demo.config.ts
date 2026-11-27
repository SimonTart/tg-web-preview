import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

// Standalone demo page: runs the real userscript code against a mock Telegram DOM,
// with GM_* APIs shimmed. `npm run demo` then open the printed URL.
export default defineConfig({
  root: 'demo',
  base: './',
  define: { __TGPV_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: { $: fileURLToPath(new URL('./demo/gm-shim.ts', import.meta.url)) },
  },
  build: { outDir: '../demo-dist', emptyOutDir: true },
  server: { port: 5179, host: '127.0.0.1' },
});
