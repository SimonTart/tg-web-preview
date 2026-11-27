import hljs from 'highlight.js/lib/common';

export { hljs };

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]);
}

/** Highlight limits: beyond these we fall back to plain escaped text to keep the page responsive. */
export const HIGHLIGHT_MAX_CHARS = 512 * 1024;
export const AUTO_DETECT_MAX_CHARS = 20 * 1024;

export function hasLanguage(lang?: string): lang is string {
  return !!lang && !!hljs.getLanguage(lang);
}

/**
 * Highlight `code` and return HTML (only <span class="hljs-*"> tags and escaped text).
 * Unknown language or oversized input returns escaped text.
 */
export function highlightCode(code: string, lang?: string, opts: { auto?: boolean } = {}): string {
  if (code.length > HIGHLIGHT_MAX_CHARS) return escapeHtml(code);
  try {
    if (hasLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    if (opts.auto && code.length <= AUTO_DETECT_MAX_CHARS) return hljs.highlightAuto(code).value;
  } catch {
    // fall through
  }
  return escapeHtml(code);
}

const TAG_RE = /<\/?span[^>]*>/g;

/**
 * Split highlighted HTML into lines, closing and re-opening spans that cross
 * line boundaries so every line is a self-contained HTML fragment.
 */
export function splitHighlightedLines(html: string): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  let cur = '';
  let last = 0;
  const pushText = (text: string) => {
    const parts = text.split('\n');
    for (let p = 0; p < parts.length; p++) {
      if (p > 0) {
        cur += '</span>'.repeat(stack.length);
        out.push(cur);
        cur = stack.join('');
      }
      cur += parts[p];
    }
  };
  TAG_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG_RE.exec(html))) {
    pushText(html.slice(last, m.index));
    const tag = m[0];
    if (tag.startsWith('</')) stack.pop();
    else stack.push(tag);
    cur += tag;
    last = m.index + tag.length;
  }
  pushText(html.slice(last));
  out.push(cur);
  return out;
}

export interface Range {
  start: number;
  end: number;
}

/**
 * Wrap character ranges (offsets in the *text* content) of an HTML fragment
 * with `<span class="cls">`. Entities count as one character. Wrapping is done
 * per text segment so the resulting HTML stays well-formed.
 */
export function wrapRanges(html: string, ranges: Range[], cls: string): string {
  if (!ranges.length) return html;
  let out = '';
  let pos = 0; // text offset
  let r = 0;
  let open = false;
  const openTag = `<span class="${cls}">`;
  const tokenRe = /(<[^>]+>)|(&[#a-zA-Z0-9]+;)|([^<&]+)|(&)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html))) {
    if (m[1]) {
      // tag: close our wrapper before it and re-open after, to keep nesting valid
      if (open) out += '</span>';
      out += m[1];
      if (open) out += openTag;
      continue;
    }
    const chunk = m[2] || m[4] ? [m[0]] : Array.from(m[3]);
    for (const ch of chunk) {
      while (r < ranges.length && pos >= ranges[r].end) {
        if (open) { out += '</span>'; open = false; }
        r++;
      }
      const inRange = r < ranges.length && pos >= ranges[r].start && pos < ranges[r].end;
      if (inRange && !open) { out += openTag; open = true; }
      if (!inRange && open) { out += '</span>'; open = false; }
      out += ch;
      pos += ch.length > 1 && ch.startsWith('&') ? 1 : ch.length;
    }
  }
  if (open) out += '</span>';
  return out.replace(new RegExp(`${openTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</span>`, 'g'), '');
}
