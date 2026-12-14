/**
 * `CheckpointStore` ([S08] §4, [S04] S5.5): snapshots of project files before they change.
 * Git mode: a bare shadow repo at `projects/<hash>/checkpoints` (the user's `.git` is never touched);
 * each checkpoint is a tree kept alive by `refs/checkpoints/<id>`. Without git: files are copied to
 * `checkpoints/files/<id>/`. Metadata lives in `checkpoints/index.jsonl`.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { newId } from '../util/id.js';
import { isExcluded, signature, snapshotFiles } from './files.js';
import { findGit, nul, ShadowGit } from './git.js';

export interface CheckpointInfo {
  id: string;
  kind: 'paths' | 'tree';
  at: string;
  sessionId: string;
  turnId?: string;
  callId?: string;
  /** Git tree id (git mode). */
  tree?: string;
  /** `paths`: files saved (they existed). */
  present: string[];
  /** `paths`: files that did not exist (restore deletes them). */
  absent: string[];
  /** Requested paths not saved: ignored, too big or outside the project. */
  skipped: string[];
  /** `tree`: stat fingerprint (unchanged ⇒ reuse). */
  signature?: string;
}

export interface CheckpointStoreOptions {
  projectDir: string;
  /** `projects/<hash>/checkpoints`. */
  dir: string;
  /** Default 5 ([S10] `sessions.checkpoints.maxFileSizeMb`). */
  maxFileSizeMb?: number;
  /** Git binary, or false to force the file-copy fallback. Default: `git` if installed. */
  git?: string | false;
  now?: () => Date;
}

export interface RestoreResult {
  restored: string[];
  deleted: string[];
  /** Asked for but not in the checkpoint (ignored, too big, outside the project). */
  skipped: string[];
}

const DAY = 24 * 60 * 60 * 1000;
const toPosix = (p: string) => (sep === '/' ? p : p.split(sep).join('/'));

export class CheckpointStore {
  readonly projectDir: string;
  readonly dir: string;
  readonly #maxBytes: number;
  readonly #now: () => Date;
  readonly #gitOpt: string | false | undefined;
  #git: ShadowGit | null | undefined; // undefined = not set up yet, null = copy mode
  #queue: Promise<unknown> = Promise.resolve();

  constructor(o: CheckpointStoreOptions) {
    this.projectDir = resolve(o.projectDir);
    this.dir = o.dir;
    this.#maxBytes = (o.maxFileSizeMb ?? 5) * 1024 * 1024;
    this.#now = o.now ?? (() => new Date());
    this.#gitOpt = o.git;
  }

  /** `git` or `copy` (no git installed). Decided on first use, never at startup. */
  get mode(): 'git' | 'copy' {
    return this.#shadow() ? 'git' : 'copy';
  }

  /** One operation at a time: parallel tool calls would fight over the shadow index. */
  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  #shadow(): ShadowGit | null {
    if (this.#git !== undefined) return this.#git;
    const bin = this.#gitOpt === false ? undefined : findGit(this.#gitOpt ?? 'git');
    if (bin === undefined) {
      this.#git = null;
      return null;
    }
    mkdirSync(this.dir, { recursive: true });
    this.#git = new ShadowGit(bin, join(this.dir, 'repo.git'), this.projectDir);
    return this.#git;
  }

  async #ensureRepo(git: ShadowGit): Promise<void> {
    if (existsSync(join(this.dir, 'repo.git', 'HEAD'))) return;
    await git.init();
  }

  /** Project-relative `/` path, or undefined when outside the project. */
  #rel(path: string): string | undefined {
    const abs = isAbsolute(path) ? path : join(this.projectDir, path);
    const rel = relative(this.projectDir, resolve(abs));
    return rel === '' || rel.startsWith('..') || isAbsolute(rel) ? undefined : toPosix(rel);
  }

  /** Before a file-changing tool: save the current state of `paths`. */
  snapshot(o: {
    paths: readonly string[];
    sessionId: string;
    turnId?: string;
    callId?: string;
  }): Promise<CheckpointInfo> {
    return this.#serial(async () => {
      const present: string[] = [];
      const absent: string[] = [];
      const skipped: string[] = [];
      for (const p of new Set(o.paths)) {
        const rel = this.#rel(p);
        if (rel === undefined || (await isExcluded(this.projectDir, rel))) {
          skipped.push(rel ?? p);
          continue;
        }
        const s = await stat(join(this.projectDir, rel)).catch(() => undefined);
        if (s === undefined) absent.push(rel);
        else if (!s.isFile() || s.size > this.#maxBytes) skipped.push(rel);
        else present.push(rel);
      }
      const id = newId('ckp', this.#now().getTime());
      const git = this.#shadow();
      let tree: string | undefined;
      if (git) {
        await this.#ensureRepo(git);
        if (present.length) await git.ok(['add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'], nul(present));
        if (absent.length)
          await git.ok(
            ['rm', '--cached', '-q', '--ignore-unmatch', '--pathspec-from-file=-', '--pathspec-file-nul'],
            nul(absent),
          );
        tree = await this.#writeTree(git, id);
      } else {
        await this.#copyOut(id, present);
      }
      return this.#record({ id, kind: 'paths', ...this.#who(o), ...(tree ? { tree } : {}), present, absent, skipped });
    });
  }

  /**
   * Before `bash` in the build agent: the whole project (minus exclusions). Lazy: when no file's size
   * or mtime changed since the last tree checkpoint, that one is returned with `reused: true`.
   */
  snapshotTree(o: {
    sessionId: string;
    turnId?: string;
    callId?: string;
    signal?: AbortSignal;
  }): Promise<{ checkpoint: CheckpointInfo; reused: boolean }> {
    return this.#serial(async () => {
      const files = await snapshotFiles(this.projectDir, this.#maxBytes, o.signal);
      const sig = signature(files);
      const last = this.list().findLast((c) => c.kind === 'tree');
      if (last?.signature === sig) return { checkpoint: last, reused: true };
      const id = newId('ckp', this.#now().getTime());
      const git = this.#shadow();
      const paths = files.map((f) => f.path);
      let tree: string | undefined;
      if (git) {
        await this.#ensureRepo(git);
        const keep = new Set(paths);
        const indexed = (await git.ok(['ls-files', '-z'])).toString('utf8').split('\0').filter(Boolean);
        const gone = indexed.filter((p) => !keep.has(p));
        if (gone.length)
          await git.ok(
            ['rm', '--cached', '-q', '--ignore-unmatch', '--pathspec-from-file=-', '--pathspec-file-nul'],
            nul(gone),
          );
        if (paths.length) await git.ok(['add', '-f', '--pathspec-from-file=-', '--pathspec-file-nul'], nul(paths));
        tree = await this.#writeTree(git, id);
      } else {
        await this.#copyOut(id, paths);
      }
      const checkpoint = this.#record({
        id,
        kind: 'tree',
        ...this.#who(o),
        ...(tree ? { tree } : {}),
        present: [],
        absent: [],
        skipped: [],
        signature: sig,
      });
      return { checkpoint, reused: false };
    });
  }

  async #writeTree(git: ShadowGit, id: string): Promise<string> {
    const tree = (await git.ok(['write-tree'])).toString('utf8').trim();
    await git.ok(['update-ref', `refs/checkpoints/${id}`, tree]);
    return tree;
  }

  async #copyOut(id: string, rels: readonly string[]): Promise<void> {
    const base = join(this.dir, 'files', id);
    for (const rel of rels) {
      const to = join(base, ...rel.split('/'));
      await mkdir(dirname(to), { recursive: true });
      await copyFile(join(this.projectDir, ...rel.split('/')), to);
      await chmod(to, (await stat(join(this.projectDir, ...rel.split('/')))).mode & 0o777).catch(() => undefined);
    }
  }

  #who(o: { sessionId: string; turnId?: string; callId?: string }) {
    return {
      at: this.#now().toISOString(),
      sessionId: o.sessionId,
      ...(o.turnId ? { turnId: o.turnId } : {}),
      ...(o.callId ? { callId: o.callId } : {}),
    };
  }

  #record(c: CheckpointInfo): CheckpointInfo {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(join(this.dir, 'index.jsonl'), `${JSON.stringify(c)}\n`);
    return c;
  }

  list(): CheckpointInfo[] {
    const file = join(this.dir, 'index.jsonl');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as CheckpointInfo];
        } catch {
          return []; // a torn last line after a crash
        }
      });
  }

  get(id: string): CheckpointInfo | undefined {
    return this.list().find((c) => c.id === id);
  }

  /**
   * Put files back as they were in checkpoint `id` (for `/undo` and `/rewind`, Phase 5). `paths`
   * defaults to everything the checkpoint holds. A path the checkpoint saw as missing is deleted.
   */
  restore(id: string, paths?: readonly string[]): Promise<RestoreResult> {
    return this.#serial(async () => {
      const c = this.get(id);
      if (c === undefined) throw new Error(`No checkpoint ${id}.`);
      const git = c.tree ? this.#shadow() : null;
      const inCheckpoint =
        c.kind === 'paths'
          ? new Set(c.present)
          : new Set(git ? await this.#treeFiles(git, c.tree as string) : await this.#copiedFiles(id));
      const wanted = paths
        ? paths.map((p) => this.#rel(p) ?? p)
        : c.kind === 'paths'
          ? [...c.present, ...c.absent]
          : [...inCheckpoint];
      const result: RestoreResult = { restored: [], deleted: [], skipped: [] };
      const toRestore: string[] = [];
      for (const rel of wanted) {
        if (inCheckpoint.has(rel)) toRestore.push(rel);
        else if (c.kind === 'paths' ? c.absent.includes(rel) : !(await isExcluded(this.projectDir, rel))) {
          // Did not exist at the checkpoint: delete it now.
          if (existsSync(join(this.projectDir, ...rel.split('/')))) {
            await rm(join(this.projectDir, ...rel.split('/')), { force: true });
            result.deleted.push(rel);
          }
        } else result.skipped.push(rel);
      }
      if (toRestore.length && git) {
        await git.ok(['checkout', c.tree as string, '--pathspec-from-file=-', '--pathspec-file-nul'], nul(toRestore));
      } else {
        for (const rel of toRestore) {
          const from = join(this.dir, 'files', id, ...rel.split('/'));
          const to = join(this.projectDir, ...rel.split('/'));
          await mkdir(dirname(to), { recursive: true });
          await copyFile(from, to);
        }
      }
      result.restored.push(...toRestore);
      return result;
    });
  }

  async #treeFiles(git: ShadowGit, tree: string): Promise<string[]> {
    return (await git.ok(['ls-tree', '-r', '-z', '--name-only', '--full-tree', tree]))
      .toString('utf8')
      .split('\0')
      .filter(Boolean);
  }

  async #copiedFiles(id: string): Promise<string[]> {
    const base = join(this.dir, 'files', id);
    const out: string[] = [];
    if (!existsSync(base)) return out;
    const { readdir } = await import('node:fs/promises');
    const visit = async (d: string) => {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const abs = join(d, e.name);
        if (e.isDirectory()) await visit(abs);
        else out.push(toPosix(relative(base, abs)));
      }
    };
    await visit(base);
    return out;
  }

  /**
   * Retention ([S08] §4): keep checkpoints of the last `maxTurns` turns that are also newer than
   * `maxAgeDays`; drop the rest. `git gc` at most once a week.
   */
  prune(o: { maxTurns?: number; maxAgeDays?: number } = {}): Promise<{ removed: number; gc: boolean }> {
    return this.#serial(async () => {
      const all = this.list();
      const maxTurns = o.maxTurns ?? 50;
      const cutoff = this.#now().getTime() - (o.maxAgeDays ?? 7) * DAY;
      const turnKey = (c: CheckpointInfo) => c.turnId ?? c.id;
      const recentTurns = new Set([...new Set(all.map(turnKey))].slice(-maxTurns));
      const keep = all.filter((c) => recentTurns.has(turnKey(c)) && Date.parse(c.at) >= cutoff);
      const drop = all.filter((c) => !keep.includes(c));
      const git = this.#shadow();
      for (const c of drop) {
        if (c.tree && git) await git.run(['update-ref', '-d', `refs/checkpoints/${c.id}`]);
        await rm(join(this.dir, 'files', c.id), { recursive: true, force: true });
      }
      if (drop.length) writeFileSync(join(this.dir, 'index.jsonl'), keep.map((c) => `${JSON.stringify(c)}\n`).join(''));
      let gc = false;
      const stamp = join(this.dir, 'last-gc');
      const last = existsSync(stamp) ? Date.parse(readFileSync(stamp, 'utf8').trim()) : Number.NaN;
      if (git && existsSync(join(this.dir, 'repo.git', 'HEAD')) && !(this.#now().getTime() - last < 7 * DAY)) {
        await git.run(['gc', '--prune=now', '--quiet']);
        await writeFile(stamp, this.#now().toISOString());
        gc = true;
      }
      return { removed: drop.length, gc };
    });
  }
}
