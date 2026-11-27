/**
 * Get a file's bytes by letting Telegram Web A download it, then intercepting
 * the final "save to disk" step.
 *
 * How Web A saves a document (telegram-tt):
 *   click .file-icon-container -> downloadMedia action -> DownloadManager
 *   -> small files: util/download.ts creates <a href="blob:..." download="name"> and calls link.click()
 *   -> large files (streamed by the service worker): window.open(signedUrl) with ?filename=...
 *
 * We patch HTMLAnchorElement.prototype.click and window.open in the page world.
 * Only a download whose file name matches a pending preview request is
 * swallowed; everything else goes through untouched.
 */

export interface CaptureRequest {
  fileName: string;
  /** called with text like "1.2 MB / 5 MB" or a ratio */
  onProgress?: (text: string, ratio?: number) => void;
  signal?: AbortSignal;
}

interface Pending {
  name: string;
  resolve: (b: Blob) => void;
  reject: (e: Error) => void;
  onProgress?: (text: string, ratio?: number) => void;
}

type PageWin = Window & typeof globalThis;

let installed = false;
let pageWin: PageWin;
let nativeAnchorClick: (this: HTMLAnchorElement) => void;
let nativeOpen: typeof window.open;
const pending: Pending[] = [];
/** names whose preview was cancelled recently: swallow a late download instead of saving it */
const recentlyCancelled = new Map<string, number>();
const CANCEL_GRACE_MS = 60_000;

export const debugLog: string[] = [];
function log(...args: unknown[]) {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  debugLog.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
  if (debugLog.length > 200) debugLog.shift();
  try {
    if (localStorage.getItem('tgpv-debug') === '1') console.debug('[tgpv]', ...args);
  } catch {
    /* ignore */
  }
}

export function normalizeName(name: string): string {
  let n = name;
  try {
    n = decodeURIComponent(n);
  } catch {
    /* keep as is */
  }
  return n.normalize('NFC').trim().toLowerCase();
}

function takePending(name: string | null | undefined): Pending | undefined {
  if (!name) return undefined;
  const n = normalizeName(name);
  const i = pending.findIndex((p) => p.name === n);
  if (i === -1) return undefined;
  return pending.splice(i, 1)[0];
}

function isRecentlyCancelled(name: string | null | undefined): boolean {
  if (!name) return false;
  const n = normalizeName(name);
  const t = recentlyCancelled.get(n);
  if (t === undefined) return false;
  if (Date.now() - t > CANCEL_GRACE_MS) {
    recentlyCancelled.delete(n);
    return false;
  }
  recentlyCancelled.delete(n);
  return true;
}

async function readWithProgress(res: Response, p: Pending): Promise<Blob> {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.blob();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  let lastReport = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.byteLength;
    const now = Date.now();
    if (now - lastReport > 150) {
      lastReport = now;
      p.onProgress?.(`已接收 ${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`, got / total);
    }
  }
  return new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') ?? '' });
}

async function fetchInto(url: string, p: Pending) {
  try {
    const res = await pageWin.fetch(url);
    if (!res.ok && res.status !== 0) throw new Error(`HTTP ${res.status}`);
    const blob = await readWithProgress(res, p);
    log('captured', p.name, blob.size);
    p.resolve(blob);
  } catch (e) {
    log('fetch failed', String(e));
    p.reject(new Error(`读取 Telegram 下载结果失败：${(e as Error).message}`));
  }
}

/** Install the page-world hooks once. Returns false if the page world is not reachable. */
export function installCaptureHooks(win: PageWin): boolean {
  if (installed) return true;
  pageWin = win;
  try {
    const proto = win.HTMLAnchorElement.prototype;
    nativeAnchorClick = proto.click;
    nativeOpen = win.open;

    proto.click = function patchedClick(this: HTMLAnchorElement) {
      try {
        if (this.hasAttribute('download')) {
          const name = this.getAttribute('download');
          const p = takePending(name);
          if (p) {
            log('intercept <a download>', name);
            void fetchInto(this.href, p);
            return;
          }
          if (isRecentlyCancelled(name)) {
            log('swallow late download after cancel', name);
            return;
          }
        }
      } catch (e) {
        log('hook error', String(e));
      }
      return nativeAnchorClick.call(this);
    };

    win.open = function patchedOpen(this: Window, url?: string | URL, ...rest: unknown[]) {
      try {
        if (url) {
          const u = new URL(String(url), win.location.href);
          const name = u.searchParams.get('filename');
          if (u.origin === win.location.origin && name) {
            const p = takePending(name);
            if (p) {
              log('intercept window.open', name);
              void fetchInto(u.href, p);
              return null;
            }
            if (isRecentlyCancelled(name)) return null;
          }
        }
      } catch (e) {
        log('hook error', String(e));
      }
      return (nativeOpen as (...a: unknown[]) => Window | null).call(this, url, ...rest);
    } as typeof window.open;
    installed = true;
    log('hooks installed');
    return true;
  } catch (e) {
    log('install failed', String(e));
    return false;
  }
}

/** Trigger a real download (used by our own "save" button), bypassing interception. */
export function saveBlobNative(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  (nativeAnchorClick ?? HTMLAnchorElement.prototype.click).call(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export interface TelegramFileHandle {
  /** start (or join) Telegram's download of this file; resolves when Telegram tries to save it */
  start: () => void;
  /** true while Telegram shows a download spinner */
  isDownloading: () => boolean;
  /** current subtitle text, e.g. "1.2 MB / 5 MB" during download */
  progressText: () => string;
}

/**
 * Ask Telegram to download a file and capture the result.
 * `handle.start()` should click Telegram's own download control.
 */
export function captureTelegramFile(req: CaptureRequest, handle: TelegramFileHandle): Promise<Blob> {
  if (!installed) return Promise.reject(new Error('页面钩子未安装（脚本可能没有运行在页面上下文中）'));
  const name = normalizeName(req.fileName);
  return new Promise<Blob>((resolve, reject) => {
    let timer = 0;
    let warnTimer = 0;
    const finish = () => {
      clearInterval(timer);
      clearTimeout(warnTimer);
      req.signal?.removeEventListener('abort', onAbort);
    };
    const p: Pending = {
      name,
      onProgress: req.onProgress,
      resolve: (b) => {
        finish();
        resolve(b);
      },
      reject: (e) => {
        finish();
        reject(e);
      },
    };
    const onAbort = () => {
      const i = pending.indexOf(p);
      if (i !== -1) pending.splice(i, 1);
      finish();
      recentlyCancelled.set(name, Date.now());
      // stop Telegram's own download too (clicking the icon while downloading cancels it)
      try {
        if (handle.isDownloading()) handle.start();
      } catch {
        /* ignore */
      }
      reject(new DOMException('aborted', 'AbortError'));
    };
    if (req.signal?.aborted) return onAbort();
    req.signal?.addEventListener('abort', onAbort);
    pending.push(p);
    recentlyCancelled.delete(name);

    const wasDownloading = handle.isDownloading();
    log('request', name, { wasDownloading });
    // Clicking while Telegram is already downloading would cancel it; just wait instead.
    if (!wasDownloading) handle.start();

    let sawProgress = false;
    const started = Date.now();
    timer = window.setInterval(() => {
      const downloading = handle.isDownloading();
      if (downloading) sawProgress = true;
      const t = handle.progressText();
      const m = t.match(/([\d.,]+)\s*(B|KB|MB|GB)?\s*\/\s*([\d.,]+)\s*(B|KB|MB|GB)/i);
      if (m) {
        const unit = (u?: string) => ({ B: 1, KB: 1024, MB: 1048576, GB: 1073741824 })[(u ?? m[4]).toUpperCase() as 'B'] ?? 1;
        const done = parseFloat(m[1].replace(',', '.')) * unit(m[2]);
        const total = parseFloat(m[3].replace(',', '.')) * unit(m[4]);
        req.onProgress?.(`Telegram 正在下载：${m[0]}`, total ? done / total : undefined);
      } else if (downloading) {
        req.onProgress?.('Telegram 正在下载…');
      } else {
        const s = Math.round((Date.now() - started) / 1000);
        req.onProgress?.(sawProgress ? '下载完成，正在读取…' : `等待 Telegram 响应…（${s}s）`);
      }
    }, 300);
    // If Telegram never starts downloading, surface a helpful error instead of spinning forever.
    warnTimer = window.setTimeout(() => {
      if (!sawProgress && pending.includes(p)) {
        pending.splice(pending.indexOf(p), 1);
        recentlyCancelled.set(name, Date.now());
        p.reject(new Error('Telegram 没有开始下载这个文件（可能弹出了确认框、文件在其他查看器中打开，或页面结构已变化）'));
      }
    }, 45_000);
  });
}
