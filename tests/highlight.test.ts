import { describe, expect, it } from 'vitest';
import { escapeHtml, highlightCode, splitHighlightedLines, wrapRanges } from '../src/core/highlight';
import { wordDiffRanges } from '../src/core/wordDiff';

describe('highlight helpers', () => {
  it('escapes html', () => {
    expect(escapeHtml('<a href="x">&\'</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  });
  it('falls back to escaped text for unknown languages', () => {
    expect(highlightCode('<b>', 'nope')).toBe('&lt;b&gt;');
    expect(highlightCode('const a = 1', 'typescript')).toContain('hljs-keyword');
  });
  it('splits multi-line spans into balanced lines', () => {
    const html = highlightCode('/* a\nb */\nx', 'javascript');
    const lines = splitHighlightedLines(html);
    expect(lines).toHaveLength(3);
    for (const l of lines) {
      expect((l.match(/<span/g) ?? []).length).toBe((l.match(/<\/span>/g) ?? []).length);
    }
    expect(lines[1]).toMatch(/^<span class="hljs-comment">b \*\/<\/span>$/);
  });
  it('wraps text ranges across tags and entities', () => {
    const html = '<span class="k">const</span> a &lt; b';
    // text: "const a < b" ; wrap "st a <"
    const out = wrapRanges(html, [{ start: 3, end: 9 }], 'x');
    expect(out).toBe('<span class="k">con<span class="x">st</span></span><span class="x"> a &lt;</span> b');
  });
});

describe('wordDiffRanges', () => {
  it('marks changed words', () => {
    const r = wordDiffRanges('const x = 1;', 'const x = 10;');
    expect(r).toBeDefined();
    expect(r!.old).toEqual([{ start: 10, end: 11 }]);
    expect(r!.new).toEqual([{ start: 10, end: 12 }]);
  });
  it('gives up on completely different lines', () => {
    expect(wordDiffRanges('alpha beta', 'totally different text here')).toBeUndefined();
  });
});
