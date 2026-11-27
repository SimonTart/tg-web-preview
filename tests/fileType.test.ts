import { describe, expect, it } from 'vitest';
import { classifyByName, getExtension, looksLikeDiff, refineByContent } from '../src/core/fileType';

describe('getExtension', () => {
  it('handles normal, dotfiles and no extension', () => {
    expect(getExtension('a/b/Readme.MD')).toBe('md');
    expect(getExtension('.gitignore')).toBe('');
    expect(getExtension('Makefile')).toBe('');
    expect(getExtension('archive.tar.gz')).toBe('gz');
    expect(getExtension('weird.')).toBe('');
  });
});

describe('classifyByName', () => {
  it('detects markdown, diff, code', () => {
    expect(classifyByName('README.md').kind).toBe('markdown');
    expect(classifyByName('notes.markdown').kind).toBe('markdown');
    expect(classifyByName('fix.patch').kind).toBe('diff');
    expect(classifyByName('x.diff').kind).toBe('diff');
    expect(classifyByName('main.ts')).toMatchObject({ kind: 'code', language: 'typescript' });
    expect(classifyByName('App.tsx')).toMatchObject({ kind: 'code', language: 'typescript' });
    expect(classifyByName('config.yml')).toMatchObject({ kind: 'code', language: 'yaml' });
    expect(classifyByName('index.html')).toMatchObject({ kind: 'code', language: 'xml' });
  });
  it('detects special file names', () => {
    expect(classifyByName('Dockerfile')).toMatchObject({ kind: 'code', language: 'dockerfile' });
    expect(classifyByName('Makefile')).toMatchObject({ kind: 'code', language: 'makefile' });
    expect(classifyByName('.zshrc')).toMatchObject({ kind: 'code', language: 'bash' });
  });
  it('marks binaries', () => {
    for (const n of ['a.png', 'b.zip', 'c.apk', 'd.pdf', 'e.mp4', 'f.exe', 'g.docx']) {
      expect(classifyByName(n).kind).toBe('binary');
    }
  });
  it('treats unknown and text files as tentative text', () => {
    expect(classifyByName('server.log')).toMatchObject({ kind: 'text', tentative: true });
    expect(classifyByName('NOTES')).toMatchObject({ kind: 'text', tentative: true });
    expect(classifyByName('data.xyz123')).toMatchObject({ kind: 'text', tentative: true });
  });
  it('falls back to the extension hint when the name has none', () => {
    expect(classifyByName('Untitled', 'md').kind).toBe('markdown');
  });
});

describe('looksLikeDiff / refineByContent', () => {
  const gitDiff = 'diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n';
  const plain = '--- a.txt\t2020-01-01\n+++ b.txt\t2020-01-02\n@@ -1,2 +1,2 @@\n x\n-a\n+b\n';
  it('recognises diffs', () => {
    expect(looksLikeDiff(gitDiff)).toBe(true);
    expect(looksLikeDiff(plain)).toBe(true);
    expect(looksLikeDiff('hello\n--- not a diff\n')).toBe(false);
  });
  it('upgrades tentative text to diff', () => {
    expect(refineByContent(classifyByName('changes.txt'), gitDiff).kind).toBe('diff');
    expect(refineByContent(classifyByName('changes.txt'), 'plain text').kind).toBe('text');
    // code files are never re-classified
    expect(refineByContent(classifyByName('a.ts'), gitDiff).kind).toBe('code');
  });
});
