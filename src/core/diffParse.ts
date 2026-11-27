/**
 * Unified diff / git patch parser.
 *
 * Supports: `git diff`, `git format-patch` (mail header + multiple commits),
 * plain `diff -u`, renames/copies, mode changes, new/deleted files,
 * binary markers and "\ No newline at end of file".
 */

export type LineType = 'add' | 'del' | 'ctx';

export interface DiffLine {
  type: LineType;
  content: string;
  oldNo?: number;
  newNo?: number;
  /** "\ No newline at end of file" follows this line */
  noNewline?: boolean;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** text after the second @@ (function context) */
  section: string;
  lines: DiffLine[];
}

export type FileStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'copied';

export interface DiffFile {
  oldPath: string;
  newPath: string;
  status: FileStatus;
  isBinary: boolean;
  oldMode?: string;
  newMode?: string;
  similarity?: number;
  /** "index abc..def" short hashes */
  index?: string;
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

export interface PatchCommit {
  hash?: string;
  author?: string;
  date?: string;
  subject?: string;
  body?: string;
}

export interface ParsedDiff {
  files: DiffFile[];
  commits: PatchCommit[];
  additions: number;
  deletions: number;
}

const HUNK_RE = /^@@@? -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@@?(.*)$/;

function stripPrefix(p: string): string {
  p = p.trim();
  // drop trailing timestamp from `diff -u` headers: "file.txt\t2020-01-01 ..."
  const tab = p.indexOf('\t');
  if (tab !== -1) p = p.slice(0, tab);
  if (p.startsWith('"') && p.endsWith('"')) p = unquote(p);
  if (p === '/dev/null') return p;
  return p.replace(/^[abciwo12]\//, '');
}

/** git quotes paths with special characters: "a/caf\303\251.txt" */
function unquote(s: string): string {
  const inner = s.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (/[0-7]/.test(next)) {
        const oct = inner.slice(i + 1, i + 4);
        bytes.push(parseInt(oct, 8));
        i += 3;
        continue;
      }
      const map: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
      bytes.push(map[next] ?? next.charCodeAt(0));
      i += 1;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code < 128) bytes.push(code);
    else bytes.push(...new TextEncoder().encode(ch));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function parseGitHeaderPaths(line: string): [string, string] | undefined {
  // diff --git a/foo b/foo  (paths may be quoted)
  const rest = line.slice('diff --git '.length);
  const quoted = rest.match(/^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/);
  if (quoted) return [stripPrefix(quoted[1]), stripPrefix(quoted[2])];
  // ambiguous paths with spaces: split in the middle when both halves match
  const m = rest.match(/^a\/(.+) b\/(.+)$/);
  if (m) return [m[1], m[2]];
  return undefined;
}

function newFile(oldPath = '', newPath = ''): DiffFile {
  return { oldPath, newPath, status: 'modified', isBinary: false, hunks: [], additions: 0, deletions: 0 };
}

export function parseDiff(input: string): ParsedDiff {
  const text = input.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const files: DiffFile[] = [];
  const commits: PatchCommit[] = [];

  let file: DiffFile | undefined;
  let hunk: DiffHunk | undefined;
  let oldNo = 0;
  let newNo = 0;
  let oldLeft = 0;
  let newLeft = 0;
  let commit: PatchCommit | undefined;
  let inMailBody = false;
  let bodyLines: string[] = [];

  const finishCommitBody = () => {
    if (commit && inMailBody) {
      // the body ends at the "---" line that precedes the diffstat
      const sep = bodyLines.indexOf('---');
      const body = (sep === -1 ? bodyLines : bodyLines.slice(0, sep)).join('\n').trim();
      if (body) commit.body = body;
    }
    inMailBody = false;
    bodyLines = [];
  };

  const pushFile = () => {
    if (file) files.push(file);
    file = undefined;
    hunk = undefined;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // inside a hunk: consume body lines first
    if (hunk && file && (oldLeft > 0 || newLeft > 0)) {
      const c = line[0];
      if (c === ' ' || (line === '' && i < lines.length - 1)) {
        hunk.lines.push({ type: 'ctx', content: line.slice(1), oldNo: oldNo++, newNo: newNo++ });
        oldLeft--;
        newLeft--;
        continue;
      }
      if (c === '-') {
        hunk.lines.push({ type: 'del', content: line.slice(1), oldNo: oldNo++ });
        file.deletions++;
        oldLeft--;
        continue;
      }
      if (c === '+') {
        hunk.lines.push({ type: 'add', content: line.slice(1), newNo: newNo++ });
        file.additions++;
        newLeft--;
        continue;
      }
      if (c === '\\') {
        const last = hunk.lines[hunk.lines.length - 1];
        if (last) last.noNewline = true;
        continue;
      }
      // malformed: counts did not match; fall through to header parsing
      oldLeft = newLeft = 0;
    }
    if (hunk && line.startsWith('\\')) {
      const last = hunk.lines[hunk.lines.length - 1];
      if (last) last.noNewline = true;
      continue;
    }

    // git format-patch mail header
    if (/^From [0-9a-f]{7,40} /.test(line)) {
      pushFile();
      finishCommitBody();
      commit = { hash: line.split(' ')[1] };
      commits.push(commit);
      continue;
    }
    if (commit && !file && !inMailBody) {
      if (line.startsWith('From: ')) { commit.author = line.slice(6).trim(); continue; }
      if (line.startsWith('Date: ')) { commit.date = line.slice(6).trim(); continue; }
      if (line.startsWith('Subject: ')) {
        let subject = line.slice(9).trim();
        while (i + 1 < lines.length && /^[ \t]/.test(lines[i + 1])) subject += ' ' + lines[++i].trim();
        commit.subject = subject.replace(/^\[PATCH[^\]]*\]\s*/, '');
        continue;
      }
      if (line === '') { inMailBody = true; continue; }
      continue; // other mail headers
    }

    if (line.startsWith('diff --git ')) {
      finishCommitBody();
      pushFile();
      const paths = parseGitHeaderPaths(line);
      file = newFile(paths?.[0], paths?.[1]);
      continue;
    }
    if (line.startsWith('diff ') && !line.startsWith('diff --git') && /^diff (-\S+ )*\S+ \S+$/.test(line) && lines[i + 1]?.startsWith('--- ')) {
      // `diff -u a b` style header line, the ---/+++ lines follow
      finishCommitBody();
      pushFile();
      file = newFile();
      continue;
    }

    if (inMailBody) {
      if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
        finishCommitBody();
      } else {
        bodyLines.push(line);
        continue;
      }
    }

    if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
      // start of a file in plain unified diff, or the ---/+++ pair of a git diff
      if (!file || file.hunks.length > 0) {
        pushFile();
        file = newFile();
      }
      const oldP = stripPrefix(line.slice(4));
      const newP = stripPrefix(lines[i + 1].slice(4));
      if (oldP === '/dev/null') file.status = 'added';
      else file.oldPath = oldP;
      if (newP === '/dev/null') file.status = 'deleted';
      else file.newPath = newP;
      if (file.status === 'added') file.oldPath = file.newPath;
      if (file.status === 'deleted') file.newPath = file.oldPath;
      i++;
      continue;
    }

    const hm = HUNK_RE.exec(line);
    if (hm) {
      if (!file) file = newFile();
      hunk = {
        header: line,
        oldStart: +hm[1],
        oldLines: hm[2] === undefined ? 1 : +hm[2],
        newStart: +hm[3],
        newLines: hm[4] === undefined ? 1 : +hm[4],
        section: hm[5].trim(),
        lines: [],
      };
      file.hunks.push(hunk);
      oldNo = hunk.oldStart;
      newNo = hunk.newStart;
      oldLeft = hunk.oldLines;
      newLeft = hunk.newLines;
      continue;
    }

    if (!file) continue;

    // extended git headers
    if (line.startsWith('new file mode ')) { file.status = 'added'; file.newMode = line.slice(14); continue; }
    if (line.startsWith('deleted file mode ')) { file.status = 'deleted'; file.oldMode = line.slice(18); continue; }
    if (line.startsWith('old mode ')) { file.oldMode = line.slice(9); continue; }
    if (line.startsWith('new mode ')) { file.newMode = line.slice(9); continue; }
    if (line.startsWith('rename from ')) { file.status = 'renamed'; file.oldPath = stripPrefix(line.slice(12)); continue; }
    if (line.startsWith('rename to ')) { file.status = 'renamed'; file.newPath = stripPrefix(line.slice(10)); continue; }
    if (line.startsWith('copy from ')) { file.status = 'copied'; file.oldPath = stripPrefix(line.slice(10)); continue; }
    if (line.startsWith('copy to ')) { file.status = 'copied'; file.newPath = stripPrefix(line.slice(8)); continue; }
    if (line.startsWith('similarity index ')) { file.similarity = parseInt(line.slice(17), 10); continue; }
    if (line.startsWith('index ')) { file.index = line.slice(6).trim(); continue; }
    if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      file.isBinary = true;
      const bm = line.match(/^Binary files (.+) and (.+) differ$/);
      if (bm) {
        const o = stripPrefix(bm[1]);
        const n = stripPrefix(bm[2]);
        if (o === '/dev/null') file.status = 'added';
        else if (!file.oldPath) file.oldPath = o;
        if (n === '/dev/null') file.status = 'deleted';
        else if (!file.newPath) file.newPath = n;
      }
      continue;
    }
  }
  finishCommitBody();
  pushFile();

  for (const f of files) {
    if (!f.oldPath) f.oldPath = f.newPath;
    if (!f.newPath) f.newPath = f.oldPath;
  }

  return {
    files,
    commits,
    additions: files.reduce((s, f) => s + f.additions, 0),
    deletions: files.reduce((s, f) => s + f.deletions, 0),
  };
}

/** A row in side-by-side view: left (old) and right (new) cells. */
export interface SplitRow {
  left?: DiffLine;
  right?: DiffLine;
}

/**
 * Pair hunk lines for side-by-side display, GitHub style:
 * a run of deletions followed by a run of additions is laid out in parallel.
 */
export function toSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.type === 'ctx') {
      rows.push({ left: l, right: l });
      i++;
      continue;
    }
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i].type === 'del') dels.push(lines[i++]);
    while (i < lines.length && lines[i].type === 'add') adds.push(lines[i++]);
    const n = Math.max(dels.length, adds.length);
    for (let k = 0; k < n; k++) rows.push({ left: dels[k], right: adds[k] });
  }
  return rows;
}

/** Display name for a file header, e.g. "src/a.ts" or "old.ts → new.ts". */
export function displayPath(f: DiffFile): string {
  if ((f.status === 'renamed' || f.status === 'copied') && f.oldPath !== f.newPath) {
    return `${f.oldPath} → ${f.newPath}`;
  }
  return f.status === 'deleted' ? f.oldPath : f.newPath;
}
