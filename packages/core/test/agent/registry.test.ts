import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentRegistry,
  AgentRunner,
  assertModelAllowedForAgent,
  InProcessCoreClient,
  isToolAllowedForAgent,
  type ModelInfo,
  Session,
  SessionManager,
  StubPermissionEngine,
} from '../../src/index.js';
import { MockLanguageModel, text, toolCall } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-agent-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function chatOnlyModel(): ModelInfo {
  return {
    ref: 'openrouter/chat-only',
    provider: 'openrouter',
    id: 'chat-only',
    name: 'Chat Only',
    family: 'other',
    context: 32_000,
    maxOutput: 4_096,
    cost: { input: 0, output: 0 },
    capabilities: { tools: false, vision: false, reasoning: false, promptCaching: false, pdf: false, webSearch: false },
  };
}

describe('Task 6.1 — AgentRegistry and built-in agents (S10.1)', () => {
  it('AC1: registers 5 primary agents + 2 sub-agents with per-agent tools and permissions', async () => {
    const reg = new AgentRegistry();
    expect(reg.primaryAgents().map((a) => a.name)).toEqual(['build', 'plan', 'ask', 'debug', 'review']);
    expect(reg.list().map((a) => a.name)).toEqual(['build', 'plan', 'ask', 'debug', 'review', 'general', 'explore']);

    const plan = reg.get('plan');
    expect(plan && isToolAllowedForAgent(plan, 'read')).toBe(true);
    expect(plan && isToolAllowedForAgent(plan, 'edit')).toBe(false);
    expect(plan && isToolAllowedForAgent(plan, 'bash')).toBe(false);

    const review = reg.get('review');
    expect(review && isToolAllowedForAgent(review, 'bash')).toBe(true);
    expect(review && isToolAllowedForAgent(review, 'edit')).toBe(false);

    const general = reg.get('general');
    expect(general && isToolAllowedForAgent(general, 'edit')).toBe(true);
    expect(general && isToolAllowedForAgent(general, 'task')).toBe(false);

    // Review agent allows `git diff` and denies `rm -rf foo` even when base permissions allow
    const dir = tempDir();
    writeFileSync(join(dir, 'a.txt'), 'hi\n');
    const mock = new MockLanguageModel([toolCall('bash', { command: 'rm -rf a.txt' }), text('Denied as expected.')]);
    const session = Session.create(
      { id: 'ses_rev', cwd: dir, createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
      { agent: 'review', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: dir,
      agents: reg,
    });
    await runner.runTurn(session, { parts: [{ type: 'text', text: 'review' }] }, new AbortController().signal);
    const call = session.messages.flatMap((m) => m.parts).find((p) => p.type === 'tool_call' && p.tool === 'bash');
    expect(call?.type === 'tool_call' && call.state).toBe('denied');
  });

  it('AC2: cycles primary agents forward/backward and wires CoreAPI.listAgents/setAgent', async () => {
    const reg = new AgentRegistry();
    expect(reg.cyclePrimary('build', 1)).toBe('plan');
    expect(reg.cyclePrimary('review', 1)).toBe('build');
    expect(reg.cyclePrimary('build', -1)).toBe('review');

    const dir = tempDir();
    const sessions = new SessionManager({ dir, cwd: dir, samcodeVersion: '0.1.0' });
    const client = new InProcessCoreClient({
      sessions,
      agents: reg,
      defaultModel: 'anthropic/claude-sonnet-5-5',
    });
    const list = await client.listAgents();
    expect(list.some((a) => a.name === 'plan')).toBe(true);

    const s = await client.createSession({ cwd: dir });
    await client.setAgent(s.id, 'plan');
    expect((await client.getSession(s.id)).agent).toBe('plan');

    // Subagent cannot be selected as primary session agent
    await expect(client.setAgent(s.id, 'explore')).rejects.toThrow(/Unknown or non-primary/);
    sessions.close();
  });

  it('allows chat-only models only in ask agent', () => {
    const m = chatOnlyModel();
    expect(() => assertModelAllowedForAgent('ask', m)).not.toThrow();
    expect(() => assertModelAllowedForAgent('build', m)).toThrow(/chat-only/);
    expect(() => assertModelAllowedForAgent('plan', m)).toThrow(/chat-only/);
  });
});
