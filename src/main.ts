import { fetchRemoteBlob, getPref, pageWindow, registerMenu, setPref } from './gm';
import { captureTelegramFile, debugLog, installCaptureHooks, saveBlobNative } from './fetch/telegram';
import { openPreview, showBlob, type PreviewEnv } from './preview';
import { PAGE_CSS, runDiagnostics, startObserver, type FileContext } from './site/weba';
import { getOverlay } from './ui/overlay';

declare const __TGPV_VERSION__: string;
const VERSION = __TGPV_VERSION__;

/** Small LRU of fetched blobs so re-opening a preview is instant. */
const cache = new Map<string, Blob>();
const CACHE_MAX_ITEMS = 12;
const CACHE_MAX_BYTES = 256 * 1024 * 1024;
function cachePut(key: string, blob: Blob) {
  cache.delete(key);
  cache.set(key, blob);
  let total = 0;
  for (const b of cache.values()) total += b.size;
  for (const [k, b] of cache) {
    if (cache.size <= CACHE_MAX_ITEMS && total <= CACHE_MAX_BYTES) break;
    if (k === key) continue;
    cache.delete(k);
    total -= b.size;
  }
}

function injectPageStyle() {
  if (document.getElementById('tgpv-page-style')) return;
  const style = document.createElement('style');
  style.id = 'tgpv-page-style';
  style.textContent = PAGE_CSS;
  (document.head || document.documentElement).append(style);
}

function boot() {
  const hooksOk = installCaptureHooks(pageWindow);
  injectPageStyle();
  const overlay = getOverlay();
  const env: PreviewEnv = {
    overlay,
    loadImage: (url) => fetchRemoteBlob(url),
    getPref,
    setPref,
    saveBlob: saveBlobNative,
  };

  const onPreview = (ctx: FileContext) => {
    void openPreview(
      {
        fileName: ctx.fileName,
        extHint: ctx.extHint,
        sizeText: ctx.sizeText,
        getBlob: async (onProgress, signal) => {
          const hit = cache.get(ctx.key);
          if (hit) return hit;
          if (!hooksOk) throw new Error('无法接入 Telegram 的下载流程（页面钩子安装失败）');
          const blob = await captureTelegramFile({ fileName: ctx.fileName, onProgress, signal }, ctx.handle);
          cachePut(ctx.key, blob);
          return blob;
        },
      },
      env,
    );
  };

  startObserver(onPreview);

  registerMenu('预览本地文件…', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (!f) return;
      overlay.open(f.name, '', undefined);
      void showBlob(f.name, undefined, f, env, new AbortController().signal);
    });
    input.click();
  });
  registerMenu('运行选择器诊断（输出到控制台）', () => {
    const d = runDiagnostics();
    console.group(`[TG Web Preview ${VERSION}] 诊断`);
    console.log('文件节点数量:', d.files, '| html class:', d.htmlClass, '| 页面钩子:', hooksOk);
    console.table(d.rows);
    console.table(d.perSelector);
    console.log('最近日志:\n' + debugLog.join('\n'));
    console.groupEnd();
    alert(`TG Web Preview 诊断：找到 ${d.files} 个文件节点，页面钩子${hooksOk ? '已安装' : '未安装'}。详情见控制台。`);
  });

  console.info(`[TG Web Preview] v${VERSION} loaded (page hooks: ${hooksOk ? 'ok' : 'unavailable'})`);
}

if (document.body) boot();
else document.addEventListener('DOMContentLoaded', boot, { once: true });
