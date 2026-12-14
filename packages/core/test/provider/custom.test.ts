import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateText } from 'ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config/loader.js';
import { configModelInfo, isPriceUnknown, resolveProviderConfig } from '../../src/provider/custom.js';
import { ProviderRegistry } from '../../src/provider/registry.js';
import { SamCodeError } from '../../src/util/errors.js';

/** A tiny OpenAI-compatible server that records request headers. */
const seen: { url?: string; headers?: IncomingHttpHeaders; body?: { model?: string } } = {};
const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => {
    raw += c;
  });
  req.on('end', () => {
    seen.url = req.url;
    seen.headers = req.headers;
    seen.body = JSON.parse(raw);
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        id: 'cmpl-1',
        object: 'chat.completion',
        created: 1,
        model: 'qwen3-coder',
        choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
      }),
    );
  });
});
let baseURL = '';
beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** The config from [S09] §2.1, pointed at the local server. */
function specConfig(url: string): string {
  return `{
  "provider": {
    "my-gateway": {
      "type": "openai-compatible",
      "name": "Misnova Gateway",
      "baseURL": "${url}",
      "apiKey": "{env:MISNOVA_AI_KEY}",
      "headers": { "X-Team": "core" },
      "models": {
        "qwen3-coder": { "name": "Qwen3 Coder", "context": 262144, "maxOutput": 32768,
                          "cost": { "input": 0.4, "output": 1.6 }, "tools": true, "vision": false }
      }
    }
  }
}`;
}

describe('custom OpenAI-compatible providers ([S09] §2.1)', () => {
  it('AC1: the spec config resolves with env substitution and custom headers (mock HTTP)', async () => {
    const { config, warnings } = parseConfig(specConfig(baseURL), '/cfg/config.jsonc', {
      env: { MISNOVA_AI_KEY: 'mk-123' },
    });
    expect(warnings).toEqual([]);
    const resolved = resolveProviderConfig(config);
    const registry = new ProviderRegistry({ custom: resolved.custom, env: {} });
    expect(registry.providerIds()).toContain('my-gateway');
    expect(await registry.isConfigured('my-gateway')).toBe(true);

    const result = await generateText({ model: await registry.getModel('my-gateway/qwen3-coder'), prompt: 'ping' });
    expect(result.text).toBe('pong');
    expect(seen.url).toBe('/v1/chat/completions');
    expect(seen.headers?.authorization).toBe('Bearer mk-123');
    expect(seen.headers?.['x-team']).toBe('core');
    expect(seen.body?.model).toBe('qwen3-coder');
  });

  it('apiKey is optional: no Authorization header is sent', async () => {
    const { config } = parseConfig(`{"provider":{"local":{"type":"openai-compatible","baseURL":"${baseURL}"}}}`, '/c');
    const registry = new ProviderRegistry({ custom: resolveProviderConfig(config).custom, env: {} });
    await generateText({ model: await registry.getModel('local/m'), prompt: 'ping' });
    expect(seen.headers?.authorization).toBeUndefined();
  });

  it('declared models become ModelInfo entries with their prices', () => {
    const { config } = parseConfig(specConfig('https://ai.misnova.com/v1'), '/c', { env: { MISNOVA_AI_KEY: 'k' } });
    expect(resolveProviderConfig(config).models).toEqual([
      {
        ref: 'my-gateway/qwen3-coder',
        provider: 'my-gateway',
        id: 'qwen3-coder',
        name: 'Qwen3 Coder',
        family: 'qwen',
        context: 262144,
        maxOutput: 32768,
        cost: { input: 0.4, output: 1.6 },
        capabilities: {
          tools: true,
          vision: false,
          reasoning: false,
          promptCaching: false,
          pdf: false,
          webSearch: false,
        },
      },
    ]);
  });

  it('a model without cost has an unknown price', () => {
    const m = configModelInfo('gw', 'x', {});
    expect(m.cost).toEqual({ input: 0, output: 0 });
    expect(isPriceUnknown(m)).toBe(true);
    expect(isPriceUnknown({ ...m, free: true })).toBe(false);
    expect(isPriceUnknown(configModelInfo('gw', 'x', { cost: { input: 1, output: 2 } }))).toBe(false);
  });

  it('built-in provider blocks become overrides and config keys', () => {
    const { config } = parseConfig(
      '{"provider":{"anthropic":{"apiKey":"sk-cfg","baseURL":"https://proxy.test/v1","headers":{"X":"1"}}}}',
      '/c',
    );
    const r = resolveProviderConfig(config);
    expect(r.overrides).toEqual({ anthropic: { baseURL: 'https://proxy.test/v1', headers: { X: '1' } } });
    expect(r.apiKeys).toEqual({ anthropic: 'sk-cfg' });
    expect(r.custom).toEqual([]);
  });

  it('an empty substituted apiKey counts as not set', () => {
    const { config } = parseConfig('{"provider":{"anthropic":{"apiKey":"{env:NOPE}"}}}', '/c', { env: {} });
    expect(resolveProviderConfig(config).apiKeys).toEqual({});
  });

  it('unknown id without type, or the reserved samcode id → CONFIG_INVALID', () => {
    for (const text of ['{"provider":{"mystery":{"baseURL":"https://x.test"}}}', '{"provider":{"samcode":{}}}']) {
      const { config } = parseConfig(text, '/c');
      expect(() => resolveProviderConfig(config)).toThrow(SamCodeError);
    }
  });
});
