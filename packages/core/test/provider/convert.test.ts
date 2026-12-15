import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Compactor,
  convertToModelMessages,
  IMAGE_OMITTED_NOTE,
  InProcessCoreClient,
  type Message,
  ModelCatalog,
  type ModelInfo,
  normalizeToolCallId,
  SessionManager,
} from '../../src/index.js';
import { MockLanguageModel, text } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-convert-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function modelInfo(overrides: Partial<ModelInfo> = {}): ModelInfo {
  return {
    ref: 'openai/gpt-5',
    provider: 'openai',
    id: 'gpt-5',
    name: 'GPT-5',
    family: 'gpt',
    context: 128_000,
    maxOutput: 8_192,
    cost: { input: 2, output: 8 },
    capabilities: { tools: true, vision: false, reasoning: true, promptCaching: true, pdf: false, webSearch: false },
    ...overrides,
  };
}

describe('Task 5.6 — Model switching and message conversion (S2.5)', () => {
  it('AC1: converts Anthropic tool history to OpenAI and normalises tool-call IDs consistently', () => {
    const longId = `toolu_very_long_anthropic_call_id_${'a'.repeat(40)}!@#`;
    const messages: Message[] = [
      {
        id: 'm1',
        sessionId: 's1',
        role: 'user',
        createdAt: '2026-12-15T10:00:00Z',
        agent: 'build',
        parts: [{ type: 'text', text: 'Read a.ts' }],
      },
      {
        id: 'm2',
        sessionId: 's1',
        role: 'assistant',
        createdAt: '2026-12-15T10:00:01Z',
        agent: 'build',
        model: 'anthropic/claude-sonnet-5-5',
        parts: [
          {
            type: 'tool_call',
            callId: longId,
            tool: 'read',
            input: { path: 'a.ts' },
            state: 'completed',
            output: 'export const a = 1;',
          },
        ],
      },
    ];

    const openaiMsgs = convertToModelMessages(messages, {
      targetRef: 'openai/gpt-5',
      targetInfo: modelInfo(),
    });
    const assistant = openaiMsgs[1];
    const tool = openaiMsgs[2];
    expect(assistant?.role).toBe('assistant');
    expect(tool?.role).toBe('tool');

    const callId = ((assistant?.content as { toolCallId: string }[] | undefined) ?? [])[0]?.toolCallId ?? '';
    const resultId = ((tool?.content as { toolCallId: string }[] | undefined) ?? [])[0]?.toolCallId ?? '';
    expect(callId).toBe(resultId);
    expect(callId.length).toBeLessThanOrEqual(40);
    expect(/^[A-Za-z0-9_-]+$/.test(callId)).toBe(true);

    // Mistral requires 9 alphanumeric characters
    const mistralId = normalizeToolCallId(longId, 'mistral');
    expect(mistralId).toMatch(/^[A-Za-z0-9]{9}$/);
  });

  it('AC2: drops reasoning across providers and keeps reasoning within the same provider', () => {
    const messages: Message[] = [
      {
        id: 'm1',
        sessionId: 's1',
        role: 'assistant',
        createdAt: '2026-12-15T10:00:00Z',
        agent: 'build',
        model: 'anthropic/claude-sonnet-5-5',
        parts: [
          { type: 'reasoning', text: 'Let me think carefully.', providerMeta: { anthropic: { signature: 'sig_1' } } },
          { type: 'text', text: 'Answer.' },
        ],
      },
    ];

    const sameProvider = convertToModelMessages(messages, {
      targetRef: 'anthropic/claude-opus-4-5',
      targetInfo: modelInfo({ ref: 'anthropic/claude-opus-4-5', provider: 'anthropic', family: 'claude' }),
    });
    const sameContent = sameProvider[0]?.content as { type: string; text?: string }[];
    expect(sameContent.some((p) => p.type === 'reasoning' && p.text === 'Let me think carefully.')).toBe(true);

    const diffProvider = convertToModelMessages(messages, {
      targetRef: 'openai/gpt-5',
      targetInfo: modelInfo(),
    });
    const diffContent = diffProvider[0]?.content as { type: string }[];
    expect(diffContent.some((p) => p.type === 'reasoning')).toBe(false);
    expect(diffContent).toEqual([{ type: 'text', text: 'Answer.' }]);
  });

  it('AC3: replaces images with [image omitted: model has no vision] for non-vision models', () => {
    const messages: Message[] = [
      {
        id: 'm1',
        sessionId: 's1',
        role: 'user',
        createdAt: '2026-12-15T10:00:00Z',
        agent: 'build',
        parts: [
          { type: 'text', text: 'What is this?' },
          { type: 'image', data: 'BASE64DATA', mime: 'image/png' },
        ],
      },
    ];

    const nonVision = convertToModelMessages(messages, {
      targetRef: 'deepseek/deepseek-chat',
      targetInfo: modelInfo({
        ref: 'deepseek/deepseek-chat',
        provider: 'deepseek',
        capabilities: { ...modelInfo().capabilities, vision: false },
      }),
    });
    expect(nonVision[0]?.content).toEqual([
      { type: 'text', text: 'What is this?' },
      { type: 'text', text: IMAGE_OMITTED_NOTE },
    ]);

    const withVision = convertToModelMessages(messages, {
      targetRef: 'openai/gpt-5',
      targetInfo: modelInfo({ capabilities: { ...modelInfo().capabilities, vision: true } }),
    });
    expect(withVision[0]?.content).toEqual([
      { type: 'text', text: 'What is this?' },
      { type: 'image', image: 'BASE64DATA', mediaType: 'image/png' },
    ]);
  });

  it('setModel mid-session prunes old outputs and compacts when switching to a smaller context window', async () => {
    const dir = tempDir();
    const sessions = new SessionManager({ dir, cwd: dir, samcodeVersion: '0.1.0' });
    const catalog = new ModelCatalog({
      cacheFile: join(dir, 'models.json'),
      providers: {
        ollama: {
          models: {
            'tiny-4k': { context: 400, maxOutput: 100 },
          },
        },
      },
    });
    await catalog.load();

    const smallMock = new MockLanguageModel([text('Compacted for smaller window.')]);
    const compactor = new Compactor({
      models: { getModel: async () => smallMock },
      modelInfo: (ref) => catalog.get(ref),
      config: { keepRecentTurns: 1, threshold: 0.85 },
    });

    const client = new InProcessCoreClient({
      sessions,
      catalog,
      compactor,
      defaultModel: 'anthropic/claude-sonnet-5-5',
    });
    const created = await client.createSession({ cwd: dir });
    const session = sessions.load(created.id);
    for (let i = 1; i <= 3; i++) {
      session.addMessage({
        id: `u_${i}`,
        sessionId: created.id,
        role: 'user',
        createdAt: `2026-12-15T10:0${i}:00Z`,
        agent: 'build',
        parts: [{ type: 'text', text: 'Long user prompt content '.repeat(30) }],
      });
      session.addMessage({
        id: `a_${i}`,
        sessionId: created.id,
        role: 'assistant',
        createdAt: `2026-12-15T10:0${i}:05Z`,
        agent: 'build',
        model: 'anthropic/claude-sonnet-5-5',
        parts: [{ type: 'text', text: 'Long assistant reply content '.repeat(30) }],
      });
    }

    await client.setModel(created.id, 'ollama/tiny-4k');
    expect(session.model).toBe('ollama/tiny-4k');
    expect(smallMock.calls).toHaveLength(1);
    expect(session.messages.some((m) => m.parts.some((p) => p.type === 'compaction'))).toBe(true);
  });
});
