import { describe, expect, it } from 'vitest';
import { countLines, decodeBytes, formatBytes, isProbablyBinary } from '../src/core/decode';

const enc = (s: string) => new TextEncoder().encode(s);

describe('decodeBytes', () => {
  it('decodes utf-8 and strips BOM', () => {
    expect(decodeBytes(enc('héllo 世界'))).toEqual({ ok: true, text: 'héllo 世界', encoding: 'utf-8' });
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc('x')]);
    expect(decodeBytes(bom)).toMatchObject({ ok: true, text: 'x' });
  });
  it('falls back to gb18030', () => {
    // "中文" in GBK
    const gbk = new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]);
    expect(decodeBytes(gbk)).toEqual({ ok: true, text: '中文', encoding: 'gb18030' });
  });
  it('decodes utf-16 with BOM', () => {
    const le = new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]);
    expect(decodeBytes(le)).toMatchObject({ ok: true, text: 'AB' });
  });
  it('rejects binary', () => {
    expect(decodeBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))).toEqual({ ok: false, reason: 'binary' });
    expect(isProbablyBinary(new Uint8Array(100).fill(1))).toBe(true);
    expect(isProbablyBinary(enc('\x1b[31mred\x1b[0m\n'))).toBe(false);
  });
  it('handles empty input', () => {
    expect(decodeBytes(new Uint8Array())).toMatchObject({ ok: true, text: '' });
  });
});

describe('helpers', () => {
  it('formatBytes', () => {
    expect(formatBytes(10)).toBe('10 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(50 * 1024 * 1024)).toBe('50 MB');
  });
  it('countLines', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\nb\n')).toBe(2);
    expect(countLines('a\nb')).toBe(2);
  });
});
