/**
 * Telegram Web A adapter: finds file attachments, mounts the "预览" button and
 * exposes what the capture module needs to trigger Telegram's own download.
 */
import { SELECTORS, closest, matchesAny, pick, pickAll } from '../config/selectors';
import type { TelegramFileHandle } from '../fetch/telegram';

export const BTN_CLASS = 'tgpv-btn';
const MARK = 'data-tgpv';

export interface FileContext {
  el: Element;
  fileName: string;
  extHint?: string;
  sizeText?: string;
  messageId?: string;
  key: string;
  handle: TelegramFileHandle;
}

function textOf(el: Element | null): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function readFileName(fileEl: Element): string {
  const t = pick(fileEl, SELECTORS.fileTitle);
  return (t?.getAttribute('title') || textOf(t) || '').trim();
}

function readSize(fileEl: Element): string | undefined {
  const sub = pick(fileEl, SELECTORS.fileSubtitle);
  if (!sub) return undefined;
  // first text segment before the bullet, ignoring our own button
  const clone = sub.cloneNode(true) as Element;
  clone.querySelectorAll(`.${BTN_CLASS}`).forEach((b) => b.remove());
  const s = textOf(clone).split('•')[0].trim();
  return s || undefined;
}

function messageIdOf(fileEl: Element): string | undefined {
  const msg = closest(fileEl, SELECTORS.message);
  if (!msg) return undefined;
  const h = msg as HTMLElement;
  return h.dataset.messageId || h.id?.replace(/^message-?/, '') || undefined;
}

function chatKey(): string {
  return location.hash.replace(/^#/, '') || 'chat';
}

/** Re-find a file element that Telegram may have re-rendered (virtual list) */
function relocate(ctx: { el: Element; messageId?: string; fileName: string }): Element {
  if (ctx.el.isConnected) return ctx.el;
  if (ctx.messageId) {
    const msgs = pickAll(document, SELECTORS.message.map((s) => s));
    for (const m of msgs) {
      const h = m as HTMLElement;
      const id = h.dataset.messageId || h.id?.replace(/^message-?/, '');
      if (id !== ctx.messageId) continue;
      for (const f of pickAll(m, SELECTORS.fileRoot)) {
        if (readFileName(f) === ctx.fileName) {
          ctx.el = f;
          return f;
        }
      }
    }
  }
  for (const f of pickAll(document, SELECTORS.fileRoot)) {
    if (readFileName(f) === ctx.fileName) {
      ctx.el = f;
      return f;
    }
  }
  return ctx.el;
}

export function buildContext(fileEl: Element): FileContext | undefined {
  const fileName = readFileName(fileEl);
  if (!fileName) return undefined;
  const extHint = textOf(pick(fileEl, SELECTORS.fileExt)) || undefined;
  const sizeText = readSize(fileEl);
  const messageId = messageIdOf(fileEl);
  const ref = { el: fileEl, messageId, fileName };
  const handle: TelegramFileHandle = {
    start: () => {
      const el = relocate(ref);
      const target = pick(el, SELECTORS.clickTarget) as HTMLElement | null;
      if (!target) throw new Error('找不到 Telegram 的下载按钮（选择器 clickTarget 未命中）');
      target.click();
    },
    isDownloading: () => !!pick(relocate(ref), SELECTORS.fileProgress),
    progressText: () => readSize(relocate(ref)) ?? '',
  };
  return {
    el: fileEl,
    fileName,
    extHint,
    sizeText,
    messageId,
    key: `${chatKey()}:${messageId ?? '?'}:${fileName}:${sizeText ?? ''}`,
    handle,
  };
}

export const PAGE_CSS = `
.${BTN_CLASS} {
  display: inline-flex; align-items: center; gap: 3px;
  margin-inline-start: 8px; padding: 0 7px; height: 18px;
  border: 0; border-radius: 9px; cursor: pointer;
  background: var(--color-primary-opacity, rgba(51,144,236,.12));
  color: var(--color-primary, #3390ec);
  font: 500 11.5px/18px inherit; font-family: inherit; vertical-align: 1px;
  white-space: nowrap; user-select: none; transition: filter .15s, background .15s;
}
.${BTN_CLASS}:hover { background: var(--color-primary-opacity-hover, rgba(51,144,236,.25)); }
.${BTN_CLASS}:focus-visible { outline: 2px solid var(--color-primary, #3390ec); outline-offset: 1px; }
.${BTN_CLASS} svg { width: 12px; height: 12px; }
.message-content.own .${BTN_CLASS}, .own .${BTN_CLASS} {
  background: var(--color-accent-own-opacity, rgba(79,174,78,.14)); color: var(--color-accent-own, #4fae4e);
}
`;

const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';

const STOP_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'dblclick'] as const;

function makeButton(onActivate: (btn: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = BTN_CLASS;
  b.title = '用 TG Web Preview 预览';
  b.innerHTML = `${EYE}<span>预览</span>`;
  for (const t of STOP_EVENTS) b.addEventListener(t, (e) => e.stopPropagation());
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onActivate(b);
  });
  b.addEventListener('contextmenu', (e) => e.stopPropagation());
  return b;
}

function mountButton(fileEl: Element, onPreview: (ctx: FileContext) => void) {
  const existing = fileEl.querySelector(`.${BTN_CLASS}`);
  if (existing) return;
  const mount = pick(fileEl, SELECTORS.buttonMount);
  if (!mount) return;
  // skip files that are still uploading (no name yet)
  if (!readFileName(fileEl)) return;
  const btn = makeButton(() => {
    const ctx = buildContext(fileEl);
    if (ctx) onPreview(ctx);
  });
  mount.append(btn);
  fileEl.setAttribute(MARK, '1');
}

/** Watch the whole document for file attachments and decorate them. */
export function startObserver(onPreview: (ctx: FileContext) => void): () => void {
  const queue = new Set<Element>();
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const roots = Array.from(queue);
    queue.clear();
    for (const r of roots) {
      if (!r.isConnected) continue;
      if (matchesAny(r, SELECTORS.fileRoot)) mountButton(r, onPreview);
      for (const f of pickAll(r, SELECTORS.fileRoot)) mountButton(f, onPreview);
    }
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(flush, { timeout: 300 });
    else setTimeout(flush, 100);
  };
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (n.nodeType === 1) queue.add(n as Element);
      }
      // Telegram re-renders the subtitle (e.g. progress text) and may drop our button
      if (r.type === 'childList' && r.target.nodeType === 1 && r.removedNodes.length) {
        const f = closest(r.target as Element, SELECTORS.fileRoot);
        if (f) queue.add(f);
      }
    }
    if (queue.size) schedule();
  });
  mo.observe(document.body, { childList: true, subtree: true });
  queue.add(document.body);
  schedule();
  return () => mo.disconnect();
}

/** Read-only diagnostics: which selectors match on the current page. */
export function runDiagnostics(): Record<string, unknown> {
  const files = pickAll(document, SELECTORS.fileRoot);
  const perSelector: Record<string, number> = {};
  for (const [k, list] of Object.entries(SELECTORS)) {
    if (k.startsWith('theme')) continue;
    for (const sel of list as readonly string[]) {
      if (sel === ':scope') continue;
      try {
        perSelector[`${k}: ${sel}`] = document.querySelectorAll(sel).length;
      } catch {
        perSelector[`${k}: ${sel}`] = -1;
      }
    }
  }
  const rows = files.slice(0, 30).map((f) => {
    const ctx = buildContext(f);
    return {
      name: ctx?.fileName,
      ext: ctx?.extHint,
      size: ctx?.sizeText,
      messageId: ctx?.messageId ?? '(未找到)',
      clickTarget: !!pick(f, SELECTORS.clickTarget),
      button: !!f.querySelector(`.${BTN_CLASS}`),
    };
  });
  return {
    files: files.length,
    rows,
    perSelector,
    htmlClass: document.documentElement.className,
  };
}
