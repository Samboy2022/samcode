import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CheckpointStore } from '../../src/checkpoint/store.js';
import { type TempProject, tempProject } from '../fixtures.js';

const made: TempProject[] = [];
afterEach(() => {
  for (const p of made.splice(0)) p.cleanup();
});

function setup(files: Record<string, string>, opts: { git?: false; now?: () => Date } = {}) {
  const project = tempProject(files);
  const data = tempProject();
  made.push(project, data);
  const store = new CheckpointStore({ projectDir: project.dir, dir: data.path('checkpoints'), ...opts });
  return { project, data, store };
}

/** Everything git keeps in a folder's .git: a fingerprint of names, sizes and mtimes. */
function fingerprint(dir: string): string {
  const out: string[] = [];
  const visit = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) visit(p);
      else out.push(`${p}:${statSync(p).size}:${statSync(p).mtimeMs}`);
    }
  };
  visit(dir);
  return out.sort().join('\n');
}

for (const mode of ['git', 'copy'] as const) {
  describe(`CheckpointStore (${mode})`, () => {
    const opts = mode === 'copy' ? { git: false as const } : {};

    it('saves files before a change and restores them; created files are deleted', async () => {
      const { project, store } = setup({ 'a.txt': 'one\n', 'src/b.ts': 'b\n' }, opts);
      expect(store.mode).toBe(mode);
      const c = await store.snapshot({ paths: ['a.txt', 'src/new.ts'], sessionId: 's', turnId: 't1', callId: 'c1' });
      expect(c).toMatchObject({ kind: 'paths', present: ['a.txt'], absent: ['src/new.ts'], skipped: [], turnId: 't1' });
      expect(c.id).toMatch(/^ckp_/);
      project.write('a.txt', 'two\n');
      project.write('src/new.ts', 'new\n');
      expect(await store.restore(c.id)).toEqual({ restored: ['a.txt'], deleted: ['src/new.ts'], skipped: [] });
      expect(project.read('a.txt')).toBe('one\n');
      expect(existsSync(project.path('src/new.ts'))).toBe(false);
    });

    it('S5.5 AC2: ignored paths, node_modules, vendor and files over the size limit are not saved', async () => {
      const big = 'x'.repeat(6 * 1024 * 1024);
      const { store } = setup(
        {
          '.gitignore': 'dist/\n*.log\n',
          'dist/out.js': 'o',
          'app.log': 'l',
          'node_modules/m/i.js': 'm',
          'vendor/v.php': 'v',
          'big.bin': big,
          'ok.ts': 'ok',
        },
        opts,
      );
      const c = await store.snapshot({
        paths: ['dist/out.js', 'app.log', 'node_modules/m/i.js', 'vendor/v.php', 'big.bin', 'ok.ts', '../outside.txt'],
        sessionId: 's',
      });
      expect(c.present).toEqual(['ok.ts']);
      expect(c.skipped.sort()).toEqual([
        '../outside.txt',
        'app.log',
        'big.bin',
        'dist/out.js',
        'node_modules/m/i.js',
        'vendor/v.php',
      ]);
      const t = await store.snapshotTree({ sessionId: 's' });
      expect(t.reused).toBe(false);
      const r = await store.restore(t.checkpoint.id);
      expect(r.restored.sort()).toEqual(['.gitignore', 'ok.ts']);
    });

    it('whole-tree snapshots are lazy: nothing changed ⇒ the last one is reused', async () => {
      const { project, store } = setup({ 'a.txt': '1' }, opts);
      const first = await store.snapshotTree({ sessionId: 's' });
      const again = await store.snapshotTree({ sessionId: 's' });
      expect(again).toEqual({ checkpoint: first.checkpoint, reused: true });
      project.write('a.txt', '22');
      const third = await store.snapshotTree({ sessionId: 's' });
      expect(third.reused).toBe(false);
      project.write('a.txt', 'changed');
      project.write('b.txt', 'made by bash');
      // Restore one path from the first tree; a path that did not exist then is deleted.
      expect(await store.restore(first.checkpoint.id, ['a.txt', 'b.txt'])).toEqual({
        restored: ['a.txt'],
        deleted: ['b.txt'],
        skipped: [],
      });
      expect(project.read('a.txt')).toBe('1');
    });

    it('S5.5 AC4: retention keeps the last N turns that are newer than the age limit', async () => {
      let t = Date.UTC(2026, 11, 1);
      const { store, data } = setup({ 'a.txt': 'a' }, { ...opts, now: () => new Date(t) });
      for (let turn = 1; turn <= 5; turn++) {
        await store.snapshot({ paths: ['a.txt'], sessionId: 's', turnId: `t${turn}` });
        t += 2 * 24 * 60 * 60 * 1000; // two days per turn
      }
      // now = Dec 11: turn 1 (Dec 1) and 2 (Dec 3) are older than 7 days; maxTurns 2 keeps t4, t5.
      const before = store.list();
      const r = await store.prune({ maxTurns: 2, maxAgeDays: 7 });
      expect(r.removed).toBe(3);
      expect(store.list().map((c) => c.turnId)).toEqual(['t4', 't5']);
      await expect(store.restore(before[0]?.id as string)).rejects.toThrow(/No checkpoint/);
      if (mode === 'git') {
        expect(r.gc).toBe(true);
        expect((await store.prune()).gc).toBe(false); // weekly
      } else {
        expect(readdirSync(join(data.path('checkpoints'), 'files'))).toHaveLength(2);
      }
    });

    it('parallel snapshots are serialised (no index.lock clashes)', async () => {
      const files = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`f${i}.txt`, `${i}`]));
      const { store } = setup(files, opts);
      const all = await Promise.all(Object.keys(files).map((f) => store.snapshot({ paths: [f], sessionId: 's' })));
      expect(all.map((c) => c.present[0])).toEqual(Object.keys(files));
      expect(store.list()).toHaveLength(8);
    });
  });
}

describe("S5.5 AC1: the user's own .git is untouched", () => {
  it('snapshots and restores leave .git byte-for-byte as it was', async () => {
    const { project, store, data } = setup({ 'a.txt': 'one\n' });
    const git = (...a: string[]) =>
      execFileSync('git', a, {
        cwd: project.dir,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@x',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@x',
        },
      });
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'init');
    const before = fingerprint(project.path('.git'));
    const c = await store.snapshot({ paths: ['a.txt'], sessionId: 's' });
    project.write('a.txt', 'two\n');
    await store.snapshotTree({ sessionId: 's' });
    await store.restore(c.id);
    expect(fingerprint(project.path('.git'))).toBe(before);
    expect(git('status', '--porcelain').toString()).toBe('');
    expect(existsSync(join(data.path('checkpoints'), 'repo.git', 'HEAD'))).toBe(true);
  });

  it('file mode survives a restore (git mode)', async () => {
    if (process.platform === 'win32') return;
    const { project, store } = setup({ 'run.sh': '#!/bin/sh\n' });
    execFileSync('chmod', ['755', project.path('run.sh')]);
    const c = await store.snapshot({ paths: ['run.sh'], sessionId: 's' });
    writeFileSync(project.path('run.sh'), 'changed');
    execFileSync('chmod', ['644', project.path('run.sh')]);
    await store.restore(c.id);
    expect(statSync(project.path('run.sh')).mode & 0o777).toBe(0o755);
    expect(readFileSync(project.path('run.sh'), 'utf8')).toBe('#!/bin/sh\n');
  });
});
