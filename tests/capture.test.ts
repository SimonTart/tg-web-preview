import { describe, expect, it, vi } from 'vitest';
import { captureTelegramFile, installCaptureHooks, normalizeName } from '../src/fetch/telegram';

describe('Telegram download capture', () => {
  const fetched: string[] = [];
  const nativeClick = vi.fn();
  const nativeOpen = vi.fn(() => null);
  // a fake page window: real prototypes from jsdom, mocked fetch/open
  HTMLAnchorElement.prototype.click = nativeClick;
  const win = {
    HTMLAnchorElement,
    open: nativeOpen,
    location: { href: 'https://web.telegram.org/a/', origin: 'https://web.telegram.org' },
    fetch: vi.fn(async (url: string) => {
      fetched.push(url);
      return new Response('hello', { headers: { 'content-type': 'text/plain' } });
    }),
  } as unknown as Window & typeof globalThis;

  it('installs hooks', () => {
    expect(installCaptureHooks(win)).toBe(true);
  });

  const handle = (onStart: () => void) => ({ start: onStart, isDownloading: () => false, progressText: () => '' });
  const tgDownload = (href: string, name: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
  };

  it('intercepts the matching <a download> and returns its blob', async () => {
    const blob = await captureTelegramFile({ fileName: 'Fix Login.patch' }, handle(() => tgDownload('blob:https://web.telegram.org/1', 'fix login.patch')));
    expect(await blob.text()).toBe('hello');
    expect(fetched).toContain('blob:https://web.telegram.org/1');
    expect(nativeClick).not.toHaveBeenCalled();
  });

  it('lets unrelated downloads through', async () => {
    tgDownload('blob:https://web.telegram.org/2', 'other.zip');
    expect(nativeClick).toHaveBeenCalledTimes(1);
  });

  it('intercepts large-file window.open downloads by filename param', async () => {
    const blob = await captureTelegramFile({ fileName: '大文件.log' }, handle(() => {
      win.open(`https://web.telegram.org/a/download/123?filename=${encodeURIComponent(encodeURIComponent('大文件.log'))}&token=x`);
    }));
    expect(await blob.text()).toBe('hello');
    expect(nativeOpen).not.toHaveBeenCalled();
  });

  it('swallows a late download after the preview was cancelled', async () => {
    const ac = new AbortController();
    const p = captureTelegramFile({ fileName: 'late.md', signal: ac.signal }, handle(() => {}));
    ac.abort();
    await expect(p).rejects.toThrow();
    nativeClick.mockClear();
    tgDownload('blob:x', 'late.md');
    expect(nativeClick).not.toHaveBeenCalled();
  });

  it('normalises names', () => {
    expect(normalizeName(' A%20B.md ')).toBe('a b.md');
  });
});
