import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APICallError } from '@ai-sdk/provider';
import { jsonSchema, streamText, tool } from 'ai';
import { describe, expect, it } from 'vitest';
import { ProviderRegistry } from '../../src/provider/registry.js';
import { SamCodeError } from '../../src/util/errors.js';
import { tempProject } from '../fixtures.js';
import {
  contextLengthExceeded,
  hang,
  MockLanguageModel,
  malformedToolCall,
  rateLimited,
  reasoning,
  step,
  testModelOverride,
  text,
  toolCall,
} from '../mock-model.js';

const tools = {
  read: tool({
    description: 'read a file',
    inputSchema: jsonSchema<{ path: string }>({
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    }),
  }),
};

/** One step through the real AI SDK, collecting the stream part types. */
async function run(model: MockLanguageModel) {
  const result = streamText({ model, prompt: 'go', tools, maxRetries: 0 });
  const parts: { type: string; [k: string]: unknown }[] = [];
  for await (const p of result.stream) parts.push(p as never);
  return parts;
}

describe('MockLanguageModel ([S15] §2)', () => {
  it('plays a script through streamText, one entry per call', async () => {
    const model = new MockLanguageModel([toolCall('read', { path: 'src/a.ts' }), text('Done.')], { chunkSize: 2 });
    const first = await run(model);
    const call = first.find((p) => p.type === 'tool-call');
    expect(call).toMatchObject({ toolName: 'read', input: { path: 'src/a.ts' } });
    expect(first.find((p) => p.type === 'finish-step')).toMatchObject({ finishReason: 'tool-calls' });

    const second = await run(model);
    const deltas = second.filter((p) => p.type === 'text-delta').map((p) => p.text);
    expect(deltas).toEqual(['Do', 'ne', '.']); // chunked streaming
    expect(model.remaining).toBe(0);
    expect(model.calls).toHaveLength(2);
  });

  it('parallel tool calls in one step, reasoning parts, usage', async () => {
    const model = new MockLanguageModel([
      {
        ...step(reasoning('think'), toolCall('read', { path: 'a' }), toolCall('read', { path: 'b' })),
        usage: { input: 50, output: 7, cacheRead: 10, reasoning: 3 },
      },
    ]);
    const parts = await run(model);
    expect(parts.filter((p) => p.type === 'tool-call')).toHaveLength(2);
    expect(parts.some((p) => p.type === 'reasoning-delta')).toBe(true);
    const fin = parts.find((p) => p.type === 'finish-step') as unknown as {
      usage: { inputTokens: number; outputTokens: number; inputTokenDetails: { cacheReadTokens: number } };
    };
    expect(fin.usage.inputTokens).toBe(50);
    expect(fin.usage.outputTokens).toBe(7);
    expect(fin.usage.inputTokenDetails.cacheReadTokens).toBe(10);
  });

  it('malformed tool JSON arrives as an invalid tool call', async () => {
    const parts = await run(new MockLanguageModel([malformedToolCall('read', '{"path": ')]));
    const call = parts.find((p) => p.type === 'tool-call') as { invalid?: boolean; error?: unknown } | undefined;
    const err = parts.find((p) => p.type === 'tool-error');
    expect(call?.invalid === true || err !== undefined).toBe(true);
  });

  it('429 then success: the first call fails with retry-after, the next one works', async () => {
    const model = new MockLanguageModel([rateLimited(2), text('ok')]);
    const parts = await run(model);
    const error = parts.find((p) => p.type === 'error')?.error;
    expect(APICallError.isInstance(error)).toBe(true);
    expect((error as APICallError).statusCode).toBe(429);
    expect((error as APICallError).responseHeaders?.['retry-after']).toBe('2');
    expect((await run(model)).some((p) => p.type === 'text-delta')).toBe(true);
  });

  it('context-length error', async () => {
    const error = (await run(new MockLanguageModel([contextLengthExceeded()]))).find((p) => p.type === 'error')?.error;
    expect((error as APICallError).message).toContain('context_length_exceeded');
  });

  it('hang streams partial text then waits for abort', async () => {
    const model = new MockLanguageModel([hang('partial answer')]);
    const ac = new AbortController();
    const result = streamText({ model, prompt: 'go', maxRetries: 0, abortSignal: ac.signal });
    const seen: string[] = [];
    setTimeout(() => ac.abort(), 30);
    for await (const p of result.stream) if (p.type === 'text-delta') seen.push(p.text);
    expect(seen.join('')).toBe('partial answer');
  });

  it('an exhausted script fails loudly', async () => {
    const model = new MockLanguageModel([text('one')]);
    await run(model);
    const parts = await run(model);
    expect(String(parts.find((p) => p.type === 'error')?.error)).toContain('Mock script exhausted after 1 step(s).');
  });
});

describe('SAMCODE_TEST_MODEL=mock:<file>', () => {
  it('makes the registry return the mock for any ref, playing the file in order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'samcode-mock-'));
    const file = join(dir, 'script.json');
    writeFileSync(
      file,
      JSON.stringify([
        { tool: 'read', input: { path: 'a' } },
        [{ tool: 'read', input: { path: 'b' } }, { reasoning: 'r' }],
        { error: 429, retryAfter: 1 },
        'Done.',
      ]),
    );
    const override = testModelOverride({ SAMCODE_TEST_MODEL: `mock:${file}` });
    const registry = new ProviderRegistry({ env: {}, ...(override ? { modelOverride: override } : {}) });
    const model = (await registry.getModel('anthropic/claude-sonnet-5-5')) as MockLanguageModel;
    expect(model).toBeInstanceOf(MockLanguageModel);
    expect(model.modelId).toBe('anthropic/claude-sonnet-5-5');
    expect(await registry.getModel('openai/x')).toBe(model); // one instance per process
    expect(model.remaining).toBe(4);
  });

  it('unset → no override; bad values and bad files → CONFIG_INVALID', async () => {
    expect(testModelOverride({})).toBeUndefined();
    expect(() => testModelOverride({ SAMCODE_TEST_MODEL: 'real' })).toThrow(SamCodeError);
    const proj = tempProject({ 'bad.json': '[{"tool": 3}]' });
    const override = testModelOverride({ SAMCODE_TEST_MODEL: `mock:${proj.path('bad.json')}` });
    await expect(override?.('a/b')).rejects.toThrow(/SAMCODE_TEST_MODEL: .*bad\.json: entry 0/);
    proj.cleanup();
  });
});
