/**
 * Project tree walking for `list`, `glob` and the JS `grep` fallback ([S08] §2): honours every
 * `.gitignore` on the way down (like git) plus the config `ignore` globs ([S10] §2); `.git` is
 * always skipped. Paths are reported relative to the walk root with `/` separators.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import ignore, { type Ignore } from 'ignore';
import picomatch from 'picomatch';

export const DEFAULT_IGNORE = ['**/node_modules/**', '**/vendor/**', '**/.git/**'];

export interface WalkOptions {
  /** Config `ignore` globs (relative to the walk root). */
  ignore?: readonly string[];
  signal?: AbortSignal;
  /** Stop after this many entries. */
  limit?: number;
  /** Maximum depth to descend (0 = root children only, 1 = two levels). */
  maxDepth?: number;
}

export interface WalkEntry {
  /** Relative to the walk root, `/`-separated; directories end without a slash. */
  path: string;
  absolute: string;
  dir: boolean;
  depth: number;
}

interface Layer {
  base: string; // relative dir the .gitignore lives in ('' = root)
  ig: Ignore;
}

const toPosix = (p: string) => (sep === '/' ? p : p.split(sep).join('/'));

async function gitignoreIn(absDir: string): Promise<Ignore | undefined> {
  try {
    return ignore().add(await readFile(join(absDir, '.gitignore'), 'utf8'));
  } catch {
    return undefined;
  }
}

/** A matcher for config `ignore` globs: a path is ignored if it or any parent matches. */
export function configIgnore(globs: readonly string[]): (rel: string, dir: boolean) => boolean {
  if (globs.length === 0) return () => false;
  const match = picomatch(globs as string[], { dot: true });
  // A folder is ignored when the globs would match something inside it (`**/node_modules/**`).
  return (rel, dir) => match(rel) || (dir && match(`${rel}/_`));
}

/** Depth-first walk, sorted by name (directories and files together). Yields files and directories. */
export async function* walk(root: string, options: WalkOptions = {}): AsyncGenerator<WalkEntry> {
  const isIgnoredByConfig = configIgnore(options.ignore ?? DEFAULT_IGNORE);
  const rootLayer = await gitignoreIn(root);
  let count = 0;

  async function* visit(absDir: string, layers: Layer[], depth: number): AsyncGenerator<WalkEntry> {
    if (options.signal?.aborted) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch {
      return; // unreadable folder: skip
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (options.limit !== undefined && count >= options.limit) return;
      if (e.name === '.git') continue;
      const absolute = join(absDir, e.name);
      const rel = toPosix(relative(root, absolute));
      const dir = e.isDirectory(); // symlinked folders are listed but not followed
      if (isIgnoredByConfig(rel, dir)) continue;
      if (
        layers.some((l) => {
          const local = l.base === '' ? rel : rel.slice(l.base.length + 1);
          return l.ig.ignores(dir ? `${local}/` : local);
        })
      ) {
        continue;
      }
      count++;
      yield { path: rel, absolute, dir, depth };
      if (dir && (options.maxDepth === undefined || depth < options.maxDepth)) {
        const nested = await gitignoreIn(absolute);
        yield* visit(absolute, nested ? [...layers, { base: rel, ig: nested }] : layers, depth + 1);
      }
    }
  }

  yield* visit(root, rootLayer ? [{ base: '', ig: rootLayer }] : [], 0);
}
