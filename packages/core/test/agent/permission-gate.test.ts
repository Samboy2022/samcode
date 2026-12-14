/**
 * Phase 3 exit gate / golden rule 1: no tool runs without `PermissionEngine.check()`, and a denial,
 * an ask nobody answers, or a broken engine all keep the tool from running.
 */
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { PermissionCheck, PermissionDecision } from '../../src/permission/engine.js';
import { ToolRegistry } from '../../src/tool/registry.js';
import { defineTool } from '../../src/tool/types.js';
import { text, toolCall } from '../mock-model.js';
import { harness } from './harness.js';

function fakeTool() {
  const execute = vi.fn(async () => ({ output: 'side effect happened' }));
  const tool = defineTool({
    name: 'fake',
    description: 'A fake tool with a side effect, for the permission gate test.',
    input: z.object({ target: z.string() }),
    category: 'execute',
    readOnly: false,
    permissionKey: (i) => ({ tool: 'bash', value: `fake ${i.target}` }),
    execute,
  });
  return { tool, execute };
}

function run(decide: (c: PermissionCheck) => Promise<PermissionDecision>) {
  const { tool, execute } = fakeTool();
  const check = vi.fn(decide);
  const h = harness([toolCall('fake', { target: 'x' }), text('ok')], {
    tools: new ToolRegistry([tool]),
    permissions: { check },
  });
  return { h, execute, check };
}

const part = (h: ReturnType<typeof harness>) =>
  h.session.messages.flatMap((m) => m.parts).find((p) => p.type === 'tool_call');

describe('every tool call goes through PermissionEngine.check()', () => {
  it('allow: check is called with the tool subject before execute', async () => {
    const order: string[] = [];
    const t = run(async () => {
      order.push('check');
      return { decision: 'allow' };
    });
    t.execute.mockImplementation(async () => {
      order.push('execute');
      return { output: 'done' };
    });
    await t.h.run('go');
    expect(t.check).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'fake', subject: { tool: 'bash', value: 'fake x' } }),
    );
    expect(order).toEqual(['check', 'execute']);
  });

  it('deny: the tool never runs', async () => {
    const t = run(async () => ({ decision: 'deny', reason: 'Denied by test.' }));
    await t.h.run('go');
    expect(t.execute).not.toHaveBeenCalled();
    expect(part(t.h)).toMatchObject({ state: 'denied', output: 'Denied by test.' });
  });

  it('ask with nobody to answer: the tool never runs', async () => {
    const t = run(async () => ({ decision: 'ask' }));
    await t.h.run('go');
    expect(t.execute).not.toHaveBeenCalled();
    expect(part(t.h)).toMatchObject({ state: 'denied' });
  });

  it('a broken engine fails closed: the tool never runs', async () => {
    const t = run(async () => {
      throw new Error('engine exploded');
    });
    await t.h.run('go');
    expect(t.execute).not.toHaveBeenCalled();
    expect(part(t.h)?.state).not.toBe('completed');
  });
});
