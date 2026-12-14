/**
 * Lazy syntax highlighting for code blocks ([S04] S6.2 AC2, [S03] §4): `shiki/core` with the
 * JavaScript regex engine (no WebAssembly), loaded on the first code block that needs it; each
 * grammar is its own lazy chunk, imported on demand. Colours come from the theme's `syntax.*`
 * tokens: shiki gets a theme whose colours are placeholders, mapped back to token names, so every
 * built-in theme and colour depth works without shiki themes.
 */
import type { TokenName } from '../../theme/tokens.js';

type Grammar = { default: unknown[] };

/** Languages we highlight. Explicit imports so the bundler makes one chunk per grammar. */
const GRAMMARS: Record<string, () => Promise<Grammar>> = {
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  jsx: () => import('@shikijs/langs/jsx'),
  json: () => import('@shikijs/langs/json'),
  jsonc: () => import('@shikijs/langs/jsonc'),
  python: () => import('@shikijs/langs/python'),
  shellscript: () => import('@shikijs/langs/shellscript'),
  powershell: () => import('@shikijs/langs/powershell'),
  go: () => import('@shikijs/langs/go'),
  rust: () => import('@shikijs/langs/rust'),
  java: () => import('@shikijs/langs/java'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  swift: () => import('@shikijs/langs/swift'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  php: () => import('@shikijs/langs/php'),
  ruby: () => import('@shikijs/langs/ruby'),
  dart: () => import('@shikijs/langs/dart'),
  lua: () => import('@shikijs/langs/lua'),
  sql: () => import('@shikijs/langs/sql'),
  yaml: () => import('@shikijs/langs/yaml'),
  toml: () => import('@shikijs/langs/toml'),
  ini: () => import('@shikijs/langs/ini'),
  xml: () => import('@shikijs/langs/xml'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  scss: () => import('@shikijs/langs/scss'),
  markdown: () => import('@shikijs/langs/markdown'),
  diff: () => import('@shikijs/langs/diff'),
  dockerfile: () => import('@shikijs/langs/dockerfile'),
};

const ALIASES: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  py: 'python',
  python3: 'python',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  shell: 'shellscript',
  console: 'shellscript',
  ps1: 'powershell',
  pwsh: 'powershell',
  golang: 'go',
  rs: 'rust',
  kt: 'kotlin',
  'c++': 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  h: 'c',
  cs: 'csharp',
  'c#': 'csharp',
  rb: 'ruby',
  yml: 'yaml',
  md: 'markdown',
  docker: 'dockerfile',
  patch: 'diff',
  htm: 'html',
  svg: 'xml',
  json5: 'jsonc',
};

/** The grammar name for a fence label (`ts`, `Python`, `c++`…), if we highlight it. */
export function grammarFor(label: string | undefined): string | undefined {
  const l = (label ?? '').trim().toLowerCase().split(/[\s{]/)[0] ?? '';
  const name = ALIASES[l] ?? l;
  return name in GRAMMARS ? name : undefined;
}

/** Scope → syntax token ([S03] §2 `syntax.*`). */
const SYNTAX: readonly [TokenName, string[]][] = [
  ['syntax.comment', ['comment', 'punctuation.definition.comment']],
  ['syntax.string', ['string', 'punctuation.definition.string', 'constant.other.symbol', 'markup.inline.raw']],
  ['syntax.number', ['constant.numeric', 'constant.language', 'constant.character', 'constant.other']],
  ['syntax.keyword', ['keyword', 'storage', 'variable.language', 'markup.heading', 'entity.name.tag']],
  ['syntax.function', ['entity.name.function', 'support.function', 'meta.function-call']],
  [
    'syntax.type',
    [
      'entity.name.type',
      'entity.name.class',
      'support.type',
      'support.class',
      'entity.other.inherited-class',
      'entity.other.attribute-name',
    ],
  ],
  ['syntax.operator', ['keyword.operator', 'punctuation.accessor']],
  ['syntax.punctuation', ['punctuation', 'meta.brace']],
  [
    'syntax.variable',
    ['variable', 'support.variable', 'meta.definition.variable', 'markup.deleted', 'markup.inserted'],
  ],
];

/** Placeholder colour for each syntax token: `#0000NN`. */
const placeholder = (i: number) => `#0000${(i + 1).toString(16).padStart(2, '0')}`;
const TOKEN_BY_COLOR = new Map(SYNTAX.map(([name], i) => [placeholder(i).toUpperCase(), name]));

const THEME = {
  name: 'samcode',
  type: 'dark' as const,
  colors: { 'editor.foreground': '#FFFFFF', 'editor.background': '#000000' },
  settings: [
    { settings: { foreground: '#FFFFFF' } },
    ...SYNTAX.map(([, scope], i) => ({ scope, settings: { foreground: placeholder(i) } })),
  ],
};

/** One coloured piece of a line; no token = plain code colour. */
export interface CodeSpan {
  text: string;
  token?: TokenName;
}

interface Highlighter {
  codeToTokensBase(code: string, o: { lang: string; theme: string }): { content: string; color?: string }[][];
  loadLanguage(...langs: unknown[]): Promise<void>;
  getLoadedLanguages(): string[];
}

let highlighter: Promise<Highlighter> | undefined;
const loading = new Map<string, Promise<void>>();
const cache = new Map<string, CodeSpan[][]>();
const CACHE_MAX = 200;

/** True once shiki has been imported (AC2: nothing is loaded before a code block needs it). */
export function highlighterLoaded(): boolean {
  return highlighter !== undefined;
}

function load(): Promise<Highlighter> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ]);
    return (await createHighlighterCore({
      themes: [THEME as never],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    })) as unknown as Highlighter;
  })();
  return highlighter;
}

const key = (code: string, lang: string) => `${lang}\u0000${code}`;

/** Highlighted lines when ready (sync, for `<Static>`); undefined when not (yet) available. */
export function cachedHighlight(code: string, lang: string | undefined): CodeSpan[][] | undefined {
  const g = grammarFor(lang);
  return g ? cache.get(key(code, g)) : undefined;
}

/**
 * Highlight `code`; resolves with the lines, or undefined for languages we don't highlight or on
 * any failure (plain code is always the fallback).
 */
export async function highlight(code: string, lang: string | undefined): Promise<CodeSpan[][] | undefined> {
  const g = grammarFor(lang);
  if (!g) return undefined;
  const k = key(code, g);
  const hit = cache.get(k);
  if (hit) return hit;
  try {
    const h = await load();
    let ready = loading.get(g);
    if (!ready) {
      ready = (GRAMMARS[g] as () => Promise<Grammar>)().then((m) => h.loadLanguage(...m.default));
      loading.set(g, ready);
    }
    await ready;
    const lines = h.codeToTokensBase(code, { lang: g, theme: 'samcode' }).map((line) =>
      line.map((t) => {
        const token = t.color ? TOKEN_BY_COLOR.get(t.color.toUpperCase()) : undefined;
        return token ? { text: t.content, token } : { text: t.content };
      }),
    );
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(k, lines);
    return lines;
  } catch {
    return undefined;
  }
}

/** Code blocks that can be highlighted but are not in the cache yet (for holding back `<Static>`). */
export function needsHighlight<T extends { code: string; lang?: string }>(blocks: readonly T[]): T[] {
  return blocks.filter((b) => grammarFor(b.lang) && !cachedHighlight(b.code, b.lang));
}
