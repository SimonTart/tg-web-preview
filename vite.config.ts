import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import pkg from './package.json' with { type: 'json' };

const REPO = 'SimonTart/tg-web-preview';
const FILE = 'tg-web-preview.user.js';
const META = 'tg-web-preview.meta.js';
// jsDelivr serves the latest commit of the default branch via @main.
// Tagged releases are also reachable via @vX.Y.Z (see README).
const CDN = `https://cdn.jsdelivr.net/gh/${REPO}@main/dist`;

export default defineConfig({
  define: { __TGPV_VERSION__: JSON.stringify(pkg.version) },
  build: {
    minify: false,
  },
  plugins: [
    monkey({
      entry: 'src/main.ts',
      userscript: {
        name: { '': 'TG Web Preview', 'zh-CN': 'Telegram Web 文件预览' },
        namespace: `https://github.com/${REPO}`,
        version: pkg.version,
        description: { '': 'Preview code, diff/patch, Markdown and text files right inside Telegram Web A.', 'zh-CN': '在 Telegram Web A 版里直接预览代码、diff/patch、Markdown 和文本文件。' },
        author: 'SimonTart',
        license: 'MIT',
        homepageURL: `https://github.com/${REPO}`,
        supportURL: `https://github.com/${REPO}/issues`,
        match: ['https://web.telegram.org/a/*'],
        icon: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"%3E%3Ccircle cx="12" cy="12" r="12" fill="%233390ec"/%3E%3Cpath d="M7 6h7l3 3v9H7z" fill="none" stroke="white" stroke-width="1.6" stroke-linejoin="round"/%3E%3C/svg%3E',
        grant: ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'unsafeWindow'],
        // Markdown images can point at any host; they are fetched with GM_xmlhttpRequest
        // because Telegram's CSP blocks external images.
        connect: ['*'],
        'run-at': 'document-end',
        // Page-world access is required to observe Telegram's own download flow.
        sandbox: 'JavaScript',
        noframes: true,
        downloadURL: `${CDN}/${FILE}`,
        updateURL: `${CDN}/${META}`,
      },
      build: {
        fileName: FILE,
        metaFileName: META,
        autoGrant: false,
      },
    }),
  ],
});
