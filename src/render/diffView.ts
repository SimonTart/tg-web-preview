import { displayPath, toSplitRows, type DiffFile, type DiffHunk, type DiffLine, type ParsedDiff } from '../core/diffParse';
import { classifyByName } from '../core/fileType';
import { escapeHtml, hasLanguage, highlightCode, splitHighlightedLines, wrapRanges, type Range } from '../core/highlight';
import { wordDiffRanges } from '../core/wordDiff';
import { ICONS } from '../ui/icons';

export type DiffMode = 'split' | 'unified';

export interface DiffViewOpts {
  mode: DiffMode;
  wrap: boolean;
  scroller: HTMLElement;
  onCleanup: (fn: () => void) => void;
}

export interface DiffViewHandle {
  setMode(mode: DiffMode): void;
  setWrap(wrap: boolean): void;
}

/** rows rendered per batch; further hunks render on demand as the user scrolls */
const ROW_BUDGET = 600;
/** files with more changed lines than this start as "load diff" placeholders */
const LARGE_FILE_LINES = 3000;
/** skip syntax highlighting when a file's diff text exceeds this */
const HIGHLIGHT_FILE_CHARS = 300 * 1024;
const GENERATED_RE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|\.min\.(js|css)$|\.map$/;

const STATUS_LABEL: Record<DiffFile['status'], string> = {
  modified: '修改', added: '新增', deleted: '删除', renamed: '重命名', copied: '复制',
};
const STATUS_LETTER: Record<DiffFile['status'], string> = {
  modified: 'M', added: 'A', deleted: 'D', renamed: 'R', copied: 'C',
};

interface PreparedHunk {
  hunk: DiffHunk;
  html: Map<DiffLine, string>;
}

/** Highlight a hunk per side (keeps multi-line constructs intact) and apply word-level marks. */
function prepareHunk(hunk: DiffHunk, language: string | undefined): PreparedHunk {
  const oldLines: DiffLine[] = [];
  const newLines: DiffLine[] = [];
  for (const l of hunk.lines) {
    if (l.type !== 'add') oldLines.push(l);
    if (l.type !== 'del') newLines.push(l);
  }
  const html = new Map<DiffLine, string>();
  const side = (list: DiffLine[]) => {
    if (!list.length) return;
    if (language) {
      const out = splitHighlightedLines(highlightCode(list.map((l) => l.content).join('\n'), language));
      list.forEach((l, i) => html.set(l, out[i] ?? escapeHtml(l.content)));
    } else {
      for (const l of list) html.set(l, escapeHtml(l.content));
    }
  };
  side(oldLines);
  // context lines: the new-side highlight wins (identical text anyway)
  side(newLines);

  for (const row of toSplitRows(hunk.lines)) {
    if (row.left?.type === 'del' && row.right?.type === 'add') {
      const r = wordDiffRanges(row.left.content, row.right.content);
      if (r) {
        mark(html, row.left, r.old, 'wd');
        mark(html, row.right, r.new, 'wa');
      }
    }
  }
  return { hunk, html };
}

function mark(html: Map<DiffLine, string>, line: DiffLine, ranges: Range[], cls: string) {
  if (!ranges.length) return;
  html.set(line, wrapRanges(html.get(line) ?? '', ranges, cls));
}

const nonl = (l?: DiffLine) => (l?.noNewline ? '<span class="nonl" title="文件末尾没有换行符">⊘</span>' : '');
const cell = (s: string) => s || ' ';

function hunkHeaderRow(h: DiffHunk, mode: DiffMode): string {
  const range = `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`;
  const section = h.section ? `<span class="hc">${escapeHtml(h.section)}</span>` : '';
  const left = mode === 'split' ? 1 : 2;
  const right = mode === 'split' ? 3 : 2;
  return `<tr class="hunk" title="点击折叠/展开此块"><td class="n" colspan="${left}">${ICONS.chevron}</td><td class="c" colspan="${right}">${escapeHtml(range)}${section}</td></tr>`;
}

function unifiedRows(p: PreparedHunk): string {
  let s = '';
  for (const l of p.hunk.lines) {
    const sign = l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' ';
    const cls = l.type === 'ctx' ? '' : ` class="${l.type}"`;
    s += `<tr${cls}><td class="n">${l.oldNo ?? ''}</td><td class="n">${l.newNo ?? ''}</td><td class="m">${sign}</td><td class="c">${cell(p.html.get(l) ?? '')}${nonl(l)}</td></tr>`;
  }
  return s;
}

function splitRows(p: PreparedHunk): string {
  let s = '';
  for (const row of toSplitRows(p.hunk.lines)) {
    const { left, right } = row;
    const lt = left ? (left.type === 'ctx' ? '' : ' del') : ' empty';
    const rt = right ? (right.type === 'ctx' ? '' : ' add') : ' empty';
    s +=
      `<tr><td class="n${lt}">${left?.oldNo ?? ''}</td><td class="c l${lt}">${left ? cell(p.html.get(left) ?? '') + nonl(left) : ''}</td>` +
      `<td class="n${rt}">${right?.newNo ?? ''}</td><td class="c${rt}">${right ? cell(p.html.get(right) ?? '') + nonl(right) : ''}</td></tr>`;
  }
  return s;
}

function colgroup(mode: DiffMode): string {
  return mode === 'split'
    ? '<colgroup><col class="n"><col><col class="n"><col></colgroup>'
    : '<colgroup><col class="n"><col class="n"><col class="m"><col></colgroup>';
}

function statBlocks(a: number, d: number): string {
  const total = a + d;
  if (!total) return '';
  const blocks = 5;
  let na = Math.round((a / total) * blocks);
  let nd = Math.round((d / total) * blocks);
  if (a && !na) na = 1;
  if (d && !nd) nd = 1;
  while (na + nd > blocks) na > nd ? na-- : nd--;
  return `<span class="blocks">${'<i class="a"></i>'.repeat(na)}${'<i class="d"></i>'.repeat(nd)}${'<i></i>'.repeat(blocks - na - nd)}</span>`;
}

function maxLineNo(f: DiffFile): number {
  let m = 0;
  for (const h of f.hunks) m = Math.max(m, h.oldStart + h.oldLines, h.newStart + h.newLines);
  return m;
}

export function renderDiffView(container: HTMLElement, parsed: ParsedDiff, opts: DiffViewOpts): DiffViewHandle {
  let mode = opts.mode;
  const root = document.createElement('div');
  root.className = 'diff';
  root.classList.toggle('wrap', opts.wrap);
  container.append(root);

  const collapsed = new Set<number>();
  const forced = new Set<number>(); // large files the user chose to load
  parsed.files.forEach((f, i) => {
    if (GENERATED_RE.test(f.newPath) && f.additions + f.deletions > 50) collapsed.add(i);
  });

  let io: IntersectionObserver | undefined;
  opts.onCleanup(() => io?.disconnect());

  const renderBody = (f: DiffFile, idx: number, body: HTMLElement) => {
    body.replaceChildren();
    body.style.minHeight = '';
    const msg = (text: string, btn?: { label: string; onClick: () => void }) => {
      const d = document.createElement('div');
      d.className = 'dmsg';
      d.textContent = text;
      if (btn) {
        const b = document.createElement('button');
        b.className = 'btn';
        b.type = 'button';
        b.textContent = btn.label;
        b.addEventListener('click', btn.onClick);
        d.append(b);
      }
      body.append(d);
    };
    if (f.isBinary) return msg('二进制文件，不显示差异内容');
    if (!f.hunks.length) {
      if (f.oldMode && f.newMode) return msg(`文件权限变更：${f.oldMode} → ${f.newMode}`);
      if (f.status === 'renamed') return msg('仅重命名，内容未改变');
      return msg(f.status === 'added' ? '新增空文件' : f.status === 'deleted' ? '删除空文件' : '没有内容差异');
    }
    const changed = f.additions + f.deletions;
    if (changed > LARGE_FILE_LINES && !forced.has(idx)) {
      return msg(`此文件改动较大（${changed} 行），为保证流畅已暂不渲染。`, {
        label: '加载差异',
        onClick: () => {
          forced.add(idx);
          renderBody(f, idx, body);
        },
      });
    }

    const info = classifyByName(f.newPath || f.oldPath);
    const totalChars = f.hunks.reduce((s, h) => s + h.lines.reduce((t, l) => t + l.content.length, 0), 0);
    const lang = info.kind === 'code' || info.kind === 'markdown' ? info.language ?? (info.kind === 'markdown' ? 'markdown' : undefined) : undefined;
    const language = hasLanguage(lang) && totalChars <= HIGHLIGHT_FILE_CHARS ? lang : undefined;

    const table = document.createElement('table');
    table.className = `dt ${mode}`;
    table.style.setProperty('--num-w', `calc(${String(maxLineNo(f)).length}ch + 22px)`);
    table.innerHTML = colgroup(mode);
    body.append(table);

    let next = 0;
    const renderBatch = () => {
      let rows = 0;
      while (next < f.hunks.length && (rows < ROW_BUDGET || rows === 0)) {
        const h = f.hunks[next++];
        const tb = document.createElement('tbody');
        tb.innerHTML = hunkHeaderRow(h, mode) + (mode === 'split' ? splitRows(prepareHunk(h, language)) : unifiedRows(prepareHunk(h, language)));
        table.append(tb);
        rows += h.lines.length + 1;
      }
      if (next < f.hunks.length) {
        const remaining = f.hunks.slice(next).reduce((s, h) => s + h.lines.length, 0);
        const more = document.createElement('tbody');
        more.innerHTML = `<tr class="more"><td colspan="4"><button class="btn" type="button">显示剩余 ${remaining} 行</button></td></tr>`;
        table.append(more);
        const go = () => {
          moreIo.disconnect();
          more.remove();
          renderBatch();
        };
        more.querySelector('button')!.addEventListener('click', go);
        const moreIo = new IntersectionObserver((en) => en.some((e) => e.isIntersecting) && go(), {
          root: opts.scroller,
          rootMargin: '600px 0px',
        });
        moreIo.observe(more);
        opts.onCleanup(() => moreIo.disconnect());
      }
    };
    renderBatch();
  };

  const render = () => {
    io?.disconnect();
    root.replaceChildren();
    const { files, commits } = parsed;

    // summary
    const sum = document.createElement('div');
    sum.className = 'dsum';
    sum.innerHTML =
      `<span><b>${files.length}</b> 个文件变更</span>` +
      `<span><span class="n-add">+${parsed.additions}</span>&nbsp;<span class="n-del">−${parsed.deletions}</span></span>` +
      '<span class="sp"></span>';
    const mkBtn = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.className = 'btn';
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', fn);
      sum.append(b);
    };
    mkBtn('全部折叠', () => setAll(true));
    mkBtn('全部展开', () => setAll(false));
    root.append(sum);

    for (const c of commits) {
      const card = document.createElement('div');
      card.className = 'commit';
      const subj = document.createElement('div');
      subj.className = 'subj';
      subj.textContent = c.subject || '(无标题提交)';
      const who = document.createElement('div');
      who.className = 'who';
      who.innerHTML = [c.author && escapeHtml(c.author), c.date && escapeHtml(c.date), c.hash && `<code>${escapeHtml(c.hash.slice(0, 10))}</code>`]
        .filter(Boolean)
        .join(' · ');
      card.append(subj, who);
      if (c.body) {
        const pre = document.createElement('pre');
        pre.textContent = c.body;
        card.append(pre);
      }
      root.append(card);
    }

    const cards: HTMLElement[] = [];
    if (files.length > 1) {
      const list = document.createElement('ul');
      list.className = 'flist';
      files.forEach((f, i) => {
        const li = document.createElement('li');
        const color = f.status === 'added' ? 'n-add' : f.status === 'deleted' ? 'n-del' : '';
        li.innerHTML =
          `<span class="st ${color}" title="${STATUS_LABEL[f.status]}">${STATUS_LETTER[f.status]}</span>` +
          `<span class="p" title="${escapeHtml(displayPath(f))}"><bdi>${escapeHtml(displayPath(f))}</bdi></span>` +
          `<span class="st"><span class="n-add">+${f.additions}</span> <span class="n-del">−${f.deletions}</span></span>`;
        li.addEventListener('click', () => {
          collapsed.delete(i);
          cards[i].classList.remove('collapsed');
          cards[i].scrollIntoView({ block: 'start' });
        });
        list.append(li);
      });
      root.append(list);
    }

    io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (!en.isIntersecting) continue;
          const card = en.target as HTMLElement;
          io!.unobserve(card);
          const idx = Number(card.dataset.idx);
          renderBody(files[idx], idx, card.querySelector('.dbody') as HTMLElement);
        }
      },
      { root: opts.scroller, rootMargin: '1200px 0px' },
    );

    files.forEach((f, i) => {
      const card = document.createElement('section');
      card.className = 'dfile';
      card.dataset.idx = String(i);
      if (collapsed.has(i)) card.classList.add('collapsed');
      const head = document.createElement('div');
      head.className = 'dhead';
      const tog = document.createElement('button');
      tog.type = 'button';
      tog.className = 'ibtn tog';
      tog.title = '折叠/展开文件';
      tog.innerHTML = ICONS.chevron;
      tog.addEventListener('click', () => {
        const c = card.classList.toggle('collapsed');
        if (c) collapsed.add(i);
        else collapsed.delete(i);
      });
      const path = document.createElement('span');
      path.className = 'dpath';
      path.textContent = displayPath(f);
      path.title = displayPath(f);
      head.append(tog, path);
      if (f.status !== 'modified') {
        const b = document.createElement('span');
        b.className = `badge ${f.status}`;
        b.textContent = STATUS_LABEL[f.status] + (f.similarity !== undefined && f.status !== 'added' ? ` ${f.similarity}%` : '');
        head.append(b);
      }
      if (f.oldMode && f.newMode && f.oldMode !== f.newMode) {
        const b = document.createElement('span');
        b.className = 'badge';
        b.textContent = `${f.oldMode} → ${f.newMode}`;
        head.append(b);
      }
      if (f.isBinary) {
        const b = document.createElement('span');
        b.className = 'badge';
        b.textContent = '二进制';
        head.append(b);
      }
      const stat = document.createElement('span');
      stat.className = 'dstat';
      stat.innerHTML = `<span class="n-add">+${f.additions}</span><span class="n-del">−${f.deletions}</span>${statBlocks(f.additions, f.deletions)}`;
      head.append(stat);

      const body = document.createElement('div');
      body.className = 'dbody';
      const est = Math.min(ROW_BUDGET, f.hunks.reduce((s, h) => s + h.lines.length + 1, 0));
      body.style.minHeight = `${Math.max(1, est) * 20}px`;
      card.append(head, body);
      root.append(card);
      cards.push(card);
      io!.observe(card);
    });
  };

  const setAll = (fold: boolean) => {
    root.querySelectorAll<HTMLElement>('.dfile').forEach((card) => {
      const i = Number(card.dataset.idx);
      card.classList.toggle('collapsed', fold);
      if (fold) collapsed.add(i);
      else collapsed.delete(i);
    });
    if (!fold) root.querySelectorAll('tbody.folded').forEach((tb) => tb.classList.remove('folded'));
  };

  // hunk folding (event delegation)
  root.addEventListener('click', (e) => {
    const tr = (e.target as Element).closest?.('tr.hunk');
    if (!tr) return;
    if (window.getSelection()?.toString()) return;
    tr.parentElement?.classList.toggle('folded');
  });

  render();

  return {
    setMode(m) {
      if (m === mode) return;
      mode = m;
      // keep the file currently at the top of the viewport in place
      const top = opts.scroller.getBoundingClientRect().top;
      const anchor = Array.from(root.querySelectorAll<HTMLElement>('.dfile')).find((c) => c.getBoundingClientRect().bottom > top + 50);
      const idx = anchor?.dataset.idx;
      render();
      if (idx !== undefined) root.querySelector<HTMLElement>(`.dfile[data-idx="${idx}"]`)?.scrollIntoView({ block: 'start' });
    },
    setWrap(w) {
      root.classList.toggle('wrap', w);
    },
  };
}
