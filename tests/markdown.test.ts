import { describe, expect, it } from 'vitest';
import { REMOTE_IMG_ATTR, renderMarkdown, renderMarkdownFragment, slugify } from '../src/core/markdown';

describe('markdown rendering', () => {
  it('renders GFM: tables, task lists, strikethrough, code', () => {
    const html = renderMarkdown('# Hello World\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~old~~\n\n```ts\nconst a = 1\n```\n');
    expect(html).toContain('<h1 id="user-content-hello-world">');
    expect(html).toContain('<table>');
    expect(html).toMatch(/<input[^>]*checked[^>]*disabled|<input[^>]*disabled[^>]*checked/);
    expect(html).toContain('<del>old</del>');
    expect(html).toContain('hljs-keyword');
    expect(html).toContain('class="code-lang"');
  });
  it('dedupes heading ids and supports CJK slugs', () => {
    expect(slugify('安装 & 使用')).toBe('安装-使用');
    const html = renderMarkdown('## A\n## A\n');
    expect(html).toContain('id="user-content-a"');
    expect(html).toContain('id="user-content-a-1"');
  });
  it('rewrites remote images for GM fetch and keeps data images', () => {
    const html = renderMarkdown('![x](https://example.com/a.png) ![y](data:image/png;base64,iVBORw0KGgo=) ![z](./rel.png)');
    expect(html).toContain(`${REMOTE_IMG_ATTR}="https://example.com/a.png"`);
    expect(html).not.toMatch(/ src="https:\/\/example.com/);
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(html).toContain('data-tgpv-unresolved="./rel.png"');
  });
  it('adds safe attributes to external links', () => {
    const html = renderMarkdown('[a](https://example.com) [b](#local)');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toMatch(/<a href="#local">b<\/a>/);
  });
});

describe('XSS sanitisation', () => {
  const payloads: Array<[string, RegExp]> = [
    ['<script>alert(1)</script>', /<script/i],
    ['<img src=x onerror=alert(1)>', /onerror/i],
    ['[x](javascript:alert(1))', /javascript:/i],
    ['[x](  JaVaScRiPt:alert(1))', /javascript:/i],
    ['<a href="&#106;avascript:alert(1)">x</a>', /href="[^"]*script/i],
    ['<svg><script>alert(1)</script></svg>', /<svg|<script/i],
    ['<svg onload=alert(1)>', /<svg|onload/i],
    ['<iframe src="https://evil"></iframe>', /<iframe/i],
    ['<form action="https://evil"><input name=a></form>', /<form|<input/i],
    ['<div style="background:url(https://evil)">x</div>', /style=/i],
    ['<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>', /data:text/i],
    ['<math><mi xlink:href="javascript:alert(1)">x</mi></math>', /<math|javascript/i],
    ['<details open ontoggle=alert(1)>x</details>', /ontoggle/i],
    ['<style>body{display:none}</style>', /<style/i],
    ['<meta http-equiv="refresh" content="0;url=https://evil">', /<meta/i],
    ['<img src="x" srcset="https://evil 1x">', /srcset/i],
    ['<object data="x.swf"></object><embed src="x">', /<object|<embed/i],
    ['<base href="https://evil/">', /<base/i],
    ['<input type="text" value="phish">', /<input/i],
  ];
  for (const [payload, bad] of payloads) {
    it(`neutralises ${payload}`, () => {
      expect(renderMarkdown(payload)).not.toMatch(bad);
    });
  }
  it('keeps harmless inline html', () => {
    const html = renderMarkdown('<details><summary>More</summary>hidden <kbd>Ctrl</kbd></details>');
    expect(html).toContain('<details>');
    expect(html).toContain('<kbd>Ctrl</kbd>');
  });
  it('returns a fragment', () => {
    const frag = renderMarkdownFragment('**bold**');
    expect(frag.querySelector('strong')?.textContent).toBe('bold');
  });
});
