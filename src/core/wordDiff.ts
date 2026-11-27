import { diffWordsWithSpace } from 'diff';
import type { Range } from './highlight';

export const WORD_DIFF_MAX_LINE = 1000;

/**
 * Compute intra-line changed ranges between a deleted and an added line.
 * Returns undefined when the lines are too different (highlighting would be noise)
 * or too long.
 */
export function wordDiffRanges(oldLine: string, newLine: string): { old: Range[]; new: Range[] } | undefined {
  if (oldLine.length > WORD_DIFF_MAX_LINE || newLine.length > WORD_DIFF_MAX_LINE) return undefined;
  if (oldLine === newLine) return { old: [], new: [] };
  const parts = diffWordsWithSpace(oldLine, newLine);
  const oldR: Range[] = [];
  const newR: Range[] = [];
  let o = 0;
  let n = 0;
  let common = 0;
  for (const p of parts) {
    const len = p.value.length;
    if (p.added) {
      pushRange(newR, n, n + len);
      n += len;
    } else if (p.removed) {
      pushRange(oldR, o, o + len);
      o += len;
    } else {
      common += len;
      o += len;
      n += len;
    }
  }
  const total = Math.max(oldLine.length, newLine.length);
  // GitHub-like heuristic: skip when less than ~40% of the line is shared
  if (total > 0 && common / total < 0.4) return undefined;
  return { old: oldR, new: newR };
}

function pushRange(list: Range[], start: number, end: number) {
  const last = list[list.length - 1];
  if (last && last.end === start) last.end = end;
  else list.push({ start, end });
}
