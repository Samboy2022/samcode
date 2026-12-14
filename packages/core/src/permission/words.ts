/** Helpers over split bash commands: wrapper stripping (`sudo`, `env`, `xargs`…) and path resolution. */
import { posix, win32 } from 'node:path';

const WRAPPERS: Record<string, Set<string>> = {
  // wrapper → flags that take a value
  sudo: new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '-C', '-S']),
  nice: new Set(['-n']),
  nohup: new Set(),
  time: new Set(['-f', '-o']),
  command: new Set(),
  builtin: new Set(),
  exec: new Set(['-a']),
  timeout: new Set(['-s', '-k', '--signal', '--kill-after']),
  xargs: new Set(['-I', '-i', '-n', '-P', '-L', '-l', '-d', '-E', '-e', '-s', '-a']),
  stdbuf: new Set(['-i', '-o', '-e']),
  caffeinate: new Set(['-t', '-w']),
};

export const commandName = (word: string | undefined) => (word ?? '').replace(/^.*[/\\]/, '').replace(/\.exe$/i, '');

/** The command actually run: `sudo -u x env A=1 timeout 5 rm -rf /` → `rm -rf /`. */
export function effectiveWords(words: readonly string[]): string[] {
  let w = [...words];
  for (let guard = 0; guard < 10; guard++) {
    const name = commandName(w[0]);
    const valued = WRAPPERS[name];
    if (valued === undefined) return w;
    let i = 1;
    while (i < w.length) {
      const t = w[i] as string;
      if (name === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) i++;
      else if (name === 'timeout' && i === 1 + countFlags(w) && /^\d/.test(t)) i++;
      else if (t.startsWith('-')) i += valued.has(t) ? 2 : 1;
      else if ((name === 'nice' || name === 'timeout') && /^\d+[smhd]?$/.test(t)) i++;
      else break;
    }
    w = w.slice(i);
  }
  return w;
}

function countFlags(w: readonly string[]): number {
  let n = 0;
  for (let i = 1; i < w.length && (w[i] as string).startsWith('-'); i++) n++;
  return n;
}

export interface PathContext {
  cwd: string;
  home: string;
}

const pathApi = (p: string) => (/^[A-Za-z]:[\\/]/.test(p) || p.includes('\\') ? win32 : posix);

/** A word as an absolute path (`~`, `$HOME` expanded), or undefined if it has other expansions. */
export function resolveWord(word: string, c: PathContext): string | undefined {
  let w = word;
  if (w === '~' || w.startsWith('~/')) w = c.home + w.slice(1);
  w = w.replace(/^\$\{HOME\}|^\$HOME(?![A-Za-z0-9_])/, c.home);
  if (/[$`]/.test(w)) return undefined;
  const api = pathApi(w) === win32 || pathApi(c.cwd) === win32 ? win32 : posix;
  return api.isAbsolute(w) ? api.normalize(w) : api.resolve(c.cwd, w);
}

/** Is `abs` inside `dir` (or equal)? */
export function isInside(abs: string, dir: string): boolean {
  const api = pathApi(dir) === win32 ? win32 : posix;
  const rel = api.relative(dir, abs);
  return rel === '' || (!rel.startsWith('..') && !api.isAbsolute(rel));
}

/** Words that look like paths (not flags, not URLs). */
export function pathLikeWords(words: readonly string[]): string[] {
  return words.slice(1).flatMap((w) => {
    const v = w.startsWith('-') && w.includes('=') ? w.slice(w.indexOf('=') + 1) : w;
    if (v.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(v) || v === '') return [];
    return [v];
  });
}
