import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CheckpointStore } from '../../src/checkpoint/store.js';
import { harness } from '../agent/harness.js';
import { tempProject } from '../fixtures.js';
import { step, text, toolCall } from '../mock-model.js';

function setup(script: Parameters<typeof harness>[0], store?: (dir: string) => CheckpointStore) {
  const data = tempProject();
  const h = harness(script, {
    files: { 'a.txt': 'alpha\n' },
    withCheckpoints: store ?? ((dir) => new CheckpointStore({ projectDir: dir, dir: data.path('ckp') })),
  });
  return { h, store: h.checkpoints as CheckpointStore };
}

const calls = (h: ReturnType<typeof harness>) =>
  h.session.messages.flatMap((m) => m.parts).flatMap((p) => (p.type === 'tool_call' ? [p] : []));

describe('S5.5 AC1 — every file-changing call stores a checkpoint id', () => {
  it('edit/write: id on the tool part, checkpoint.created event; restore undoes the change', async () => {
    const { h, store } = setup([
      toolCall('read', { path: 'a.txt' }),
      step(
        toolCall('edit', { path: 'a.txt', old_string: 'alpha', new_string: 'ALPHA' }),
        toolCall('write', { path: 'new.txt', content: 'n' }),
      ),
      text('done'),
    ]);
    await h.run('go');
    const [read, edit, write] = calls(h);
    expect(read?.checkpointId).toBeUndefined();
    expect(edit?.checkpointId).toMatch(/^ckp_/);
    expect(write?.checkpointId).toMatch(/^ckp_/);
    const created = h.events.filter((e) => e.type === 'checkpoint.created').map((e) => e.data);
    expect(created).toEqual([
      { checkpointId: edit?.checkpointId, callId: edit?.callId, paths: ['a.txt'] },
      { checkpointId: write?.checkpointId, callId: write?.callId, paths: ['new.txt'] },
    ]);
    // The id is saved with the part (the session file is what /undo reads).
    const saved = h.manager.load(h.session.id);
    expect(calls({ ...h, session: saved } as ReturnType<typeof harness>).map((p) => p.checkpointId)).toEqual([
      undefined,
      edit?.checkpointId,
      write?.checkpointId,
    ]);
    await store.restore(edit?.checkpointId as string);
    await store.restore(write?.checkpointId as string);
    expect(h.project.read('a.txt')).toBe('alpha\n');
    expect(store.get(write?.checkpointId as string)).toMatchObject({
      absent: ['new.txt'],
      turnId: expect.stringMatching(/^turn_/),
    });
  });

  it('bash in build: one lazy whole-tree snapshot; none in plan mode or for other agents', async () => {
    const { h } = setup([toolCall('bash', { command: 'ls' }), toolCall('bash', { command: 'ls' }), text('done')]);
    await h.run('go');
    const [b1, b2] = calls(h);
    expect(b1?.checkpointId).toMatch(/^ckp_/);
    // Nothing changed between the two commands except the session file, which lives in the project here.
    expect(h.events.filter((e) => e.type === 'checkpoint.created').length).toBeGreaterThanOrEqual(1);
    expect(b2?.checkpointId).toMatch(/^ckp_/);

    const plan = setup([toolCall('bash', { command: 'git status' }), text('done')]);
    plan.h.session.permissionMode = 'plan';
    await plan.h.run('go');
    expect(calls(plan.h)[0]?.checkpointId).toBeUndefined();
  });

  it('a failing store never blocks the tool; an error event says it cannot be undone', async () => {
    const broken = (dir: string) => {
      const blocker = join(dir, '.not-a-dir');
      writeFileSync(blocker, 'x');
      return new CheckpointStore({ projectDir: dir, dir: join(blocker, 'nope'), git: false });
    };
    const { h } = setup([toolCall('write', { path: 'x.txt', content: 'x' }), text('done')], broken);
    await h.run('go');
    expect(calls(h)[0]).toMatchObject({ state: 'completed' });
    expect(calls(h)[0]?.checkpointId).toBeUndefined();
    expect(h.project.read('x.txt')).toBe('x');
    expect(h.events.find((e) => e.type === 'error')?.data).toMatchObject({ code: 'CHECKPOINT_FAILED' });
  });
});
