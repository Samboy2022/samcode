import { isAbsolute, relative, resolve, sep } from 'node:path';

/** Absolute path of a tool `path` argument (relative to the project folder). */
export function resolvePath(cwd: string, p: string | undefined): string {
  if (p === undefined || p === '') return cwd;
  return isAbsolute(p) ? p : resolve(cwd, p);
}

/** Path as shown to the model: relative to the project folder, `/` separators. */
export function displayPath(cwd: string, abs: string): string {
  const rel = relative(cwd, abs);
  const shown = rel === '' ? '.' : rel.startsWith('..') ? abs : rel;
  return sep === '/' ? shown : shown.split(sep).join('/');
}
