import { escapeHtml, HIGHLIGHT_MAX_CHARS, hasLanguage, highlightCode, splitHighlightedLines } from '../core/highlight';

/** Above this many lines the view switches to virtual scrolling (fixed row height, no wrap). */
export const VIRTUAL_THRESHOLD = 4000;
const ROW_H = 20;
const OVERSCAN = 60;

export interface CodeViewOpts {
  language?: string;
  wrap: boolean;
  /** the scrolling element (overlay body) */
  scroller: HTMLElement;
  onCleanup: (fn: () => void) => void;
}

export interface CodeViewHandle {
  /** false when wrapping is not supported (virtual mode) */
  canWrap: boolean;
  setWrap(wrap: boolean): void;
  lineCount: number;
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export function stripAnsi(s: string): string {
  return s.includes('\x1b') ? s.replace(ANSI_RE, '') : s;
}

export function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function rowHtml(no: number, html: string): string {
  return `<div class="cl"><span class="ln">${no}</span><span class="lc">${html || ' '}</span></div>`;
}

export function renderCodeView(container: HTMLElement, rawText: string, opts: CodeViewOpts): CodeViewHandle {
  const text = stripAnsi(rawText);
  const lines = splitLines(text);
  const n = lines.length;
  const digits = String(n).length;
  const highlight = hasLanguage(opts.language) && text.length <= HIGHLIGHT_MAX_CHARS;

  let htmlLines: string[] | undefined;
  if (highlight) htmlLines = splitHighlightedLines(highlightCode(text, opts.language));
  const lineHtml = (i: number) => (htmlLines ? htmlLines[i] ?? '' : escapeHtml(lines[i]));

  const code = document.createElement('div');
  code.className = 'code';
  code.style.setProperty('--ln-w', `calc(${digits}ch + 22px)`);

  if (n <= VIRTUAL_THRESHOLD) {
    let html = '';
    for (let i = 0; i < n; i++) html += rowHtml(i + 1, lineHtml(i));
    code.innerHTML = html;
    code.classList.toggle('wrap', opts.wrap);
    container.append(code);
    return { canWrap: true, lineCount: n, setWrap: (w) => code.classList.toggle('wrap', w) };
  }

  // ---- virtual mode ----
  let maxLen = 0;
  for (let i = 0; i < n; i++) if (lines[i].length > maxLen) maxLen = lines[i].length;
  const list = document.createElement('div');
  list.className = 'vlist';
  list.style.height = `${n * ROW_H + 24}px`;
  list.style.minWidth = `calc(${Math.min(maxLen, 4000)}ch + ${digits}ch + 80px)`;
  code.style.width = '100%';
  list.append(code);
  container.append(list);

  let start = -1;
  let end = -1;
  let raf = 0;
  const update = () => {
    raf = 0;
    const top = opts.scroller.scrollTop - list.offsetTop;
    const vis = Math.ceil(opts.scroller.clientHeight / ROW_H);
    const s = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN);
    const e = Math.min(n, s + vis + OVERSCAN * 2);
    if (s === start && e === end) return;
    // avoid re-rendering for small scrolls inside the overscan window
    if (start !== -1 && s >= start && e <= end && s - start < OVERSCAN / 2) return;
    start = s;
    end = e;
    let html = '';
    for (let i = s; i < e; i++) html += rowHtml(i + 1, lineHtml(i));
    code.innerHTML = html;
    code.style.transform = `translateY(${s * ROW_H}px)`;
  };
  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  opts.scroller.addEventListener('scroll', onScroll, { passive: true });
  const ro = new ResizeObserver(onScroll);
  ro.observe(opts.scroller);
  opts.onCleanup(() => {
    opts.scroller.removeEventListener('scroll', onScroll);
    ro.disconnect();
    if (raf) cancelAnimationFrame(raf);
  });
  update();
  return { canWrap: false, lineCount: n, setWrap: () => {} };
}
