export type GrepMode = 'files' | 'content' | 'count';

export interface GrepQuery {
  pattern: string;
  /** Absolute file or folder to search. */
  root: string;
  mode: GrepMode;
  ignoreCase: boolean;
  lineNumbers: boolean;
  context: number;
  glob?: string;
  type?: string;
  ignore: readonly string[];
  /** Absolute path → path shown to the model. */
  display: (abs: string) => string;
}

/** `type` values for the JS fallback (a subset of ripgrep's `--type-list`). */
export const TYPE_EXTENSIONS: Record<string, string[]> = {
  ts: ['.ts', '.tsx', '.mts', '.cts'],
  js: ['.js', '.jsx', '.mjs', '.cjs'],
  py: ['.py', '.pyi'],
  php: ['.php'],
  go: ['.go'],
  rust: ['.rs'],
  java: ['.java'],
  kotlin: ['.kt', '.kts'],
  swift: ['.swift'],
  ruby: ['.rb'],
  c: ['.c', '.h'],
  cpp: ['.cpp', '.cc', '.cxx', '.hpp', '.hh', '.h'],
  cs: ['.cs'],
  css: ['.css', '.scss', '.sass', '.less'],
  html: ['.html', '.htm'],
  json: ['.json'],
  yaml: ['.yaml', '.yml'],
  md: ['.md', '.markdown'],
  sh: ['.sh', '.bash', '.zsh'],
  sql: ['.sql'],
  vue: ['.vue'],
  svelte: ['.svelte'],
  dart: ['.dart'],
};
