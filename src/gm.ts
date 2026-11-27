/**
 * Thin wrapper around userscript manager APIs so that the demo page can shim them.
 */
import { GM_getValue, GM_registerMenuCommand, GM_setValue, GM_xmlhttpRequest, unsafeWindow } from '$';

export const pageWindow: Window & typeof globalThis =
  (typeof unsafeWindow !== 'undefined' && unsafeWindow ? unsafeWindow : window) as Window & typeof globalThis;

export function getPref<T>(key: string, fallback: T): T {
  try {
    return GM_getValue<T>(key, fallback);
  } catch {
    return fallback;
  }
}

export function setPref<T>(key: string, value: T): void {
  try {
    GM_setValue(key, value);
  } catch {
    /* ignore */
  }
}

export function registerMenu(name: string, fn: () => void): void {
  try {
    GM_registerMenuCommand(name, fn);
  } catch {
    /* not available */
  }
}

/** Fetch a remote resource as a Blob, bypassing the page CSP (used for Markdown images). */
export function fetchRemoteBlob(url: string, timeoutMs = 20000): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'blob',
        timeout: timeoutMs,
        anonymous: true,
        onload: (r) => {
          const blob = r.response as Blob | undefined;
          if (r.status >= 200 && r.status < 300 && blob && blob.size > 0) resolve(blob);
          else reject(new Error(`HTTP ${r.status}`));
        },
        onerror: () => reject(new Error('network error')),
        ontimeout: () => reject(new Error('timeout')),
        onabort: () => reject(new Error('aborted')),
      });
    } catch (e) {
      reject(e as Error);
    }
  });
}
