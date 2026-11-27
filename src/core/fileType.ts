/**
 * File type classification by name (before download) and by content (after download).
 */

export type PreviewKind = 'markdown' | 'diff' | 'code' | 'text' | 'binary';

export interface FileTypeInfo {
  kind: PreviewKind;
  /** highlight.js language id for code files */
  language?: string;
  /** lower-case extension without the dot, '' if none */
  ext: string;
  /** true when we only guessed from the name and should confirm with content */
  tentative: boolean;
}

const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx', 'rmd']);
const DIFF_EXT = new Set(['diff', 'patch', 'rej', 'debdiff']);

/** extension -> highlight.js language id (only languages bundled in highlight.js/lib/common) */
const CODE_EXT: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  json: 'json', jsonc: 'json', json5: 'json', har: 'json', ipynb: 'json', webmanifest: 'json',
  py: 'python', pyi: 'python', pyw: 'python',
  rb: 'ruby', gemspec: 'ruby', rake: 'ruby',
  go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin', scala: 'scala',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp', ino: 'cpp',
  cs: 'csharp', m: 'objectivec', mm: 'objectivec', swift: 'swift', dart: 'dart',
  php: 'php', phtml: 'php', pl: 'perl', pm: 'perl', lua: 'lua', r: 'r',
  sh: 'bash', bash: 'bash', zsh: 'bash', ksh: 'bash', fish: 'bash', command: 'bash',
  ps1: 'powershell', psm1: 'powershell', bat: 'dos', cmd: 'dos',
  sql: 'sql', graphql: 'graphql', gql: 'graphql',
  html: 'xml', htm: 'xml', xhtml: 'xml', xml: 'xml', svg: 'xml', plist: 'xml', vue: 'xml',
  xsd: 'xml', xsl: 'xml', csproj: 'xml', fsproj: 'xml', vbproj: 'xml', props: 'xml', storyboard: 'xml',
  css: 'css', scss: 'scss', sass: 'scss', less: 'less',
  yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', properties: 'ini',
  editorconfig: 'ini', env: 'bash',
  makefile: 'makefile', mk: 'makefile', mak: 'makefile',
  dockerfile: 'dockerfile', containerfile: 'dockerfile',
  gradle: 'groovy', groovy: 'groovy', cmake: 'cmake',
  vb: 'vbnet', proto: 'protobuf', tf: 'ini', hcl: 'ini', nix: 'nix',
  diff: 'diff', patch: 'diff', wasm: 'wasm', asm: 'x86asm', s: 'x86asm',
  ex: 'elixir', exs: 'elixir', erl: 'erlang', hs: 'haskell', clj: 'clojure', ml: 'ocaml', fs: 'fsharp',
  jl: 'julia', nim: 'nim', zig: 'zig', sol: 'solidity', tex: 'latex',
};

const TEXT_EXT = new Set([
  'txt', 'text', 'log', 'out', 'err', 'csv', 'tsv', 'nfo', 'rst', 'adoc', 'asciidoc', 'org',
  'srt', 'vtt', 'ass', 'lrc', 'pem', 'crt', 'key', 'pub', 'csr', 'asc', 'sig', 'gitignore',
  'gitattributes', 'gitmodules', 'npmrc', 'nvmrc', 'lock', 'sum', 'mod', 'list', 'license',
  'readme', 'changelog', 'authors', 'todo', 'cfg', 'map', 'po', 'pot', 'strings', 'rtf',
]);

/** files without extension (or dot-files) that are well-known text/code */
const SPECIAL_NAMES: Record<string, { kind: PreviewKind; language?: string }> = {
  makefile: { kind: 'code', language: 'makefile' },
  gnumakefile: { kind: 'code', language: 'makefile' },
  dockerfile: { kind: 'code', language: 'dockerfile' },
  containerfile: { kind: 'code', language: 'dockerfile' },
  gemfile: { kind: 'code', language: 'ruby' },
  rakefile: { kind: 'code', language: 'ruby' },
  podfile: { kind: 'code', language: 'ruby' },
  vagrantfile: { kind: 'code', language: 'ruby' },
  cmakelists: { kind: 'code', language: 'cmake' },
  'cmakelists.txt': { kind: 'code', language: 'cmake' },
  '.bashrc': { kind: 'code', language: 'bash' },
  '.zshrc': { kind: 'code', language: 'bash' },
  '.profile': { kind: 'code', language: 'bash' },
  '.env': { kind: 'code', language: 'bash' },
  'go.mod': { kind: 'text' },
  'go.sum': { kind: 'text' },
  license: { kind: 'text' },
  readme: { kind: 'text' },
  'readme.md': { kind: 'markdown' },
};

const BINARY_EXT = new Set([
  // images / media (Telegram opens many of these in its own viewer)
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'icns', 'tif', 'tiff', 'heic', 'heif', 'avif', 'psd', 'ai',
  'raw', 'cr2', 'nef', 'dng', 'tgs', 'webm', 'mp4', 'm4v', 'mov', 'mkv', 'avi', 'wmv', 'flv', '3gp',
  'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'wma', 'amr', 'mid', 'midi',
  // archives / packages
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'lz', 'lzma', 'cab', 'iso', 'dmg', 'img',
  'apk', 'aab', 'ipa', 'xapk', 'deb', 'rpm', 'msi', 'msix', 'appx', 'pkg', 'snap', 'jar', 'war', 'ear',
  'whl', 'egg', 'nupkg', 'crx', 'xpi', 'vsix',
  // executables / libraries / objects
  'exe', 'dll', 'so', 'dylib', 'a', 'lib', 'o', 'obj', 'class', 'pyc', 'pyo', 'bin', 'dat', 'elf', 'wasm',
  'sys', 'ko', 'efi', 'rom',
  // documents
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key',
  'epub', 'mobi', 'azw3', 'djvu', 'xps',
  // fonts / db / misc
  'ttf', 'otf', 'woff', 'woff2', 'eot', 'sqlite', 'db', 'sqlite3', 'mdb', 'realm', 'parquet', 'avro',
  'pb', 'onnx', 'pt', 'pth', 'ckpt', 'safetensors', 'h5', 'npy', 'npz', 'pkl', 'pickle', 'blend',
  'fbx', 'glb', 'stl', 'sketch', 'fig', 'xd', 'kdbx', 'p12', 'pfx', 'der', 'keystore', 'jks', 'torrent',
]);

export function getExtension(fileName: string): string {
  const base = fileName.trim().split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

/**
 * Classify a file using only its name. Unknown extensions are treated as
 * tentative text: we download and sniff the content to decide.
 */
export function classifyByName(fileName: string, extHint?: string): FileTypeInfo {
  const base = (fileName.trim().split(/[\\/]/).pop() ?? '').toLowerCase();
  // "pem" vs ext hint: the hint comes from Telegram's own label and may be truncated, prefer the name
  const ext = getExtension(base) || (extHint ?? '').trim().toLowerCase();

  const special = SPECIAL_NAMES[base] ?? SPECIAL_NAMES[base.replace(/\.[^.]+$/, '')];
  if (special && !(ext && MARKDOWN_EXT.has(ext))) {
    return { kind: special.kind, language: special.language, ext, tentative: false };
  }
  if (MARKDOWN_EXT.has(ext)) return { kind: 'markdown', ext, tentative: false };
  if (DIFF_EXT.has(ext)) return { kind: 'diff', ext, tentative: false };
  if (ext in CODE_EXT) return { kind: 'code', language: CODE_EXT[ext], ext, tentative: false };
  if (TEXT_EXT.has(ext)) return { kind: 'text', ext, tentative: true };
  if (BINARY_EXT.has(ext)) return { kind: 'binary', ext, tentative: false };
  return { kind: 'text', ext, tentative: true };
}

const DIFF_GIT_RE = /^diff --git /m;
const DIFF_HEADER_RE = /^--- [^\n]+\n\+\+\+ [^\n]+/m;
const DIFF_HUNK_RE = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m;

/** Does this text look like a unified diff / git patch? Checks only the head of the text. */
export function looksLikeDiff(text: string): boolean {
  const head = text.slice(0, 64 * 1024);
  if (DIFF_GIT_RE.test(head)) return true;
  return DIFF_HEADER_RE.test(head) && DIFF_HUNK_RE.test(head);
}

/**
 * Refine a name-based classification using the decoded content.
 * Only tentative (plain text / unknown) files are upgraded to diff.
 */
export function refineByContent(info: FileTypeInfo, text: string): FileTypeInfo {
  if (info.kind === 'text' && looksLikeDiff(text)) {
    return { ...info, kind: 'diff', tentative: false };
  }
  return { ...info, tentative: false };
}
