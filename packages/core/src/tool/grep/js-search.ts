/** Built-in search when ripgrep is unavailable: same output format as `rg --no-heading -H`. */
import { readFile, stat } from 'node:fs/promises';
import picomatch from 'picomatch';
import { isBinary } from '../read/formats.js';
import { walk } from '../shared/walk.js';
import type { GrepQuery } from './query.js';
import { TYPE_EXTENSIONS } from './query.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** `rg --glob`: a pattern without "/" matches the file name anywhere. */
export function globMatcher(glob: string | undefined): (path: string) => boolean {
  if (glob === undefined) return () => true;
  const m = picomatch(glob, { dot: true });
  return glob.includes('/') ? m : (p) => m(p.slice(p.lastIndexOf('/') + 1));
}

/** Yields output lines; the caller stops iterating at its limits. */
export async function* jsSearch(q: GrepQuery, signal: AbortSignal): AsyncGenerator<string> {
  const re = new RegExp(q.pattern, q.ignoreCase ? 'i' : '');
  const byGlob = globMatcher(q.glob);
  const exts = q.type ? TYPE_EXTENSIONS[q.type] : undefined;
  const files: string[] = [];
  const rootIsFile = await stat(q.root).then(
    (s) => s.isFile(),
    () => false,
  );
  if (rootIsFile) files.push(q.root);
  else {
    for await (const e of walk(q.root, { ignore: q.ignore, signal })) {
      if (e.dir || !byGlob(e.path)) continue;
      if (exts && !exts.some((x) => e.path.endsWith(x))) continue;
      files.push(e.absolute);
    }
  }
  for (const abs of files) {
    if (signal.aborted) return;
    let bytes: Buffer;
    try {
      if ((await stat(abs)).size > MAX_FILE_BYTES) continue;
      bytes = await readFile(abs);
    } catch {
      continue;
    }
    if (isBinary(bytes)) continue;
    const name = q.display(abs);
    const lines = bytes.toString('utf8').split('\n');
    if (lines.at(-1) === '') lines.pop();
    const hits: number[] = [];
    lines.forEach((l, i) => {
      if (re.test(l.replace(/\r$/, ''))) hits.push(i);
    });
    if (hits.length === 0) continue;
    if (q.mode === 'files') {
      yield name;
      continue;
    }
    if (q.mode === 'count') {
      yield `${name}:${hits.length}`;
      continue;
    }
    // content, with optional context and `--` between separate groups (like rg)
    const show = new Map<number, boolean>(); // line → is a match
    for (const h of hits) {
      for (let i = Math.max(0, h - q.context); i <= Math.min(lines.length - 1, h + q.context); i++)
        if (!show.get(i)) show.set(i, i === h);
      show.set(h, true);
    }
    let prev = -2;
    for (const i of [...show.keys()].sort((a, b) => a - b)) {
      if (q.context > 0 && prev >= 0 && i > prev + 1) yield '--';
      const sepChar = show.get(i) ? ':' : '-';
      const text = (lines[i] as string).replace(/\r$/, '');
      yield q.lineNumbers ? `${name}${sepChar}${i + 1}${sepChar}${text}` : `${name}${sepChar}${text}`;
      prev = i;
    }
  }
}
