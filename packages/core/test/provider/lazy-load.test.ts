/**
 * [S04] S2.1 AC2 / [SAG] rule 6: importing `core` must not import any provider package.
 * Every provider package is mocked with a factory that records when it is loaded.
 */
import { describe, expect, it, vi } from 'vitest';

const { loaded, track } = vi.hoisted(() => {
  const loaded: string[] = [];
  /** A mock factory that records the load, then returns the real module. */
  const track =
    (name: string) =>
    async (orig: () => Promise<unknown>): Promise<unknown> => {
      loaded.push(name);
      return orig();
    };
  return { loaded, track };
});

vi.mock('@ai-sdk/anthropic', track('@ai-sdk/anthropic'));
vi.mock('@ai-sdk/openai', track('@ai-sdk/openai'));
vi.mock('@ai-sdk/google', track('@ai-sdk/google'));
vi.mock('@ai-sdk/google-vertex', track('@ai-sdk/google-vertex'));
vi.mock('@ai-sdk/groq', track('@ai-sdk/groq'));
vi.mock('@ai-sdk/deepseek', track('@ai-sdk/deepseek'));
vi.mock('@ai-sdk/mistral', track('@ai-sdk/mistral'));
vi.mock('@ai-sdk/xai', track('@ai-sdk/xai'));
vi.mock('@ai-sdk/azure', track('@ai-sdk/azure'));
vi.mock('@ai-sdk/amazon-bedrock', track('@ai-sdk/amazon-bedrock'));
vi.mock('@ai-sdk/togetherai', track('@ai-sdk/togetherai'));
vi.mock('@ai-sdk/fireworks', track('@ai-sdk/fireworks'));
vi.mock('@ai-sdk/cerebras', track('@ai-sdk/cerebras'));
vi.mock('@ai-sdk/openai-compatible', track('@ai-sdk/openai-compatible'));
vi.mock('@openrouter/ai-sdk-provider', track('@openrouter/ai-sdk-provider'));
// `ai` itself is heavy and pulls in the gateway provider: also kept off the import path.
vi.mock('ai', track('ai'));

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
