import { describe, expect, it, vi } from 'vitest';
import type { ModelRef } from '../../src/api/types.js';
import { parseModelRef } from '../../src/provider/model-ref.js';
import { BUILT_IN_PROVIDERS } from '../../src/provider/providers.js';
import { ProviderRegistry } from '../../src/provider/registry.js';
import { SamCodeError } from '../../src/util/errors.js';

/** A fake key for every provider that needs one, so constructing models needs no network. */
const ALL_KEYS = Object.fromEntries(BUILT_IN_PROVIDERS.flatMap((p) => p.envKeys.map((k) => [k, `test-${k}`])));

async function rejection(p: Promise<unknown>): Promise<SamCodeError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(SamCodeError);
  return err as SamCodeError;
}

describe('parseModelRef', () => {
  it.each([
    ['anthropic/claude-sonnet-5-5', { provider: 'anthropic', modelId: 'claude-sonnet-5-5' }],
    ['openrouter/deepseek/deepseek-chat', { provider: 'openrouter', modelId: 'deepseek/deepseek-chat' }],
    ['claude', undefined],
    ['/x', undefined],
    ['x/', undefined],
  ])('%s', (ref, expected) => {
    expect(parseModelRef(ref)).toEqual(expected);
  });
});

describe('ProviderRegistry ([S09] §2)', () => {
  it('knows every provider in the spec table', () => {
    const ids = new ProviderRegistry().providerIds();
    for (const id of [
      'anthropic',
      'openai',
      'google',
      'google-vertex',
      'openrouter',
      'groq',
      'deepseek',
      'mistral',
      'xai',
      'azure',
      'amazon-bedrock',
      'together',
      'fireworks',
      'cerebras',
      'ollama',
      'lmstudio',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it.each(BUILT_IN_PROVIDERS.map((p) => p.id))('builds a model for %s without network', async (id) => {
    // Cloud providers read their project/region settings from process.env themselves.
    vi.stubEnv('AZURE_RESOURCE_NAME', 'res');
    vi.stubEnv('GOOGLE_VERTEX_PROJECT', 'p');
    vi.stubEnv('GOOGLE_VERTEX_LOCATION', 'us-central1');
    vi.stubEnv('AWS_REGION', 'us-east-1');
    const registry = new ProviderRegistry({ env: ALL_KEYS });
    const model = await registry.getModel(`${id}/some-model` as ModelRef);
    expect(model.specificationVersion).toBe('v4');
    expect(model.modelId).toBe('some-model');
    vi.unstubAllEnvs();
  });

  it('ollama and lmstudio are OpenAI-compatible on their default local ports', async () => {
    const registry = new ProviderRegistry({ env: {} });
    expect((await registry.getModel('ollama/qwen3-coder')).provider).toMatch(/^ollama/);
    expect((await registry.getModel('lmstudio/qwen3-coder')).provider).toMatch(/^lmstudio/);
    expect(BUILT_IN_PROVIDERS.find((p) => p.id === 'ollama')?.defaultBaseURL).toBe('http://localhost:11434/v1');
  });

  describe('AC3: unknown provider', () => {
    it('throws PROVIDER_UNKNOWN with the available list in the hint', async () => {
      const registry = new ProviderRegistry({ env: ALL_KEYS });
      const err = await rejection(registry.getModel('nope/model'));
      expect(err.code).toBe('PROVIDER_UNKNOWN');
      expect(err.message).toBe('"nope" is not a known provider.');
      expect(err.hint).toContain('Available providers: ');
      for (const id of ['anthropic', 'openai', 'google', 'openrouter', 'ollama']) expect(err.hint).toContain(id);
    });

    it('a ref without a slash is rejected', async () => {
      const err = await rejection(new ProviderRegistry().getModel('claude' as ModelRef));
      expect(err.code).toBe('PROVIDER_UNKNOWN');
    });

    it('a disabled provider says so', async () => {
      const registry = new ProviderRegistry({ env: ALL_KEYS, disabled: ['openai'] });
      const err = await rejection(registry.getModel('openai/gpt-x'));
      expect(err.message).toBe('"openai" is disabled in your config.');
      expect(registry.providerIds()).not.toContain('openai');
    });

    it('enabledProviders is an allow-list', () => {
      const registry = new ProviderRegistry({ enabled: ['ollama', 'anthropic'] });
      expect(registry.providerIds()).toEqual(['anthropic', 'ollama']);
    });
  });

  it('missing key → AUTH_FAILED naming the env var and the login command', async () => {
    const err = await rejection(new ProviderRegistry({ env: {} }).getModel('openrouter/x/y'));
    expect(err.code).toBe('AUTH_FAILED');
    expect(err.hint).toBe(
      'Run /login in SamCode, `samcode auth login openrouter` in a terminal, or set OPENROUTER_API_KEY.',
    );
  });

  it('a failed load is retried on the next call', async () => {
    const env: Record<string, string | undefined> = {};
    const registry = new ProviderRegistry({ env });
    await rejection(registry.getModel('anthropic/a'));
    env.ANTHROPIC_API_KEY = 'sk-later';
    expect((await registry.getModel('anthropic/a')).modelId).toBe('a');
  });

  it('listProviders reports configured state', async () => {
    const list = await new ProviderRegistry({ env: { OPENAI_API_KEY: 'k' } }).listProviders();
    const byId = Object.fromEntries(list.map((p) => [p.id, p]));
    expect(byId.openai).toEqual({ id: 'openai', name: 'OpenAI', configured: true });
    expect(byId.anthropic?.configured).toBe(false);
    expect(byId.ollama?.configured).toBe(true); // no key needed
  });

  describe('reserved samcode provider ([S18] §2)', () => {
    it('is unknown without SamCode Cloud', async () => {
      const registry = new ProviderRegistry();
      expect(registry.providerIds()).not.toContain('samcode');
      expect((await rejection(registry.getModel('samcode/auto'))).code).toBe('PROVIDER_UNKNOWN');
    });

    it('needs a token even when cloud is configured', async () => {
      const registry = new ProviderRegistry({ cloud: { token: async () => undefined } });
      expect(registry.providerIds()).toContain('samcode');
      expect(await registry.isConfigured('samcode')).toBe(false);
      expect((await rejection(registry.getModel('samcode/auto'))).code).toBe('AUTH_FAILED');
    });

    it('resolves through the OpenAI-compatible adapter when a token exists', async () => {
      const registry = new ProviderRegistry({ cloud: { url: 'https://cloud.test/', token: async () => 'tok' } });
      const model = await registry.getModel('samcode/auto');
      expect(model.provider).toMatch(/^samcode/);
      expect(await registry.isConfigured('samcode')).toBe(true);
    });
  });

  it('modelOverride wins over every provider', async () => {
    const fake = { specificationVersion: 'v4', provider: 'mock', modelId: 'm' } as never;
    const registry = new ProviderRegistry({ modelOverride: async () => fake });
    expect(await registry.getModel('nope/m')).toBe(fake);
  });
});
