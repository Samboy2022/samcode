/**
 * Rule pattern matching ([S08] §3.1): globs for paths (`**`, `*`, `?`; a pattern without `/` matches
 * the file name anywhere) and domains; for bash, a glob over the normalised command where `*` matches
 * anything, spaces included. `*` alone matches every value.
 */
import picomatch from 'picomatch';

export type PatternKind = 'path' | 'command' | 'domain' | 'name';

const PATH_TOOLS = new Set(['read', 'edit', 'external_directory']);

export function patternKind(tool: string): PatternKind {
  if (PATH_TOOLS.has(tool)) return 'path';
  if (tool === 'bash') return 'command';
  if (tool === 'web_fetch' || tool === 'web_search') return 'domain';
  return 'name';
}

const cache = new Map<string, (value: string) => boolean>();

/** `*` → any characters, `?` → one character; everything else literal; anchored. */
export function wildcardRegExp(pattern: string, flags = ''): RegExp {
  const body = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${body}$`, flags);
}

export interface MatchOptions {
  /** Expands a leading `~/` in path patterns. */
  home?: string;
}

export function matchesPattern(kind: PatternKind, pattern: string, value: string, o: MatchOptions = {}): boolean {
  if (pattern === '*') return true;
  const key = `${kind}\0${pattern}\0${o.home ?? ''}`;
  let fn = cache.get(key);
  if (fn === undefined) {
    if (kind === 'path') {
      const expanded =
        o.home && pattern.startsWith('~/') ? `${o.home.replace(/\\/g, '/')}${pattern.slice(1)}` : pattern;
      fn = picomatch(expanded, { dot: true, basename: !expanded.includes('/'), windows: false });
    } else {
      const re = wildcardRegExp(pattern, kind === 'domain' ? 'i' : '');
      fn = (v) => re.test(v);
    }
    cache.set(key, fn);
  }
  return fn(kind === 'command' ? normaliseCommand(value) : value);
}

export const normaliseCommand = (s: string) => s.trim().replace(/\s+/g, ' ');
