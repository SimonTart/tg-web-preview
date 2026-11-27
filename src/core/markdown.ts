import { Marked, type Tokens } from 'marked';
import createDOMPurify, { type Config, type DOMPurify } from 'dompurify';
import { escapeHtml, highlightCode, hasLanguage } from './highlight';

export const HEADING_ID_PREFIX = 'user-content-';
/** attribute that carries the original remote image URL; the view loads it via GM_xmlhttpRequest */
export const REMOTE_IMG_ATTR = 'data-tgpv-src';

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
}

const LANG_ALIASES: Record<string, string> = {
  sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', js: 'javascript', ts: 'typescript',
  py: 'python', rb: 'ruby', yml: 'yaml', html: 'xml', vue: 'xml', svg: 'xml', 'c++': 'cpp', 'c#': 'csharp',
  cs: 'csharp', kt: 'kotlin', rs: 'rust', md: 'markdown', patch: 'diff', golang: 'go', jsonc: 'json',
  objc: 'objectivec', ps: 'powershell', ps1: 'powershell', dockerfile: 'dockerfile', toml: 'ini',
};

function normalizeLang(lang: string | undefined): string | undefined {
  if (!lang) return undefined;
  const l = lang.trim().split(/\s+/)[0].toLowerCase();
  return LANG_ALIASES[l] ?? l;
}

function createMarked(): Marked {
  const slugCounts = new Map<string, number>();
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    hooks: {
      preprocess(src) {
        slugCounts.clear();
        return src;
      },
    },
    renderer: {
      code({ text, lang }: Tokens.Code) {
        const language = normalizeLang(lang);
        const body = text.length > 200 * 1024 ? escapeHtml(text) : highlightCode(text, language, { auto: !language });
        const label = lang ? `<span class="code-lang">${escapeHtml(lang.split(/\s+/)[0])}</span>` : '';
        const cls = hasLanguage(language) ? ` language-${escapeHtml(language)}` : '';
        return `<div class="code-block">${label}<pre><code class="hljs${cls}">${body}</code></pre></div>\n`;
      },
      heading({ tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        let slug = slugify(inner) || 'section';
        const n = slugCounts.get(slug) ?? 0;
        slugCounts.set(slug, n + 1);
        if (n > 0) slug = `${slug}-${n}`;
        const id = HEADING_ID_PREFIX + slug;
        return `<h${depth} id="${escapeHtml(id)}"><a class="anchor" href="#${escapeHtml(slug)}" aria-hidden="true">#</a>${inner}</h${depth}>\n`;
      },
    },
  });
  return marked;
}

const PURIFY_CONFIG: Config = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ['style', 'form', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'link', 'meta',
    'script', 'noscript', 'template', 'button', 'select', 'textarea', 'audio', 'video', 'source', 'track', 'dialog'],
  FORBID_ATTR: ['style', 'srcset', 'action', 'formaction', 'background', 'ping', 'autofocus'],
  ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#|data:image\/(?:png|gif|jpe?g|webp|bmp);base64,|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  ADD_ATTR: ['target'],
  ALLOW_DATA_ATTR: false,
  SANITIZE_NAMED_PROPS: true,
};

function installHooks(purify: DOMPurify) {
  purify.addHook('uponSanitizeElement', (node, data) => {
    // keep svg out entirely (USE_PROFILES html already drops it, this is belt and braces)
    if (data.tagName === 'svg' || data.tagName === 'math') node.parentNode?.removeChild(node);
  });
  purify.addHook('afterSanitizeAttributes', (node) => {
    const el = node as Element;
    const tag = el.tagName?.toLowerCase();
    if (tag === 'a') {
      const href = el.getAttribute('href') ?? '';
      if (href.startsWith('#')) {
        el.removeAttribute('target');
      } else if (href) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer nofollow');
      }
    } else if (tag === 'img') {
      const src = (el.getAttribute('src') ?? '').trim();
      el.setAttribute('loading', 'lazy');
      el.setAttribute('referrerpolicy', 'no-referrer');
      if (/^https?:\/\//i.test(src)) {
        el.setAttribute(REMOTE_IMG_ATTR, src);
        el.removeAttribute('src');
        el.classList.add('img-pending');
      } else if (/^data:image\//i.test(src)) {
        // allowed by the URI regexp; displayed directly
      } else {
        if (src) el.setAttribute('data-tgpv-unresolved', src);
        el.removeAttribute('src');
        el.classList.add('img-unresolved');
      }
    } else if (tag === 'input') {
      if ((el.getAttribute('type') ?? '').toLowerCase() !== 'checkbox') {
        el.parentNode?.removeChild(el);
      } else {
        el.setAttribute('disabled', '');
      }
    }
    if (el.hasAttribute?.('target') && tag !== 'a') el.removeAttribute('target');
  });
}

let cached: { marked: Marked; purify: DOMPurify; win: Window } | undefined;

function getEngine(win: Window) {
  if (!cached || cached.win !== win) {
    const purify = createDOMPurify(win as unknown as Parameters<typeof createDOMPurify>[0]);
    installHooks(purify);
    cached = { marked: createMarked(), purify, win };
  }
  return cached;
}

/** Markdown -> raw (unsanitized) HTML. Exposed for tests only. */
export function markdownToUnsafeHtml(text: string): string {
  return createMarked().parse(text, { async: false }) as string;
}

/** Markdown -> sanitized HTML string. */
export function renderMarkdown(text: string, win: Window = window): string {
  const { marked, purify } = getEngine(win);
  const raw = marked.parse(text, { async: false }) as string;
  return purify.sanitize(raw, { ...PURIFY_CONFIG, RETURN_TRUSTED_TYPE: false }) as unknown as string;
}

/** Markdown -> sanitized DocumentFragment (no second HTML parse, avoids mXSS). */
export function renderMarkdownFragment(text: string, win: Window = window): DocumentFragment {
  const { marked, purify } = getEngine(win);
  const raw = marked.parse(text, { async: false }) as string;
  return purify.sanitize(raw, { ...PURIFY_CONFIG, RETURN_DOM_FRAGMENT: true }) as unknown as DocumentFragment;
}
