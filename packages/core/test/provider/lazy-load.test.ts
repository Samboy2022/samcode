/**
 * [S04] S2.1 AC2 / [SAG] rule 6: importing `core` must not import any provider package.
 * Every provider package is mocked with a factory that records when it is loaded.
 */
import { describe, expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => [] as string[]);

vi.mock('@ai-sdk/anthropic', async (orig) => (loaded.push('@ai-sdk/anthropic'), orig()));
vi.mock('@ai-sdk/openai', async (orig) => (loaded.push('@ai-sdk/openai'), orig()));
vi.mock('@ai-sdk/google', async (orig) => (loaded.push('@ai-sdk/google'), orig()));
vi.mock('@ai-sdk/google-vertex', async (orig) => (loaded.push('@ai-sdk/google-vertex'), orig()));
vi.mock('@ai-sdk/groq', async (orig) => (loaded.push('@ai-sdk/groq'), orig()));
vi.mock('@ai-sdk/deepseek', async (orig) => (loaded.push('@ai-sdk/deepseek'), orig()));
vi.mock('@ai-sdk/mistral', async (orig) => (loaded.push('@ai-sdk/mistral'), orig()));
vi.mock('@ai-sdk/xai', async (orig) => (loaded.push('@ai-sdk/xai'), orig()));
vi.mock('@ai-sdk/azure', async (orig) => (loaded.push('@ai-sdk/azure'), orig()));
vi.mock('@ai-sdk/amazon-bedrock', async (orig) => (loaded.push('@ai-sdk/amazon-bedrock'), orig()));
vi.mock('@ai-sdk/togetherai', async (orig) => (loaded.push('@ai-sdk/togetherai'), orig()));
vi.mock('@ai-sdk/fireworks', async (orig) => (loaded.push('@ai-sdk/fireworks'), orig()));
vi.mock('@ai-sdk/cerebras', async (orig) => (loaded.push('@ai-sdk/cerebras'), orig()));
vi.mock('@ai-sdk/openai-compatible', async (orig) => (loaded.push('@ai-sdk/openai-compatible'), orig()));
vi.mock('@openrouter/ai-sdk-provider', async (orig) => (loaded.push('@openrouter/ai-sdk-provider'), orig()));
// `ai` itself is heavy and pulls in the gateway provider: also kept off the import path.
vi.mock('ai', async (orig) => (loaded.push('ai'), orig()));

describe('provider packages load lazily', () => {
  it('importing core loads none of them; using a model loads only its package', async () => {
    const core = await import('../../src/index.js');
    expect(loaded).toEqual([]);

    const registry = new core.ProviderRegistry({ env: { ANTHROPIC_API_KEY: 'sk-test' } });
    const model = await registry.getModel('anthropic/claude-sonnet-5-5');
    expect(model.modelId).toBe('claude-sonnet-5-5');
    expect(loaded).toEqual(['@ai-sdk/anthropic']);

    // Cached: a second model from the same provider does not import again.
    await registry.getModel('anthropic/claude-haiku-5-5');
    expect(loaded).toEqual(['@ai-sdk/anthropic']);
  });
});
