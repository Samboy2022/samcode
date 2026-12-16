import { chmodSync, readdirSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NO_USER_DENIAL } from '../../src/agent/dispatch.js';
import { type PermissionCheck, RulePermissionEngine } from '../../src/permission/engine.js';
import { builtinRules } from '../../src/permission/rules.js';
import { editTool } from '../../src/tool/edit/index.js';
import { multiEditTool } from '../../src/tool/multi_edit/index.js';
import { readTool } from '../../src/tool/read/index.js';
import { STALE_READ_ERROR } from '../../src/tool/shared/file-state.js';
import { writeTool } from '../../src/tool/write/index.js';
import { harness } from '../agent/harness.js';
import { tempProject } from '../fixtures.js';
import { step, text, toolCall } from '../mock-model.js';
import { toolEnv } from './ctx.js';

const STALE = { output: STALE_READ_ERROR, isError: true };

describe('S4.2 AC1 — stale-read protection', () => {
  it('edit fails on a file never read, and on a file changed since the read', async () => {
    const env = toolEnv({ 'a.ts': 'const a = 1;\n' });
    const edit = { path: 'a.ts', old_string: '1', new_string: '2' };
    expect(await editTool.execute(edit, env.ctx)).toEqual(STALE);
    await readTool.execute({ path: 'a.ts' }, env.ctx);
    env.project.write('a.ts', 'const a = 5;\n');
    expect(await editTool.execute(edit, env.ctx)).toEqual(STALE);
    expect(await multiEditTool.execute({ path: 'a.ts', edits: [edit] }, env.ctx)).toEqual(STALE);
    expect(env.project.read('a.ts')).toBe('const a = 5;\n');
  });

  it('own edits keep the snapshot current; a touch without content change is not stale (D24)', async () => {
    const env = toolEnv({ 'a.ts': 'x = 1\n' });
    await readTool.execute({ path: 'a.ts' }, env.ctx);
    expect((await editTool.execute({ path: 'a.ts', old_string: '1', new_string: '2' }, env.ctx)).isError).toBeFalsy();
    utimesSync(env.project.path('a.ts'), 5, 5);
    expect((await editTool.execute({ path: 'a.ts', old_string: '2', new_string: '3' }, env.ctx)).isError).toBeFalsy();
    expect(env.project.read('a.ts')).toBe('x = 3\n');
  });

  it('write: creates (with parent folders) without a read; overwriting needs a read of the current version', async () => {
    const env = toolEnv({ 'old.txt': 'old\n' });
    const created = await writeTool.execute({ path: 'deep/new/file.ts', content: 'a\nb\n' }, env.ctx);
    expect(created).toMatchObject({ output: 'Created deep/new/file.ts (2 lines).', meta: { added: 2, removed: 0 } });
    expect(env.project.read('deep/new/file.ts')).toBe('a\nb\n');
    expect(await writeTool.execute({ path: 'old.txt', content: 'new\n' }, env.ctx)).toEqual(STALE);
    await readTool.execute({ path: 'old.txt' }, env.ctx);
    expect((await writeTool.execute({ path: 'old.txt', content: 'new\n' }, env.ctx)).output).toBe(
      'Overwrote old.txt: +1 -1 lines.',
    );
    // The written version counts as read: edit right after write works.
    expect(
      (await editTool.execute({ path: 'deep/new/file.ts', old_string: 'b', new_string: 'c' }, env.ctx)).isError,
    ).toBeFalsy();
  });

  it('missing files, folders and binary files are explained', async () => {
    const env = toolEnv({ 'dir/x.txt': 'x' });
    expect((await editTool.execute({ path: 'nope.ts', old_string: 'a', new_string: 'b' }, env.ctx)).output).toBe(
      'File not found: nope.ts. Use the write tool to create a new file.',
    );
    expect((await editTool.execute({ path: 'dir', old_string: 'a', new_string: 'b' }, env.ctx)).output).toBe(
      'dir is a folder, not a file.',
    );
    writeFileSync(env.project.path('b.bin'), Buffer.from([0, 1, 2, 0]));
    env.session.recordRead(env.project.path('b.bin'), {
      mtimeMs: 0,
      hash: (await import('node:crypto'))
        .createHash('sha256')
        .update(Buffer.from([0, 1, 2, 0]))
        .digest('hex'),
    });
    expect((await editTool.execute({ path: 'b.bin', old_string: 'a', new_string: 'b' }, env.ctx)).output).toBe(
      'b.bin is a binary file; it cannot be edited as text.',
    );
  });
});

describe('S4.2 AC4 — atomic writes', () => {
  it('leaves no temp files, keeps the file mode, edits through a symlink without replacing it', async () => {
    const env = toolEnv({ 'run.sh': '#!/bin/sh\necho hi\n', 'real.txt': 'v1\n' });
    chmodSync(env.project.path('run.sh'), 0o755);
    await readTool.execute({ path: 'run.sh' }, env.ctx);
    await editTool.execute({ path: 'run.sh', old_string: 'hi', new_string: 'bye' }, env.ctx);
    if (process.platform !== 'win32') {
      expect(statSync(env.project.path('run.sh')).mode & 0o777).toBe(0o755);
    }
    expect(readdirSync(env.project.dir).filter((f) => f.includes('.samcode.tmp'))).toEqual([]);

    if (process.platform !== 'win32') {
      symlinkSync('real.txt', env.project.path('link.txt'));
      await readTool.execute({ path: 'link.txt' }, env.ctx);
      expect(
        (await editTool.execute({ path: 'link.txt', old_string: 'v1', new_string: 'v2' }, env.ctx)).isError,
      ).toBeFalsy();
      expect(env.project.read('real.txt')).toBe('v2\n');
      expect(statSync(env.project.path('link.txt'), { throwIfNoEntry: true }).isFile()).toBe(true);
      expect(
        readdirSync(env.project.dir, { withFileTypes: true })
          .find((d) => d.name === 'link.txt')
          ?.isSymbolicLink(),
      ).toBe(true);
    }
  });
});

describe('S4.2 AC5 — unified diff', () => {
  it('meta.diff is a unified diff; output and render give +/- counts', async () => {
    const env = toolEnv({ 'src/a.ts': 'one\ntwo\nthree\n' });
    await readTool.execute({ path: 'src/a.ts' }, env.ctx);
    const r = await editTool.execute({ path: 'src/a.ts', old_string: 'two', new_string: '2\n2.5' }, env.ctx);
    expect(r.output).toBe('Edited src/a.ts: +2 -1 lines.');
    expect(r.meta?.diff).toBe('--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+2\n+2.5\n three');
    expect(editTool.render?.({ path: 'src/a.ts', old_string: '', new_string: '' }, r)).toEqual({
      keyArg: 'src/a.ts',
      summary: '+2 -1',
    });
  });

  it('the diff reaches the tool_call part (meta.diff) through the loop', async () => {
    const h = harness(
      [
        toolCall('read', { path: 'a.txt' }),
        toolCall('edit', { path: 'a.txt', old_string: 'alpha', new_string: 'ALPHA' }),
        text('ok'),
      ],
      {},
    );
    await h.run('go');
    const part = h.session.messages.flatMap((m) => m.parts).find((p) => p.type === 'tool_call' && p.tool === 'edit');
    expect(part).toMatchObject({
      state: 'completed',
      meta: { diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,1 @@\n-alpha\n+ALPHA' },
    });
  });
});

describe('[S08] §2.1 step 1 — paths outside the project', () => {
  it('edits outside the project need external_directory on top of edit; headless asks become denials', async () => {
    const outside = tempProject({ 'o.txt': 'out\n' });
    const target = join(outside.dir, 'o.txt');
    let real: RulePermissionEngine | undefined;
    const decisions: string[] = [];
    const permissions = {
      check: async (c: PermissionCheck) => {
        const d = await (real as RulePermissionEngine).check(c);
        decisions.push(d.decision);
        return d;
      },
    };
    const h = harness(
      [
        step(toolCall('write', { path: 'in.txt', content: 'x' }), toolCall('write', { path: target, content: 'y' })),
        text('ok'),
      ],
      { permissions },
    );
    real = new RulePermissionEngine({
      projectDir: h.project.dir,
      home: outside.path('home'),
      layers: [
        { name: 'builtin', rules: builtinRules() },
        { name: 'user', rules: { edit: 'allow' } },
      ],
    });
    expect(
      await real.check({ tool: 'write', subject: { tool: 'edit', value: target }, input: {}, sessionId: 's' }),
    ).toEqual({
      decision: 'ask',
      suggestedPattern: `${outside.dir.split('\\').join('/')}/**`,
      ruleKey: 'external_directory',
    });
    await h.run('go');
    // The ask path checks again inside the ask queue (an earlier answer may cover it).
    expect(decisions).toEqual(['allow', 'ask', 'ask']);
    const parts = h.session.messages.flatMap((m) => m.parts).filter((p) => p.type === 'tool_call');
    expect(parts.map((p) => p.type === 'tool_call' && p.state)).toEqual(['completed', 'denied']);
    expect(parts[1]?.type === 'tool_call' && parts[1].output).toBe(NO_USER_DENIAL);
    expect(readFileSync(target, 'utf8')).toBe('out\n');
  });
});
