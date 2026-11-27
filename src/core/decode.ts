/**
 * Byte -> text decoding with binary detection and encoding fallbacks.
 */

export type DecodeResult =
  | { ok: true; text: string; encoding: string }
  | { ok: false; reason: 'binary' };

const SNIFF_BYTES = 8192;

/** Heuristic binary detection: NUL bytes or many control chars in the first 8 KB. */
export function isProbablyBinary(bytes: Uint8Array): boolean {
  // UTF-16 with BOM is text; we decode it below
  if (hasUtf16Bom(bytes)) return false;
  const n = Math.min(bytes.length, SNIFF_BYTES);
  if (n === 0) return false;
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    // allow \t \n \r \f \v and ESC (ANSI colours in logs)
    if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 11 && b !== 27) control++;
  }
  return control / n > 0.1;
}

function hasUtf16Bom(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff));
}

function tryDecode(label: string, bytes: Uint8Array, fatal: boolean): string | undefined {
  try {
    return new TextDecoder(label, { fatal }).decode(bytes);
  } catch {
    return undefined;
  }
}

export function decodeBytes(bytes: Uint8Array): DecodeResult {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { ok: true, text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { ok: true, text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { ok: true, text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
  }
  if (isProbablyBinary(bytes)) return { ok: false, reason: 'binary' };

  const utf8 = tryDecode('utf-8', bytes, true);
  if (utf8 !== undefined) return { ok: true, text: utf8, encoding: 'utf-8' };

  const gb = tryDecode('gb18030', bytes, true);
  if (gb !== undefined) return { ok: true, text: gb, encoding: 'gb18030' };

  return { ok: true, text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf-8 (lossy)' };
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function countLines(text: string): number {
  if (!text) return 0;
  let n = 1;
  let i = -1;
  while ((i = text.indexOf('\n', i + 1)) !== -1) n++;
  if (text.endsWith('\n')) n--;
  return n;
}
