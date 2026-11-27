import { HEADING_ID_PREFIX, REMOTE_IMG_ATTR, renderMarkdownFragment } from '../core/markdown';
import { ICONS } from '../ui/icons';

export interface MarkdownViewOpts {
  scroller: HTMLElement;
  root: ShadowRoot | Document;
  onCleanup: (fn: () => void) => void;
  /** loads a remote image, resolving to a Blob (GM_xmlhttpRequest in the userscript) */
  loadImage: (url: string) => Promise<Blob>;
  copy: (text: string) => Promise<void>;
  toast: (msg: string) => void;
}

const IMG_CONCURRENCY = 4;

export function renderMarkdownView(container: HTMLElement, text: string, opts: MarkdownViewOpts): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'md-wrap';
  const article = document.createElement('article');
  article.className = 'markdown-body';
  article.append(renderMarkdownFragment(text));
  wrap.append(article);
  container.append(wrap);

  let disposed = false;
  const blobUrls: string[] = [];
  opts.onCleanup(() => {
    disposed = true;
    io.disconnect();
    for (const u of blobUrls) URL.revokeObjectURL(u);
  });

  // ---- copy buttons on code blocks ----
  for (const block of Array.from(article.querySelectorAll('.code-block'))) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-code';
    btn.title = '复制代码';
    btn.innerHTML = ICONS.copy;
    btn.addEventListener('click', async () => {
      const code = block.querySelector('code')?.textContent ?? '';
      try {
        await opts.copy(code);
        btn.innerHTML = ICONS.check;
        setTimeout(() => (btn.innerHTML = ICONS.copy), 1200);
      } catch {
        opts.toast('复制失败');
      }
    });
    block.append(btn);
  }

  // ---- in-document anchors ----
  article.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.('a');
    if (!a) return;
    const href = a.getAttribute('href') ?? '';
    if (!href.startsWith('#')) return;
    e.preventDefault();
    const raw = decodeURIComponent(href.slice(1));
    const target =
      article.querySelector(`[id="${CSS.escape(HEADING_ID_PREFIX + raw)}"]`) ??
      article.querySelector(`[id="${CSS.escape(raw)}"]`) ??
      article.querySelector(`[name="${CSS.escape(HEADING_ID_PREFIX + raw)}"]`);
    if (target) {
      target.scrollIntoView({ block: 'start', behavior: 'smooth' });
      target.classList.remove('flash');
      void (target as HTMLElement).offsetWidth;
      target.classList.add('flash');
    }
  });

  // ---- images ----
  const failBox = (img: HTMLImageElement, url: string, reason: string) => {
    const box = document.createElement('span');
    box.className = 'img-fail';
    box.innerHTML = ICONS.image;
    const label = document.createElement('span');
    const alt = img.getAttribute('alt');
    label.textContent = `${alt ? alt + ' · ' : ''}${reason}`;
    label.title = url;
    box.append(label);
    if (/^https?:/i.test(url)) {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer nofollow';
      a.textContent = '打开原图';
      box.append(a);
    }
    img.replaceWith(box);
  };

  for (const img of Array.from(article.querySelectorAll<HTMLImageElement>('img.img-unresolved'))) {
    const src = img.getAttribute('data-tgpv-unresolved') ?? '';
    failBox(img, src, src ? `相对路径图片无法显示：${src}` : '图片地址为空');
  }

  const queue: HTMLImageElement[] = [];
  let active = 0;
  const pump = () => {
    while (!disposed && active < IMG_CONCURRENCY && queue.length) {
      const img = queue.shift()!;
      const url = img.getAttribute(REMOTE_IMG_ATTR)!;
      active++;
      opts
        .loadImage(url)
        .then((blob) => {
          if (disposed) return;
          if (blob.type && !blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') {
            throw new Error(`不是图片 (${blob.type})`);
          }
          // SVG served as image is rendered by <img>, which never runs scripts.
          const u = URL.createObjectURL(blob);
          blobUrls.push(u);
          img.onload = () => img.classList.remove('img-pending');
          img.onerror = () => failBox(img, url, '图片无法解码');
          img.src = u;
        })
        .catch((err: Error) => {
          if (!disposed) failBox(img, url, `图片加载失败（${err.message || '未知错误'}）`);
        })
        .finally(() => {
          active--;
          pump();
        });
    }
  };
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        io.unobserve(en.target);
        queue.push(en.target as HTMLImageElement);
      }
      pump();
    },
    { root: opts.scroller, rootMargin: '800px 0px' },
  );
  for (const img of Array.from(article.querySelectorAll<HTMLImageElement>(`img[${REMOTE_IMG_ATTR}]`))) io.observe(img);

  return article;
}
