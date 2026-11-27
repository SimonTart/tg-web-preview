import css from './styles.css?inline';
import { ICONS } from './icons';
import { detectTheme, readAccent, watchTheme, type Theme } from './theme';

export type ToolDef =
  | { type: 'seg'; options: Array<{ id: string; label: string }>; value: string; onChange: (id: string) => void; title?: string }
  | { type: 'btn'; icon: keyof typeof ICONS; title: string; pressed?: boolean; onClick: (btn: HTMLButtonElement) => void };

export interface MessageOpts {
  title: string;
  hint?: string;
  actions?: Array<{ label: string; primary?: boolean; onClick: () => void }>;
  /** show a "pick / drop a local file" zone */
  onLocalFile?: (file: File) => void;
}

const DEBUG = (() => {
  try {
    return localStorage.getItem('tgpv-debug') === '1';
  } catch {
    return false;
  }
})();

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html !== undefined) el.innerHTML = html;
  return el;
}

/**
 * The preview drawer: a Shadow DOM host fixed over the page with a mask and a
 * right-hand drawer. One instance is reused for every preview.
 */
export class Overlay {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly body: HTMLElement;
  private drawer: HTMLElement;
  private iconEl: HTMLElement;
  private nameEl: HTMLElement;
  private metaEl: HTMLElement;
  private toolsEl: HTMLElement;
  private footEl: HTMLElement;
  private toastEl: HTMLElement;
  private fullBtn: HTMLButtonElement;
  private cleanups: Array<() => void> = [];
  private onCloseCb?: () => void;
  private lastFocus: Element | null = null;
  private isOpen = false;
  private stopTheme?: () => void;
  private toastTimer?: number;

  constructor() {
    this.host = document.createElement('tgpv-preview');
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.display = 'none';
    this.root = this.host.attachShadow({ mode: DEBUG ? 'open' : 'closed' });
    const style = document.createElement('style');
    style.textContent = css;
    this.root.append(style);

    const mask = h('div', 'mask');
    mask.addEventListener('click', () => this.close());
    this.drawer = h('div', 'drawer');
    this.drawer.setAttribute('role', 'dialog');
    this.drawer.setAttribute('aria-modal', 'true');
    this.drawer.tabIndex = -1;

    const head = h('div', 'head');
    this.iconEl = h('div', 'ficon');
    const title = h('div', 'ftitle');
    this.nameEl = h('div', 'fname');
    this.metaEl = h('div', 'fmeta');
    title.append(this.nameEl, this.metaEl);
    this.toolsEl = h('div', 'tools');
    const fixed = h('div', 'tools');
    this.fullBtn = this.iconButton('expand', '全屏 (F)', () => this.toggleFull());
    const closeBtn = this.iconButton('close', '关闭 (Esc)', () => this.close());
    fixed.append(this.fullBtn, closeBtn);
    head.append(this.iconEl, title, this.toolsEl, fixed);

    this.body = h('div', 'body');
    this.footEl = h('div', 'foot');
    this.footEl.hidden = true;
    this.toastEl = h('div', 'toast');
    this.drawer.append(head, this.body, this.footEl, this.toastEl);
    this.root.append(mask, this.drawer);

    // Keep keystrokes inside the preview away from Telegram's global shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress'] as const) {
      this.host.addEventListener(type, (e) => e.stopPropagation());
    }
    this.drawer.addEventListener('keydown', (e) => this.onKey(e));
  }

  private onWindowKey = (e: KeyboardEvent) => {
    if (!this.isOpen || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.close();
  };

  private onKey(e: KeyboardEvent) {
    const t = e.composedPath()[0] as HTMLElement | undefined;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      this.toggleFull();
    } else if (e.key === 'Tab') {
      // simple focus trap
      const focusables = Array.from(this.drawer.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex="0"]'))
        .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = this.root.activeElement;
      if (e.shiftKey && (active === first || active === this.drawer)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  iconButton(icon: keyof typeof ICONS, title: string, onClick: (b: HTMLButtonElement) => void, pressed?: boolean): HTMLButtonElement {
    const b = h('button', 'ibtn', ICONS[icon]);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', () => onClick(b));
    return b;
  }

  private applyTheme(t: Theme) {
    this.host.setAttribute('data-theme', t);
    const accent = readAccent();
    if (accent) this.host.style.setProperty('--tp-accent', accent);
    else this.host.style.removeProperty('--tp-accent');
  }

  get opened(): boolean {
    return this.isOpen;
  }

  open(fileName: string, ext: string, onClose?: () => void): void {
    if (this.isOpen) this.resetContent();
    this.onCloseCb?.();
    this.onCloseCb = onClose;
    if (!this.host.isConnected) document.body.append(this.host);
    this.applyTheme(detectTheme());
    this.stopTheme?.();
    this.stopTheme = watchTheme((t) => this.applyTheme(t));
    this.nameEl.textContent = fileName;
    this.nameEl.title = fileName;
    this.iconEl.textContent = (ext || 'file').slice(0, 4);
    this.metaEl.textContent = '';
    this.setTools([]);
    this.setFooter('');
    if (!this.isOpen) this.lastFocus = document.activeElement;
    this.isOpen = true;
    this.host.style.display = '';
    this.host.removeAttribute('aria-hidden');
    window.addEventListener('keydown', this.onWindowKey, true);
    requestAnimationFrame(() => {
      this.host.classList.add('open');
      this.drawer.focus({ preventScroll: true });
    });
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    window.removeEventListener('keydown', this.onWindowKey, true);
    this.stopTheme?.();
    this.stopTheme = undefined;
    this.host.classList.remove('open');
    const cb = this.onCloseCb;
    this.onCloseCb = undefined;
    cb?.();
    const done = () => {
      if (this.isOpen) return;
      this.resetContent();
      this.host.style.display = 'none';
      this.host.setAttribute('aria-hidden', 'true');
      this.drawer.classList.remove('full');
    };
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) done();
    else setTimeout(done, 260);
    if (this.lastFocus instanceof HTMLElement && this.lastFocus.isConnected) this.lastFocus.focus({ preventScroll: true });
  }

  toggleFull(): void {
    const full = this.drawer.classList.toggle('full');
    this.fullBtn.innerHTML = full ? ICONS.shrink : ICONS.expand;
    this.fullBtn.title = full ? '退出全屏 (F)' : '全屏 (F)';
  }

  /** Register a cleanup that runs when content is replaced or the drawer closes. */
  onCleanup(fn: () => void): void {
    this.cleanups.push(fn);
  }

  resetContent(): void {
    const fns = this.cleanups.splice(0);
    for (const fn of fns) {
      try {
        fn();
      } catch (e) {
        console.warn('[tgpv] cleanup failed', e);
      }
    }
    this.body.replaceChildren();
    this.body.classList.remove('no-scroll');
    this.body.scrollTop = 0;
  }

  setMeta(text: string): void {
    this.metaEl.textContent = text;
    this.metaEl.title = text;
  }

  setFooter(text: string): void {
    this.footEl.textContent = text;
    this.footEl.hidden = !text;
  }

  setTools(tools: ToolDef[]): void {
    this.toolsEl.replaceChildren();
    for (const t of tools) {
      if (t.type === 'seg') {
        const seg = h('div', 'seg');
        seg.setAttribute('role', 'group');
        if (t.title) seg.title = t.title;
        for (const o of t.options) {
          const b = h('button');
          b.type = 'button';
          b.textContent = o.label;
          b.setAttribute('aria-pressed', String(o.id === t.value));
          b.addEventListener('click', () => {
            for (const x of Array.from(seg.children)) x.setAttribute('aria-pressed', String(x === b));
            t.onChange(o.id);
          });
          seg.append(b);
        }
        this.toolsEl.append(seg);
      } else {
        this.toolsEl.append(this.iconButton(t.icon, t.title, t.onClick, t.pressed));
      }
    }
  }

  toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 1600);
  }

  /** Loading state with optional progress ratio (0..1). Returns an updater. */
  showLoading(title: string, detail = ''): (detail: string, ratio?: number) => void {
    this.resetContent();
    const box = h('div', 'state');
    const spin = h('div', 'spinner');
    const big = h('div', 'big');
    big.textContent = title;
    const hint = h('div', 'hint');
    hint.textContent = detail;
    const bar = h('div', 'bar');
    const fill = h('i');
    bar.append(fill);
    bar.hidden = true;
    box.append(spin, big, bar, hint);
    this.body.append(box);
    return (d: string, ratio?: number) => {
      hint.textContent = d;
      if (ratio !== undefined && Number.isFinite(ratio)) {
        bar.hidden = false;
        fill.style.width = `${Math.max(2, Math.min(100, ratio * 100))}%`;
      }
    };
  }

  showMessage(opts: MessageOpts): void {
    this.resetContent();
    const box = h('div', 'state');
    box.innerHTML = ICONS.file.replace('<svg', '<svg width="40" height="40" style="opacity:.5"');
    const big = h('div', 'big');
    big.textContent = opts.title;
    box.append(big);
    if (opts.hint) {
      const hint = h('div', 'hint');
      hint.textContent = opts.hint;
      box.append(hint);
    }
    if (opts.actions?.length) {
      const row = h('div');
      row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:center';
      for (const a of opts.actions) {
        const b = h('button', a.primary ? 'btn primary' : 'btn');
        b.type = 'button';
        b.textContent = a.label;
        b.addEventListener('click', a.onClick);
        row.append(b);
      }
      box.append(row);
    }
    if (opts.onLocalFile) box.append(this.dropZone(opts.onLocalFile));
    this.body.append(box);
  }

  private dropZone(onFile: (f: File) => void): HTMLElement {
    const zone = h('div', 'drop');
    const input = h('input');
    input.type = 'file';
    input.hidden = true;
    const pickBtn = h('button', 'btn');
    pickBtn.type = 'button';
    pickBtn.textContent = '选择本地文件';
    pickBtn.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (f) onFile(f);
    });
    const txt = h('span');
    txt.textContent = ' 或把文件拖到这里';
    zone.append(pickBtn, txt, input);
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('over');
      const f = e.dataTransfer?.files?.[0];
      if (f) onFile(f);
    });
    return zone;
  }
}

let instance: Overlay | undefined;
export function getOverlay(): Overlay {
  instance ??= new Overlay();
  return instance;
}
