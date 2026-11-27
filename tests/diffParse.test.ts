import { describe, expect, it } from 'vitest';
import { displayPath, parseDiff, toSplitRows } from '../src/core/diffParse';

const GIT = `diff --git a/src/app.ts b/src/app.ts
index 83db48f..bf269f4 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,5 +1,6 @@ export function main() {
 import { a } from './a';
-const x = 1;
-const y = 2;
+const x = 10;
+const y = 20;
+const z = 30;
 
 console.log(x);
@@ -20,3 +21,3 @@ function tail() {
 a
-b
+c
 d
\\ No newline at end of file
diff --git a/old name.txt b/new name.txt
similarity index 90%
rename from old name.txt
rename to new name.txt
index 1111111..2222222 100644
--- a/old name.txt
+++ b/new name.txt
@@ -1 +1 @@
-hello
+hello world
diff --git a/added.md b/added.md
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/added.md
@@ -0,0 +1,2 @@
+# Title
+text
diff --git a/gone.js b/gone.js
deleted file mode 100644
index 4444444..0000000
--- a/gone.js
+++ /dev/null
@@ -1 +0,0 @@
-bye()
diff --git a/logo.png b/logo.png
index 5555555..6666666 100644
Binary files a/logo.png and b/logo.png differ
diff --git a/run.sh b/run.sh
old mode 100644
new mode 100755
`;

describe('parseDiff (git)', () => {
  const d = parseDiff(GIT);
  it('finds all files with status', () => {
    expect(d.files.map((f) => [f.newPath, f.status])).toEqual([
      ['src/app.ts', 'modified'],
      ['new name.txt', 'renamed'],
      ['added.md', 'added'],
      ['gone.js', 'deleted'],
      ['logo.png', 'modified'],
      ['run.sh', 'modified'],
    ]);
  });
  it('parses hunks, line numbers and stats', () => {
    const f = d.files[0];
    expect(f.hunks).toHaveLength(2);
    expect(f.hunks[0]).toMatchObject({ oldStart: 1, oldLines: 5, newStart: 1, newLines: 6, section: 'export function main() {' });
    expect(f.additions).toBe(4);
    expect(f.deletions).toBe(3);
    const lines = f.hunks[0].lines;
    expect(lines[0]).toMatchObject({ type: 'ctx', oldNo: 1, newNo: 1 });
    expect(lines[1]).toMatchObject({ type: 'del', oldNo: 2, content: 'const x = 1;' });
    expect(lines[3]).toMatchObject({ type: 'add', newNo: 2 });
    // empty context line (trailing whitespace stripped by editors)
    expect(lines[6]).toMatchObject({ type: 'ctx', content: '', oldNo: 4, newNo: 5 });
    expect(f.hunks[1].lines.at(-1)).toMatchObject({ content: 'd', noNewline: true });
  });
  it('handles rename, add, delete, binary, mode change', () => {
    expect(d.files[1]).toMatchObject({ oldPath: 'old name.txt', newPath: 'new name.txt', similarity: 90 });
    expect(displayPath(d.files[1])).toBe('old name.txt → new name.txt');
    expect(d.files[2]).toMatchObject({ additions: 2, deletions: 0, newMode: '100644' });
    expect(d.files[3]).toMatchObject({ deletions: 1, oldPath: 'gone.js' });
    expect(d.files[4]).toMatchObject({ isBinary: true, hunks: [] });
    expect(d.files[5]).toMatchObject({ oldMode: '100644', newMode: '100755' });
    expect(d.additions).toBe(4 + 1 + 2);
    expect(d.deletions).toBe(3 + 1 + 1);
  });
});

describe('parseDiff (plain diff -u, CRLF)', () => {
  it('parses multiple files without git headers', () => {
    const txt = '--- a.txt\t2024-01-01 00:00:00\r\n+++ a2.txt\t2024-01-02\r\n@@ -1,2 +1,2 @@\r\n x\r\n-y\r\n+z\r\n--- b.txt\n+++ b.txt\n@@ -1 +1,2 @@\n q\n+r\n';
    const d = parseDiff(txt);
    expect(d.files).toHaveLength(2);
    expect(d.files[0]).toMatchObject({ oldPath: 'a.txt', newPath: 'a2.txt', additions: 1, deletions: 1 });
    expect(d.files[1]).toMatchObject({ newPath: 'b.txt', additions: 1 });
  });
  it('handles hunk headers without counts and lines that look like headers', () => {
    const txt = '--- a\n+++ b\n@@ -1 +1 @@\n---- not a header\n++++ also content\n';
    const d = parseDiff(txt);
    expect(d.files[0].hunks[0].lines.map((l) => l.type)).toEqual(['del', 'add']);
    expect(d.files[0].hunks[0].lines[0].content).toBe('--- not a header');
  });
});

describe('parseDiff (format-patch)', () => {
  const patch = `From 0123456789abcdef0123456789abcdef01234567 Mon Sep 17 00:00:00 2001
From: Dev <dev@example.com>
Date: Tue, 1 Oct 2024 10:00:00 +0800
Subject: [PATCH 1/2] Fix the login
 redirect loop

Longer explanation
of the change.
---
 a.txt | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)

diff --git a/a.txt b/a.txt
index 1..2 100644
--- a/a.txt
+++ b/a.txt
@@ -1 +1 @@
-a
+b
--
2.40.0

From fedcba9876543210fedcba9876543210fedcba98 Mon Sep 17 00:00:00 2001
From: Dev <dev@example.com>
Subject: [PATCH 2/2] Second

---
diff --git a/b.txt b/b.txt
--- a/b.txt
+++ b/b.txt
@@ -1 +1,2 @@
 b
+c
`;
  it('extracts commit cards and files', () => {
    const d = parseDiff(patch);
    expect(d.commits).toHaveLength(2);
    expect(d.commits[0]).toMatchObject({ subject: 'Fix the login redirect loop', author: 'Dev <dev@example.com>', body: 'Longer explanation\nof the change.' });
    expect(d.commits[1].subject).toBe('Second');
    expect(d.files.map((f) => f.newPath)).toEqual(['a.txt', 'b.txt']);
    expect(d.files[0].hunks[0].lines).toHaveLength(2);
  });
});

describe('toSplitRows', () => {
  it('pairs deletions with additions like GitHub', () => {
    const d = parseDiff(GIT);
    const rows = toSplitRows(d.files[0].hunks[0].lines);
    expect(rows.map((r) => [r.left?.type ?? '-', r.right?.type ?? '-'])).toEqual([
      ['ctx', 'ctx'],
      ['del', 'add'],
      ['del', 'add'],
      ['-', 'add'],
      ['ctx', 'ctx'],
      ['ctx', 'ctx'],
    ]);
  });
});
