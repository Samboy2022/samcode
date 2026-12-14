import { describe, expect, it } from 'vitest';
import { FEATURED_MODELS, fromModelsDev, fromOllamaTags, fromOpenRouterModels, loadSnapshot } from '../src/index.js';

describe('fromModelsDev', () => {
  it('maps prices, limits, capabilities and renames provider ids', () => {
    const models = fromModelsDev({
      anthropic: {
        models: {
          'claude-x': {
            name: 'Claude X',
            family: 'claude-opus',
            tool_call: true,
            reasoning: true,
            release_date: '2026-01-01',
            status: 'deprecated',
            modalities: { input: ['text', 'image', 'pdf'] },
            limit: { context: 200000, output: 64000 },
            cost: { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
          },
        },
      },
      togetherai: { models: { 'meta/llama': { tool_call: false, cost: { input: 0, output: 0 } } } },
      'some-other-host': { models: { m: {} } },
    });
    expect(models).toEqual([
      {
        ref: 'anthropic/claude-x',
        provider: 'anthropic',
        id: 'claude-x',
        name: 'Claude X',
        family: 'claude',
        context: 200000,
        maxOutput: 64000,
        cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
        capabilities: { tools: true, vision: true, reasoning: true, promptCaching: true, pdf: true, webSearch: false },
        releaseDate: '2026-01-01',
        deprecated: true,
      },
      expect.objectContaining({ ref: 'together/meta/llama', family: 'llama', free: true }),
    ]);
  });

  it('skips malformed input instead of throwing', () => {
    expect(fromModelsDev(null)).toEqual([]);
    expect(fromModelsDev({ anthropic: { models: { bad: 'x' } } })).toEqual([]);
    const [m] = fromModelsDev({ openai: { models: { 'gpt-z': {} } } });
    expect(m).toMatchObject({ family: 'gpt', context: 128000, cost: { input: 0, output: 0 } });
    expect(m?.free).toBeUndefined(); // no cost → unknown, not free
  });
});

describe('fromOpenRouterModels', () => {
  it('converts per-token string prices to per-1M numbers', () => {
    const [m] = fromOpenRouterModels({
      data: [
        {
          id: 'deepseek/deepseek-v4-flash',
          name: 'DeepSeek V4 Flash',
          context_length: 1048576,
          pricing: { prompt: '0.00000009', completion: '0.00000018', input_cache_read: '0.000000018' },
          architecture: { input_modalities: ['text', 'image'] },
          supported_parameters: ['tools', 'reasoning'],
          top_provider: { max_completion_tokens: 393216 },
        },
        { name: 'no id' },
      ],
    });
    expect(m).toMatchObject({
      ref: 'openrouter/deepseek/deepseek-v4-flash',
      family: 'deepseek',
      context: 1048576,
      maxOutput: 393216,
      cost: { input: 0.09, output: 0.18, cacheRead: 0.018 },
      capabilities: { tools: true, vision: true, reasoning: true, promptCaching: true },
    });
  });
});

describe('fromOllamaTags', () => {
  it('lists local models as free', () => {
    expect(fromOllamaTags({ models: [{ name: 'llama3.2:3b', details: { family: 'llama' } }] })).toEqual([
      expect.objectContaining({ ref: 'ollama/llama3.2:3b', family: 'llama', free: true }),
    ]);
  });
});

describe('bundled snapshot', () => {
  it('starts with the featured models (prototype presets), all present', async () => {
    const snapshot = await loadSnapshot();
    expect(snapshot.slice(0, FEATURED_MODELS.length).map((m) => m.ref)).toEqual([...FEATURED_MODELS]);
    expect(new Set(snapshot.map((m) => m.ref)).size).toBe(snapshot.length);
  });
});
