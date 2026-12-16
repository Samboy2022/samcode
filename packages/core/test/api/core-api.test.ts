import { describe, expect, it, vi } from 'vitest';
import { type CoreAPI, InProcessCoreClient } from '../../src/api/core-api.js';
import { EventBus } from '../../src/bus/bus.js';
import { SamCodeError } from '../../src/util/errors.js';
import { HAS_SPECS, specSection } from '../specs.js';

/** Method names declared in the `interface CoreAPI` block of [S05] §4. */
function specMethodNames(): string[] {
  const section = specSection('05-ARCHITECTURE.md', '4. Core classes');
  const block = section.slice(section.indexOf('interface CoreAPI'), section.indexOf('\n}'));
  return [...block.matchAll(/\b([a-zA-Z]+)\(/g)].map((m) => m[1] as string).filter((n) => n !== 'CoreAPI');
}

/** Every method except `subscribe`, called with throwaway arguments. */
const calls: Record<Exclude<keyof CoreAPI, 'subscribe'>, (c: CoreAPI) => Promise<unknown>> = {
  createSession: (c) => c.createSession({ cwd: '/tmp' }),
  listSessions: (c) => c.listSessions(),
  getSession: (c) => c.getSession('ses_1'),
  prompt: (c) => c.prompt('ses_1', { parts: [{ type: 'text', text: 'hi' }] }),
  interrupt: (c) => c.interrupt('ses_1'),
  answerPermission: (c) => c.answerPermission('req_1', { answer: 'once' }),
  answerQuestion: (c) => c.answerQuestion('req_1', 'yes'),
  undo: (c) => c.undo('ses_1'),
  rewind: (c) => c.rewind('ses_1', 'msg_1', { files: true, conversation: true }),
  compact: (c) => c.compact('ses_1'),
  setModel: (c) => c.setModel('ses_1', 'anthropic/claude-sonnet-5-5'),
  setAgent: (c) => c.setAgent('ses_1', 'plan'),
  exportSession: (c) => c.exportSession('ses_1', 'md'),
  listProviders: (c) => c.listProviders(),
  listModels: (c) => c.listModels(),
  listAgents: (c) => c.listAgents(),
  listCommands: (c) => c.listCommands(),
  getConfig: (c) => c.getConfig(),
  updateConfig: (c) => c.updateConfig('user', {}),
  mcpStatus: (c) => c.mcpStatus(),
  getTrust: (c) => c.getTrust('/tmp'),
  setTrust: (c) => c.setTrust('/tmp', true),
  revokeTrust: (c) => c.revokeTrust('/tmp'),
};

describe('CoreAPI ([S05] §4)', () => {
  it.skipIf(!HAS_SPECS)('has exactly the methods in the spec', () => {
    const fromSpec = specMethodNames();
    expect(fromSpec).toContain('subscribe');
    expect([...Object.keys(calls), 'subscribe'].sort()).toEqual([...fromSpec].sort());
    const client = new InProcessCoreClient();
    for (const name of fromSpec) expect(typeof (client as unknown as Record<string, unknown>)[name]).toBe('function');
  });

  /** Methods that work without engine parts (return defaults or no-op). */
  const worksUnwired = ['interrupt', 'listAgents', 'listCommands', 'mcpStatus'];

  it('interrupt with no running turn resolves', async () => {
    await expect(new InProcessCoreClient().interrupt('ses_1')).resolves.toBeUndefined();
  });

  it.each(Object.entries(calls).filter(([n]) => !worksUnwired.includes(n)))(
    '%s rejects with NOT_IMPLEMENTED naming its task',
    async (name, call) => {
      const err = await call(new InProcessCoreClient()).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SamCodeError);
      expect((err as SamCodeError).code).toBe('NOT_IMPLEMENTED');
      expect((err as SamCodeError).message).toMatch(
        new RegExp(`^CoreAPI\\.${name} is not implemented yet \\(Build Plan Task \\d+\\.\\d+\\)\\.$`),
      );
    },
  );

  it('subscribe delivers events from the shared bus', () => {
    const bus = new EventBus();
    const client = new InProcessCoreClient({ bus });
    const cb = vi.fn();
    const off = client.subscribe({ sessionId: 'ses_1' }, cb);
    bus.emit('todo.updated', { todos: [] }, { sessionId: 'ses_1' });
    bus.emit('todo.updated', { todos: [] }, { sessionId: 'ses_2' });
    off();
    bus.emit('todo.updated', { todos: [] }, { sessionId: 'ses_1' });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(client.bus).toBe(bus);
  });
});
