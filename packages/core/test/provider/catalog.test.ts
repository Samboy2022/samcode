import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { InProcessCoreClient } from '../../src/api/core-api.js';
import type { ModelInfo, ModelRef } from '../../src/api/types.js';
import { parseConfig } from '../../src/config/loader.js';
import { isChatOnly, ModelCatalog } from '../../src/provider/catalog.js';
import { ProviderRegistry } from '../../src/provider/registry.js';

function model(ref: string, patch: Partial<ModelInfo> = {}): ModelInfo {
  const [provider, ...rest] = ref.split('/');
  return {
    ref: ref as ModelRef,
    provider: provider as string,
    id: rest.join('/'),
    name: ref,
    family: 'other',
    context: 1000,
    maxOutput: 100,
    cost: { input: 1, output: 2 },
    capabilities: { tools: true, vision: false, reasoning: false, promptCaching: false, pdf: false, webSearch: false },
    ...patch,
  };
}

/** A fake `fetch` serving fixed JSON per URL; unknown URLs fail like a network error. */
function fakeFetch(routes: Record<string, unknown>) {
  return vi.fn(async (url: string | URL | Request) => {
    const body = routes[String(url)];
    if (body === undefined) throw new TypeError('fetch failed');
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

const REMOTE = 'https://remote.test/api.json';
const OPENROUTER = 'https://or.test/models';
const OLLAMA = 'http://ollama.test';

function tmpCache(): string {
  return join(mkdtempSync(join(tmpdir(), 'samcode-cat-')), 'cache', 'models.json');
}

describe('ModelCatalog ([S09] §3)', () => {
  it('AC1: merge order bundled → remote → provider lists → config, later wins per ref', async () => {
    const cacheFile = tmpCache();
    const fetch = fakeFetch({
      [REMOTE]: {
        anthropic: { models: { a: { name: 'from remote', tool_call: true, cost: { input: 3, output: 4 } } } },
        openrouter: { models: { 'x/y': { name: 'or via remote', tool_call: true } } },
      },
      [OPENROUTER]: { data: [{ id: 'x/y', name: 'from openrouter list', supported_parameters: ['tools'] }] },
      [`${OLLAMA}/api/tags`]: { models: [{ name: 'qwen3:4b', details: { family: 'qwen3' } }] },
    });
    const { config } = parseConfig(
      '{"provider":{"anthropic":{"models":{"a":{"cost":{"input":9,"output":9}}}},' +
        '"gw":{"type":"openai-compatible","baseURL":"https://gw.test/v1","models":{"m":{"name":"from config"}}}}}',
      '/c',
    );
    const catalog = new ModelCatalog({
      cacheFile,
      fetch,
      remoteUrl: REMOTE,
      openRouterUrl: OPENROUTER,
      ollamaUrl: `${OLLAMA}/v1`,
      providers: config.provider ?? {},
      bundled: async () => [model('anthropic/a', { name: 'bundled' }), model('anthropic/only-bundled')],
    });
    await catalog.load();
    expect(catalog.get('anthropic/a')?.name).toBe('bundled');

    expect(await catalog.refresh()).toEqual({ remote: true, openrouter: true, ollama: true });
    const a = catalog.get('anthropic/a');
    expect(a?.name).toBe('from remote'); // remote over bundled
    expect(a?.cost).toEqual({ input: 9, output: 9 }); // config over remote, only the given field
    expect(catalog.get('openrouter/x/y')?.name).toBe('from openrouter list'); // provider list over remote
    expect(catalog.get('ollama/qwen3:4b')?.family).toBe('qwen');
    expect(catalog.get('anthropic/only-bundled')?.name).toBe('anthropic/only-bundled');
    expect(catalog.get('gw/m')?.name).toBe('from config');
    expect(catalog.list().map((m) => m.ref)[0]).toBe('anthropic/a'); // bundled order kept
    expect(catalog.list('ollama')).toHaveLength(1);

    // The cache is used on the next start without network.
    const offline = new ModelCatalog({ cacheFile, fetch: fakeFetch({}), bundled: async () => [] });
    await offline.load();
    expect(offline.get('openrouter/x/y')?.name).toBe('from openrouter list');
    expect(offline.isStale()).toBe(false);
  });

  it('AC2: a failed refresh is silent and keeps the cache', async () => {
    const cacheFile = tmpCache();
    const ok = new ModelCatalog({
      cacheFile,
      fetch: fakeFetch({ [REMOTE]: { anthropic: { models: { a: { name: 'cached', tool_call: true } } } } }),
      remoteUrl: REMOTE,
      openRouterUrl: OPENROUTER,
      ollama: false,
      bundled: async () => [],
    });
    await ok.load();
    expect((await ok.refresh()).remote).toBe(true);
    const before = readFileSync(cacheFile, 'utf8');

    const failing = fakeFetch({ [REMOTE]: new Response('nope', { status: 500 }) });
    const later = new ModelCatalog({
      cacheFile,
      fetch: failing,
      remoteUrl: REMOTE,
      ollama: false,
      bundled: async () => [],
    });
    await later.load();
    await expect(later.refresh()).resolves.toEqual({ remote: false, openrouter: false, ollama: false });
    expect(later.get('anthropic/a')?.name).toBe('cached');
    expect(readFileSync(cacheFile, 'utf8')).toBe(before); // untouched
  });

  it('a corrupt cache file is ignored', async () => {
    const cacheFile = tmpCache();
    const c = new ModelCatalog({ cacheFile, bundled: async () => [model('a/b')] });
    await c.load(); // missing dir and file
    expect(c.list()).toHaveLength(1);

    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, '{"v":1,"fetchedAt":"2026-');
    const corrupt = new ModelCatalog({ cacheFile, bundled: async () => [model('a/b')] });
    await corrupt.load();
    expect(corrupt.list()).toHaveLength(1);
    expect(corrupt.isStale()).toBe(true);
  });

  it('refreshInBackground refreshes only when stale, and concurrent refreshes share one run', async () => {
    let now = new Date('2026-12-14T00:00:00Z');
    const fetch = fakeFetch({ [REMOTE]: { anthropic: { models: { a: { tool_call: true } } } } });
    const c = new ModelCatalog({
      cacheFile: tmpCache(),
      fetch,
      remoteUrl: REMOTE,
      openRouterUrl: OPENROUTER,
      ollama: false,
      now: () => now,
      bundled: async () => [],
    });
    await c.load();
    await Promise.all([c.refresh(), c.refresh()]);
    expect(fetch).toHaveBeenCalledTimes(2); // remote + openrouter, once
    c.refreshInBackground(); // fresh → no call
    expect(fetch).toHaveBeenCalledTimes(2);
    now = new Date('2026-12-15T01:00:00Z');
    c.refreshInBackground();
    await c.refresh();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('AC3: a model without tool support is flagged chat-only', async () => {
    const c = new ModelCatalog({
      cacheFile: tmpCache(),
      bundled: async () => [
        model('a/chat', { capabilities: { ...model('x/y').capabilities, tools: false } }),
        model('a/agent'),
      ],
    });
    await c.load();
    expect(isChatOnly(c.get('a/chat') as ModelInfo)).toBe(true);
    expect(isChatOnly(c.get('a/agent') as ModelInfo)).toBe(false);
  });

  it('the real bundled snapshot loads, featured prototype presets first', async () => {
    const c = new ModelCatalog({ cacheFile: tmpCache() });
    await c.load();
    const refs = c.list().map((m) => m.ref);
    expect(refs.length).toBeGreaterThan(500);
    expect(refs[0]).toBe('openrouter/deepseek/deepseek-v4-flash');
    expect(c.get('anthropic/claude-sonnet-5-5')?.cost.input).toBeGreaterThan(0);
  });

  it('use before load() is an INTERNAL error', () => {
    expect(() => new ModelCatalog({ cacheFile: tmpCache() }).list()).toThrow(/load\(\) must be called/);
  });
});

describe('CoreAPI.listModels (Task 2.3 AC3)', () => {
  it('configured models appear with their given prices; disabled providers are hidden', async () => {
    const { config } = parseConfig(
      '{"provider":{"gw":{"type":"openai-compatible","baseURL":"https://gw.test/v1",' +
        '"models":{"qwen3-coder":{"cost":{"input":0.4,"output":1.6}}}}},"disabledProviders":["openai"]}',
      '/c',
    );
    const registry = new ProviderRegistry({
      custom: [{ id: 'gw', name: 'GW', baseURL: 'https://gw.test/v1' }],
      disabled: config.disabledProviders ?? [],
    });
    const catalog = new ModelCatalog({
      cacheFile: tmpCache(),
      providers: config.provider ?? {},
      bundled: async () => [model('openai/gpt-x'), model('anthropic/a')],
    });
    const client = new InProcessCoreClient({ registry, catalog });
    const gw = await client.listModels('gw');
    expect(gw.map((m) => [m.ref, m.cost])).toEqual([['gw/qwen3-coder', { input: 0.4, output: 1.6 }]]);
    const all = (await client.listModels()).map((m) => m.ref);
    expect(all).toContain('anthropic/a');
    expect(all).not.toContain('openai/gpt-x');
  });
});
