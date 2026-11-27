/**
 * Follow Telegram Web A's light/dark theme.
 * A sets `html.theme-dark` / `html.theme-light` (src/util/switchTheme.ts in telegram-tt).
 */
import { SELECTORS } from '../config/selectors';

export type Theme = 'light' | 'dark';

function luminance(color: string): number | undefined {
  const m = color.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/);
  if (!m) return undefined;
  if (m[4] !== undefined && Number(m[4]) === 0) return undefined;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => Number(v) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function detectTheme(doc: Document = document): Theme {
  const html = doc.documentElement;
  if (SELECTORS.themeDarkClass.some((c) => html.classList.contains(c))) return 'dark';
  if (SELECTORS.themeLightClass.some((c) => html.classList.contains(c))) return 'light';
  for (const el of [doc.body, html]) {
    if (!el) continue;
    const l = luminance(getComputedStyle(el).backgroundColor);
    if (l !== undefined) return l < 0.5 ? 'dark' : 'light';
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Telegram CSS variables we borrow (only the accent; surfaces use our own tuned palette). */
export function readAccent(doc: Document = document): string | undefined {
  const v = getComputedStyle(doc.documentElement).getPropertyValue('--color-primary').trim();
  return v || undefined;
}

export function watchTheme(cb: (t: Theme) => void): () => void {
  let last = detectTheme();
  const check = () => {
    const t = detectTheme();
    if (t !== last) {
      last = t;
      cb(t);
    }
  };
  const mo = new MutationObserver(check);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  mq?.addEventListener?.('change', check);
  return () => {
    mo.disconnect();
    mq?.removeEventListener?.('change', check);
  };
}
