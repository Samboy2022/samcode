import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatModelTable } from '../../src/commands/models.js';
import { runCli, tempHome } from '../helpers.js';

describe('samcode models (Task 2.5)', () => {
  it('AC4: `models openrouter --json` prints the merged list (snapshot + cache + config)', async () => {
    const home = tempHome();
    mkdirSync(join(home.dataDir, 'cache'), { recursive: true });
    writeFileSync(
      join(home.dataDir, 'cache', 'models.json'),
      JSON.stringify({
        v: 1,
        fetchedAt: '2026-12-14T00:00:00Z',
        openrouter: [
          {
            ref: 'openrouter/acme/new-model',
            provider: 'openrouter',
            id: 'acme/new-model',
            name: 'Acme New',
            family: 'other',
            context: 64000,
            maxOutput: 4000,
            cost: { input: 1, output: 2 },
            capabilities: {
              tools: true,
              vision: false,
              reasoning: false,
              promptCaching: false,
              pdf: false,
              webSearch: false,
            },
          },
        ],
      }),
    );
    mkdirSync(home.configDir, { recursive: true });
    writeFileSync(
      join(home.configDir, 'config.jsonc'),
      '{ "provider": { "openrouter": { "models": { "deepseek/deepseek-v4-flash": { "name": "My Flash" } } } } }',
    );

    const r = await runCli(home.ctx, 'models', 'openrouter', '--json');
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    const list = JSON.parse(r.out) as { ref: string; name: string; provider: string }[];
    expect(list.every((m) => m.provider === 'openrouter')).toBe(true);
    expect(list[0]).toMatchObject({ ref: 'openrouter/deepseek/deepseek-v4-flash', name: 'My Flash' }); // snapshot + config
    expect(list.some((m) => m.ref === 'openrouter/acme/new-model')).toBe(true); // cache
    expect(list.length).toBeGreaterThan(100);
  });

  it('prints a table by default, and exits 1 for a provider with no models', async () => {
    const home = tempHome();
    const r = await runCli(home.ctx, 'models', 'anthropic');
    expect(r.code).toBe(0);
    expect(r.out.split('\n')[0]).toMatch(/^MODEL\s+CONTEXT\s+PRICE IN \/ OUT \(per 1M\)\s+NOTES$/);
    expect(r.out).toContain('anthropic/claude-sonnet-5-5');
    const none = await runCli(home.ctx, 'models', 'nobody');
    expect(none.code).toBe(1);
    expect(none.out).toBe('No models for provider "nobody".\n');
  });

  it('--refresh offline warns and still shows cached data', async () => {
    const home = tempHome();
    const r = await runCli(home.ctx, 'models', 'anthropic', '--refresh', '--json');
    expect(r.code).toBe(0);
    expect(r.err).toBe('warning: could not refresh the model catalogue; showing cached data\n');
    expect(JSON.parse(r.out).length).toBeGreaterThan(0);
  });

  it('an invalid config is reported with its file and exit 1', async () => {
    const home = tempHome();
    mkdirSync(home.configDir, { recursive: true });
    writeFileSync(join(home.configDir, 'config.jsonc'), '{ "model": 3 }');
    const r = await runCli(home.ctx, 'models');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^error: .*config\.jsonc:1: model: /);
  });

  it('formats free, chat-only, unknown-price and deprecated models', () => {
    const base = {
      provider: 'p',
      family: 'other' as const,
      maxOutput: 1,
      capabilities: {
        tools: true,
        vision: false,
        reasoning: false,
        promptCaching: false,
        pdf: false,
        webSearch: false,
      },
    };
    const table = formatModelTable([
      { ...base, ref: 'p/free', id: 'free', name: 'f', context: 1_048_576, cost: { input: 0, output: 0 }, free: true },
      { ...base, ref: 'p/unknown', id: 'u', name: 'u', context: 8000, cost: { input: 0, output: 0 } },
      {
        ...base,
        ref: 'p/chat',
        id: 'c',
        name: 'c',
        context: 200_000,
        cost: { input: 0.09, output: 2.5 },
        deprecated: true,
        capabilities: { ...base.capabilities, tools: false },
      },
    ]);
    expect(table).toContain('p/free     1M       free');
    expect(table).toMatch(/p\/unknown\s+8K\s+—/);
    expect(table).toMatch(/p\/chat\s+200K\s+\$0\.09 \/ \$2\.50\s+chat only, deprecated/);
  });
});
