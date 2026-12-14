/** Which project files a checkpoint may hold ([S08] §4, [S04] S5.5 AC2). */
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import ignore, { type Ignore } from 'ignore';
import { configIgnore, DEFAULT_IGNORE, walk } from '../tool/shared/walk.js';

export interface FileStat {
  path: string;
  size: number;
  mtimeMs: number;
}

/** Every file a whole-tree snapshot holds: not ignored, not under node_modules/vendor/.git, ≤ max size. */
export async function snapshotFiles(root: string, maxBytes: number, signal?: AbortSignal): Promise<FileStat[]> {
  const out: FileStat[] = [];
  for await (const e of walk(root, { ignore: DEFAULT_IGNORE, ...(signal ? { signal } : {}) })) {
    if (e.dir) continue;
    const s = await stat(e.absolute).catch(() => undefined);
    if (s === undefined || !s.isFile() || s.size > maxBytes) continue;
    out.push({ path: e.path, size: s.size, mtimeMs: s.mtimeMs });
  }
  return out;
}

/** Stat-based fingerprint: unchanged ⇒ the last whole-tree snapshot is still exact. */
export function signature(files: readonly FileStat[]): string {
  const h = createHash('sha256');
  for (const f of files) h.update(`${f.path}\0${f.size}\0${f.mtimeMs}\n`);
  return h.digest('hex');
}

const isDefaultIgnored = configIgnore(DEFAULT_IGNORE);

/** Is one project-relative path (`/`-separated) excluded by the defaults or a `.gitignore` on its way? */
export async function isExcluded(root: string, rel: string): Promise<boolean> {
  if (isDefaultIgnored(rel, false)) return true;
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    const ig = await gitignore(join(root, ...parts.slice(0, i)));
    if (ig === undefined) continue;
    const sub = parts.slice(i).join('/');
    if (ig.ignores(sub)) return true;
    // A parent folder ignored ("build/") also excludes the file.
    for (let j = 1; j < parts.length - i; j++) {
      if (ig.ignores(`${parts.slice(i, i + j).join('/')}/`)) return true;
    }
  }
  return false;
}

async function gitignore(dir: string): Promise<Ignore | undefined> {
  try {
    return ignore().add(await readFile(join(dir, '.gitignore'), 'utf8'));
  } catch {
    return undefined;
  }
}
