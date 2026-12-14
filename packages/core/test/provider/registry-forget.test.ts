import { describe, expect, it } from 'vitest';
import { ProviderRegistry } from '../../src/provider/registry.js';

describe('ProviderRegistry.forget', () => {
  it('drops the cached provider so the next call reads the key again', async () => {
    const env: Record<string, string | undefined> = { ANTHROPIC_API_KEY: 'sk-test' };
    const registry = new ProviderRegistry({ env });
    await registry.getModel('anthropic/claude-haiku-5-5');
    delete env.ANTHROPIC_API_KEY;
    // Cached: still works with the old key.
    await expect(registry.getModel('anthropic/claude-haiku-5-5')).resolves.toBeDefined();
    registry.forget('anthropic');
    await expect(registry.getModel('anthropic/claude-haiku-5-5')).rejects.toMatchObject({ code: 'AUTH_FAILED' });
  });
});
