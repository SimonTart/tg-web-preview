import { countLines, decodeBytes, formatBytes } from './core/decode';
import { parseDiff } from './core/diffParse';
import { classifyByName, refineByContent, type FileTypeInfo } from './core/fileType';
import { renderCodeView } from './render/codeView';
import { renderDiffView, type DiffMode } from './render/diffView';
import { renderMarkdownView } from './render/markdownView';
import type { Overlay, ToolDef } from './ui/overlay';

export interface PreviewRequest {
  fileName: string;
  /** Telegram's extension label, used when the file name has none */
  extHint?: string;
  /** e.g. "12.3 KB" as shown by Telegram */
  sizeText?: string;
  /** obtain the file contents; may report progress text and a 0..1 ratio */
  getBlob: (onProgress: (text: string, ratio?: number) => void, signal: AbortSignal) => Promise<Blob>;
}

export interface PreviewEnv {
  overlay: Overlay;
  loadImage: (url: string) => Promise<Blob>;
  getPref: <T>(key: string, fallback: T) => T;
  setPref: <T>(key: string, value: T) => void;
  /** click an anchor without our download interception */
  saveBlob: (blob: Blob, fileName: string) => void;
}

const MARKDOWN_RENDER_LIMIT = 3 * 1024 * 1024;

const KIND_LABEL: Record<FileTypeInfo['kind'], string> = {
  markdown: 'Markdown', diff: 'Diff', code: '代码', text: '纯文本', binary: '二进制',
};

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('copy failed');
  }
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

export async function openPreview(req: PreviewRequest, env: PreviewEnv): Promise<void> {
  const { overlay } = env;
  const ac = new AbortController();
  const info = classifyByName(req.fileName, req.extHint);
  overlay.open(req.fileName, info.ext, () => ac.abort());

  if (info.kind === 'binary') {
    overlay.setMeta([req.sizeText, '二进制文件'].filter(Boolean).join(' · '));
    overlay.showMessage({
      title: '此类文件不支持预览',
      hint: `.${info.ext} 是二进制格式，无法以文本方式显示。请使用 Telegram 自带的下载或查看功能。`,
    });
    return;
  }

  const update = overlay.showLoading('正在获取文件…', req.sizeText ? `文件大小 ${req.sizeText}` : '');
  let blob: Blob;
  try {
    blob = await req.getBlob(update, ac.signal);
  } catch (err) {
    if (ac.signal.aborted) return;
    showFetchError(req, env, err as Error);
    return;
  }
  if (ac.signal.aborted) return;
  await showBlob(req.fileName, req.extHint, blob, env, ac.signal);
}

function showFetchError(req: PreviewRequest, env: PreviewEnv, err: Error) {
  env.overlay.showMessage({
    title: '无法自动获取文件内容',
    hint: `${err.message || '未知错误'}。你可以先用 Telegram 下载该文件，再选择或拖入本地文件进行预览。`,
    actions: [{ label: '重试', primary: true, onClick: () => void openPreview(req, env) }],
    onLocalFile: (f) => void showBlob(f.name || req.fileName, req.extHint, f, env, new AbortController().signal),
  });
}

/** Render an already available Blob (from Telegram or a local file). */
export async function showBlob(fileName: string, extHint: string | undefined, blob: Blob, env: PreviewEnv, signal: AbortSignal): Promise<void> {
  const { overlay } = env;
  if (!overlay.opened) overlay.open(fileName, classifyByName(fileName, extHint).ext);
  overlay.showLoading('正在解析…', formatBytes(blob.size));
  await nextFrame();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (signal.aborted) return;
  const decoded = decodeBytes(bytes);
  const download: ToolDef = { type: 'btn', icon: 'download', title: '保存原文件', onClick: () => env.saveBlob(blob, fileName) };

  if (!decoded.ok) {
    overlay.setMeta(`${formatBytes(blob.size)} · 二进制内容`);
    overlay.setTools([download]);
    overlay.showMessage({
      title: '文件内容是二进制数据，不支持预览',
      hint: '检测到不可打印字符（例如 NUL 字节），这通常意味着它不是文本文件。',
      actions: [
        {
          label: '仍然以文本查看',
          onClick: () => renderText(new TextDecoder('utf-8').decode(bytes), { kind: 'text', ext: '', tentative: false }, 'utf-8 (lossy)'),
        },
      ],
    });
    return;
  }

  const info = refineByContent(classifyByName(fileName, extHint), decoded.text);
  overlay.showLoading('正在渲染…', `${formatBytes(blob.size)} · ${countLines(decoded.text)} 行`);
  await nextFrame();
  if (signal.aborted) return;
  renderText(decoded.text, info, decoded.encoding);

  function renderText(text: string, info: FileTypeInfo, encoding: string) {
    overlay.resetContent();
    const lines = countLines(text);
    const meta = [formatBytes(blob.size), `${lines.toLocaleString()} 行`, encoding.toUpperCase(), info.language && info.kind === 'code' ? info.language : KIND_LABEL[info.kind]];
    overlay.setMeta(meta.filter(Boolean).join(' · '));
    const copy: ToolDef = {
      type: 'btn',
      icon: 'copy',
      title: '复制全文',
      onClick: () => copyText(text).then(() => overlay.toast('已复制'), () => overlay.toast('复制失败')),
    };
    const scroller = overlay.body;
    const onCleanup = (fn: () => void) => overlay.onCleanup(fn);

    if (info.kind === 'diff') {
      const parsed = parseDiff(text);
      if (!parsed.files.length) {
        renderText(text, { ...info, kind: 'text' }, encoding);
        return;
      }
      let mode = env.getPref<DiffMode>('diffMode', 'split');
      let wrap = env.getPref('diffWrap', true);
      let view: 'diff' | 'source' = 'diff';
      let handle: ReturnType<typeof renderDiffView> | undefined;
      const draw = () => {
        overlay.resetContent();
        if (view === 'diff') handle = renderDiffView(scroller, parsed, { mode, wrap, scroller, onCleanup });
        else {
          handle = undefined;
          renderCodeView(scroller, text, { language: 'diff', wrap, scroller, onCleanup });
        }
      };
      const tools = (): ToolDef[] => [
        { type: 'seg', title: '视图', value: view, options: [{ id: 'diff', label: '差异' }, { id: 'source', label: '源文件' }], onChange: (v) => { view = v as typeof view; draw(); overlay.setTools(tools()); } },
        ...(view === 'diff'
          ? [{ type: 'seg', title: '布局', value: mode, options: [{ id: 'split', label: '左右对照' }, { id: 'unified', label: '统一' }], onChange: (v: string) => { mode = v as DiffMode; env.setPref('diffMode', mode); handle?.setMode(mode); } } as ToolDef]
          : []),
        { type: 'btn', icon: 'wrap', title: '自动换行', pressed: wrap, onClick: (b) => { wrap = !wrap; env.setPref('diffWrap', wrap); b.setAttribute('aria-pressed', String(wrap)); if (handle) handle.setWrap(wrap); else draw(); } },
        copy,
        download,
      ];
      overlay.setTools(tools());
      draw();
      overlay.setFooter(`${parsed.files.length} 个文件 · +${parsed.additions} −${parsed.deletions}${parsed.commits.length ? ` · ${parsed.commits.length} 个提交` : ''}`);
      return;
    }

    if (info.kind === 'markdown') {
      let view: 'render' | 'source' = text.length > MARKDOWN_RENDER_LIMIT ? 'source' : 'render';
      let wrap = env.getPref('codeWrap', true);
      const draw = () => {
        overlay.resetContent();
        if (view === 'render') {
          renderMarkdownView(scroller, text, {
            scroller,
            root: overlay.root,
            onCleanup,
            loadImage: env.loadImage,
            copy: copyText,
            toast: (m) => overlay.toast(m),
          });
        } else {
          if (text.length > MARKDOWN_RENDER_LIMIT) {
            const n = document.createElement('div');
            n.className = 'notice';
            n.textContent = `文件较大（${formatBytes(text.length)}），已先显示源码。`;
            scroller.append(n);
          }
          renderCodeView(scroller, text, { language: 'markdown', wrap, scroller, onCleanup });
        }
      };
      const tools = (): ToolDef[] => [
        { type: 'seg', title: '视图', value: view, options: [{ id: 'render', label: '渲染' }, { id: 'source', label: '源码' }], onChange: (v) => { view = v as typeof view; overlay.setTools(tools()); draw(); } },
        ...(view === 'source'
          ? [{ type: 'btn', icon: 'wrap', title: '自动换行', pressed: wrap, onClick: (b: HTMLButtonElement) => { wrap = !wrap; env.setPref('codeWrap', wrap); b.setAttribute('aria-pressed', String(wrap)); draw(); } } as ToolDef]
          : []),
        copy,
        download,
      ];
      overlay.setTools(tools());
      draw();
      return;
    }

    // code / plain text
    let wrap = env.getPref('codeWrap', true);
    const h = renderCodeView(scroller, text, { language: info.kind === 'code' ? info.language : undefined, wrap, scroller, onCleanup });
    const tools: ToolDef[] = [];
    if (h.canWrap) {
      tools.push({ type: 'btn', icon: 'wrap', title: '自动换行', pressed: wrap, onClick: (b) => { wrap = !wrap; env.setPref('codeWrap', wrap); b.setAttribute('aria-pressed', String(wrap)); h.setWrap(wrap); } });
    } else {
      overlay.setFooter('文件行数较多，已启用虚拟滚动（不自动换行）');
    }
    tools.push(copy, download);
    overlay.setTools(tools);
  }
}
