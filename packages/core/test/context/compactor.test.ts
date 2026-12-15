import { describe, expect, it } from 'vitest';
import {
  AgentRunner,
  Compactor,
  EventBus,
  type Message,
  type ModelInfo,
  messagesAfterCompaction,
  PRUNED_OUTPUT_PLACEHOLDER,
  Session,
  StubPermissionEngine,
} from '../../src/index.js';
import { contextLengthExceeded, MockLanguageModel, text } from '../mock-model.js';

function makeModelInfo(context = 10_000, maxOutput = 2_000): ModelInfo {
  return {
    ref: 'anthropic/claude-sonnet-5-5',
    provider: 'anthropic',
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    family: 'claude',
    context,
    maxOutput,
    cost: { input: 3, output: 15 },
    capabilities: { tools: true, vision: true, reasoning: true, promptCaching: true, pdf: false, webSearch: false },
  };
}

function makeSession(messages: Message[]): Session {
  const s = Session.create(
    { id: 'ses_comp', cwd: '/tmp', createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
    { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
    {},
  );
  for (const m of messages) s.addMessage(m);
  return s;
}

function turnMessages(n: number, bigToolOutput = false): Message[] {
  const msgs: Message[] = [];
  for (let i = 1; i <= n; i++) {
    msgs.push({
      id: `msg_u${i}`,
      sessionId: 'ses_comp',
      role: 'user',
      createdAt: `2026-12-15T10:0${i}:00Z`,
      agent: 'build',
      parts: [{ type: 'text', text: `User turn ${i}: please check file ${i}.ts and update logic.` }],
    });
    msgs.push({
      id: `msg_a${i}`,
      sessionId: 'ses_comp',
      role: 'assistant',
      createdAt: `2026-12-15T10:0${i}:10Z`,
      agent: 'build',
      model: 'anthropic/claude-sonnet-5-5',
      parts: [
        ...(bigToolOutput
          ? [
              {
                type: 'tool_call' as const,
                callId: `call_${i}`,
                tool: 'read',
                input: { path: `file${i}.ts` },
                state: 'completed' as const,
                output: `line content for file ${i}\n`.repeat(200),
              },
            ]
          : []),
        { type: 'text', text: `Assistant reply for turn ${i}.` },
      ],
    });
  }
  return msgs;
}

describe('Task 5.5 — Compactor and output pruning (S8.4)', () => {
  it('AC1: prunes old read/grep/bash outputs first and skips summarisation if >= 20% freed', async () => {
    const bus = new EventBus();
    const events: string[] = [];
    bus.subscribe({}, (e) => events.push(e.type));

    const smallMock = new MockLanguageModel([text('SHOULD NOT BE CALLED')]);
    const session = makeSession(turnMessages(5, true));
    const compactor = new Compactor({
      models: { getModel: async () => smallMock },
      modelInfo: () => makeModelInfo(),
      bus,
    });

    const result = await compactor.compact(session);
    expect(result.action).toBe('pruned');
    expect(result.prunedCallIds).toEqual(['call_1', 'call_2']);
    expect(result.tokensAfter).toBeLessThan(result.tokensBefore * 0.8);
    expect(smallMock.calls).toHaveLength(0);
    expect(events).toContain('compaction.started');
    expect(events).toContain('compaction.completed');
    // Originals remain intact in session.messages for /rewind
    const origPart = session.message('msg_a1')?.parts[0];
    expect(origPart?.type === 'tool_call' && origPart.output).not.toBe(PRUNED_OUTPUT_PLACEHOLDER);
  });

  it('AC2–AC4: summarises older turns with smallModel, keeps last 2 turns, preserves originals for /rewind', async () => {
    const bus = new EventBus();
    let completedEvent: { tokensBefore?: number; tokensAfter?: number; replacedMessageIds: string[] } | undefined;
    bus.subscribe({ types: ['compaction.completed'] }, (e) => {
      if (e.type === 'compaction.completed') completedEvent = e.data;
    });

    const summaryText = [
      '1. **Goal**: Refactor billing',
      '2. **Decisions**: Use integer kobo',
      '3. **Files changed**: src/billing.ts',
      '4. **Current state**: Tests green',
      '5. **Open todos**: Add receipt endpoint',
      '6. **Errors seen**: None',
      '7. **User preferences**: Prefer Vitest',
    ].join('\n');

    const smallMock = new MockLanguageModel([text(summaryText)]);
    const requestedModels: string[] = [];
    const session = makeSession(turnMessages(4, false));
    session.setTodos([{ id: 't1', content: 'Add receipt endpoint', status: 'in_progress' }]);

    const compactor = new Compactor({
      models: {
        getModel: async (ref) => {
          requestedModels.push(ref);
          return smallMock;
        },
      },
      modelInfo: () => makeModelInfo(),
      bus,
      config: { smallModel: 'anthropic/claude-haiku-4-5', keepRecentTurns: 2 },
    });

    const result = await compactor.compact(session, { focus: 'billing decisions', forceSummary: true });
    expect(result.action).toBe('summarised');
    expect(requestedModels).toEqual(['anthropic/claude-haiku-4-5']);
    expect(result.replacedMessageIds).toEqual(['msg_u1', 'msg_a1', 'msg_u2', 'msg_a2']);
    expect(completedEvent?.replacedMessageIds).toEqual(result.replacedMessageIds);
    expect(completedEvent?.tokensBefore).toBeGreaterThan(0);

    // Compaction prompt included focus and todos
    const promptStr = JSON.stringify(smallMock.calls[0]?.prompt ?? []);
    expect(promptStr).toContain('billing decisions');
    expect(promptStr).toContain('Add receipt endpoint');

    // Original messages stay in session.messages for /rewind
    expect(session.message('msg_u1')).toBeDefined();
    expect(session.message('msg_a2')).toBeDefined();

    // Active history after compaction has the compaction summary followed by the kept 2 turns
    const active = messagesAfterCompaction(session.messages);
    expect(active.map((m) => m.id)).toEqual([result.summaryMessageId, 'msg_u3', 'msg_a3', 'msg_u4', 'msg_a4']);
  });

  it('hooks context-length-exceeded in AgentRunner to force compaction and retry once', async () => {
    const mainMock = new MockLanguageModel([contextLengthExceeded(), text('Recovered after compaction!')]);
    const smallMock = new MockLanguageModel([text('Compact summary of older turns.')]);

    const session = makeSession(turnMessages(3, false));
    const compactor = new Compactor({
      models: { getModel: async () => smallMock },
      modelInfo: () => makeModelInfo(100_000, 8_000),
      config: { keepRecentTurns: 1 },
    });

    const runner = new AgentRunner({
      models: { getModel: async () => mainMock },
      permissions: new StubPermissionEngine('allow'),
      cwd: '/tmp',
      modelInfo: () => makeModelInfo(100_000, 8_000),
      compactor,
    });

    const turn = await runner.runTurn(
      session,
      { parts: [{ type: 'text', text: 'Continue please' }] },
      new AbortController().signal,
    );
    expect(turn.state).toBe('done');
    expect(smallMock.calls).toHaveLength(1);
    expect(mainMock.calls).toHaveLength(2);
  });
});
