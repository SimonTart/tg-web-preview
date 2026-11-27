/**
 * Demo: mock Telegram Web A chat with file messages. Clicking a file icon runs a
 * fake version of Telegram's download flow (spinner, "x / y" progress text, then
 * util/download.ts style <a download>.click()), which the real userscript intercepts.
 */
import { menu } from './gm-shim';
import '../src/main';

interface DemoFile {
  name: string;
  ext: string;
  color?: string;
  own?: boolean;
  text?: string;
  load: () => Promise<Blob>;
}

const fromUrl = (url: string, transform?: (s: string) => string) => async () => {
  const r = await fetch(url);
  if (!transform) return r.blob();
  return new Blob([transform(await r.text())], { type: 'text/plain' });
};

function bigLog(lines: number): Blob {
  const levels = ['INFO', 'DEBUG', 'WARN', 'ERROR'];
  const parts: string[] = [];
  for (let i = 0; i < lines; i++) {
    const lv = levels[i % 7 === 0 ? 2 : i % 13 === 0 ? 3 : i % 3 === 0 ? 1 : 0];
    parts.push(`2026-11-27T10:${String(Math.floor(i / 6000) % 60).padStart(2, '0')}:${String(Math.floor(i / 100) % 60).padStart(2, '0')}.${String(i % 1000).padStart(3, '0')} ${lv.padEnd(5)} [worker-${i % 8}] request id=${(i * 2654435761) >>> 0} path=/api/v1/items/${i} took=${(i * 7) % 900}ms`);
  }
  return new Blob([parts.join('\n')], { type: 'text/plain' });
}

function bigDiff(files: number, linesInBig: number): Blob {
  let s = '';
  for (let f = 0; f < files; f++) {
    const n = f === 3 ? linesInBig : 12;
    s += `diff --git a/pkg/module${f}/handler.go b/pkg/module${f}/handler.go\nindex abc${f}..def${f} 100644\n--- a/pkg/module${f}/handler.go\n+++ b/pkg/module${f}/handler.go\n`;
    s += `@@ -1,${n + 2} +1,${n + 2} @@ package module${f}\n package module${f}\n \n`;
    for (let i = 0; i < n; i++) {
      if (i % 4 === 1) s += `-func Handle${i}(w http.ResponseWriter, r *http.Request) { log.Println("old ${i}") }\n+func Handle${i}(w http.ResponseWriter, r *http.Request) { log.Printf("new %d", ${i}) }\n`;
      else s += ` // line ${i} unchanged context in module ${f}\n`;
    }
    // balance counts: each changed pair counts 1 old + 1 new, context counts both
  }
  return new Blob([s], { type: 'text/plain' });
}

const gbkBytes = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3, 0xa3, 0xac, 0xca, 0xc0, 0xbd, 0xe7, 0x0a, 0x47, 0x42, 0x4b, 0x20, 0xb1, 0xe0, 0xc2, 0xeb, 0xb5, 0xc4, 0xce, 0xc4, 0xb1, 0xbe, 0x0a]);

const FILES: DemoFile[] = [
  { name: 'fix-login.patch', ext: 'patch', color: 'orange', text: '修了登录跳转的问题，帮忙看下', load: fromUrl('./samples/fix-login.patch') },
  { name: 'README.md', ext: 'md', own: true, load: fromUrl('./samples/README.sample.md', (s) => s.replaceAll('{{ORIGIN}}', location.origin)) },
  { name: 'session.ts', ext: 'ts', load: fromUrl('./samples/session.ts') },
  { name: 'server-2026-11-27.log', ext: 'log', color: 'green', text: '20 万行日志（虚拟滚动）', load: async () => bigLog(200_000) },
  { name: 'big-refactor.diff', ext: 'diff', color: 'orange', text: '40 个文件，其中一个改动很大', load: async () => bigDiff(40, 4000) },
  { name: 'CHANGES', ext: '', text: '无扩展名，内容是 diff（自动嗅探）', load: fromUrl('./samples/fix-login.patch') },
  { name: 'notes-gbk.txt', ext: 'txt', own: true, load: async () => new Blob([gbkBytes]) },
  { name: 'firmware.dat', ext: 'dat', color: 'red', load: async () => new Blob([new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2, 3])]) },
  { name: 'unknown.xyz', ext: 'xyz', color: 'red', text: '未知扩展名但内容是二进制', load: async () => new Blob([new Uint8Array([1, 0, 2, 0, 3])]) },
  { name: 'screenshot.png', ext: 'png', color: 'red', load: async () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]) },
];

const fmt = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** Telegram's util/download.ts, reproduced */
function tgDownload(url: string, filename: string) {
  setTimeout(() => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.download = filename;
    link.click();
  }, 1000);
}

const list = document.getElementById('list')!;
FILES.forEach((f, i) => {
  const id = 100 + i;
  const msg = document.createElement('div');
  msg.className = `Message message-list-item${f.own ? ' own' : ''}`;
  msg.id = `message-${id}`;
  msg.dataset.messageId = String(id);
  msg.innerHTML = `<div class="message-content"><div class="File interactive">
    <div class="file-icon-container"><div class="file-icon ${f.color ?? ''}">${f.ext.length <= 4 ? `<span class="file-ext">${f.ext}</span>` : ''}</div></div>
    <div class="file-info"><div class="file-title" dir="auto" title="${f.name}">${f.name}</div>
    <div class="file-subtitle" dir="auto"><span class="size">…</span><span class="bullet"> • </span><span class="file-sender">Demo</span></div></div>
  </div>${f.text ? `<div class="text">${f.text}</div>` : ''}</div>`;
  list.append(msg);
  const sizeEl = msg.querySelector('.size')!;
  let blobP: Promise<Blob> | undefined;
  const getBlob = () => (blobP ??= f.load());
  void getBlob().then((b) => (sizeEl.textContent = fmt(b.size)));

  let downloading: number | undefined;
  const iconBox = msg.querySelector('.file-icon-container')!;
  iconBox.addEventListener('click', async () => {
    if (downloading) {
      clearInterval(downloading);
      downloading = undefined;
      iconBox.querySelector('.file-progress')?.remove();
      return;
    }
    const blob = await getBlob();
    const prog = document.createElement('div');
    prog.className = 'file-progress';
    iconBox.append(prog);
    let done = 0;
    downloading = window.setInterval(() => {
      done = Math.min(blob.size, done + Math.ceil(blob.size / 8));
      sizeEl.textContent = `${fmt(done)} / ${fmt(blob.size)}`;
      prog.textContent = `${Math.round((done / blob.size) * 100)}%`;
      if (done >= blob.size) {
        clearInterval(downloading);
        downloading = undefined;
        prog.remove();
        sizeEl.textContent = fmt(blob.size);
        tgDownload(URL.createObjectURL(blob), f.name);
      }
    }, 150);
  });
});

document.getElementById('theme')!.addEventListener('click', () => {
  const html = document.documentElement;
  const dark = html.classList.toggle('theme-dark');
  html.classList.toggle('theme-light', !dark);
});
document.getElementById('diag')!.addEventListener('click', () => menu.find((m) => m.name.includes('诊断'))?.fn());
if (new URLSearchParams(location.search).get('theme') === 'dark') document.getElementById('theme')!.click();
