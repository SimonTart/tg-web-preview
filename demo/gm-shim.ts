/* Minimal GM_* shim for the demo page (the real script runs inside Tampermonkey). */
type XhrOpts = {
  url: string;
  method?: string;
  responseType?: string;
  timeout?: number;
  anonymous?: boolean;
  onload?: (r: { status: number; response: unknown }) => void;
  onerror?: (e: unknown) => void;
  ontimeout?: () => void;
  onabort?: () => void;
};

export function GM_xmlhttpRequest(o: XhrOpts) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), o.timeout ?? 20000);
  fetch(o.url, { signal: ac.signal })
    .then(async (r) => o.onload?.({ status: r.status, response: await r.blob() }))
    .catch((e) => (ac.signal.aborted ? o.ontimeout?.() : o.onerror?.(e)))
    .finally(() => clearTimeout(t));
  return { abort: () => ac.abort() };
}

const store = new Map<string, unknown>();
export function GM_getValue<T>(k: string, d: T): T {
  return (store.has(k) ? store.get(k) : d) as T;
}
export function GM_setValue(k: string, v: unknown) {
  store.set(k, v);
}
export const menu: Array<{ name: string; fn: () => void }> = [];
export function GM_registerMenuCommand(name: string, fn: () => void) {
  menu.push({ name, fn });
  return menu.length;
}
export const unsafeWindow = window;
