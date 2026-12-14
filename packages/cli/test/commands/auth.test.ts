import { describe, expect, it, vi } from 'vitest';
import type { Prompter } from '../../src/prompt.js';
import { runCli, tempHome } from '../helpers.js';

const KEY = 'sk-ant-api03-VERYSECRETKEYMATERIAL000';

function answers(...replies: string[]): Prompter {
  const queue = [...replies];
  const next = async () => queue.shift() ?? '';
  return { text: next, secret: next };
}

const status = (code: number) => vi.fn(async () => new Response('{}', { status: code })) as unknown as typeof fetch;

describe('samcode auth (Task 2.4)', () => {
  it('login verifies the key with a test call, then saves it', async () => {
    const home = tempHome();
    const fetch = status(200);
    const r = await runCli({ ...home.ctx, fetch, prompt: answers(KEY) }, 'auth', 'login', 'anthropic');
    expect(r.code).toBe(0);
    expect(r.out).toBe('✓ anthropic key verified and saved to the OS keychain.\n');
    expect(home.secrets.data.get('anthropic')).toBe(KEY);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('AC1: an invalid key is not saved; AUTH_FAILED with a hint, exit 1', async () => {
    const home = tempHome();
    const r = await runCli({ ...home.ctx, fetch: status(401), prompt: answers(KEY) }, 'auth', 'login', 'anthropic');
    expect(r.code).toBe(1);
    expect(r.err).toBe(
      'error: anthropic rejected the key (HTTP 401); it was not saved.\n' +
        'Copy the key again from the anthropic dashboard and run `samcode auth login anthropic`.\n',
    );
    expect(home.secrets.data.size).toBe(0);
  });

  it('login notes when an env var will still take precedence', async () => {
    const home = tempHome({ OPENAI_API_KEY: 'sk-env' });
    const r = await runCli({ ...home.ctx, fetch: status(200), prompt: answers('sk-new') }, 'auth', 'login', 'openai');
    expect(r.out).toContain('Note: OPENAI_API_KEY is set in your environment and takes precedence over the saved key.');
  });

  it('OpenRouter: browser login (PKCE) by default', async () => {
    const home = tempHome();
    const fakeFetch = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u === 'https://openrouter.ai/api/v1/auth/keys')
        return new Response(JSON.stringify({ key: 'sk-or-v1-oauth' }));
      if (u === 'https://openrouter.ai/api/v1/key') return new Response('{"data":{}}');
      throw new Error(`unexpected ${u}`);
    }) as unknown as typeof fetch;
    const openBrowser = vi.fn(async (url: string) => {
      const auth = new URL(url);
      const cb = new URL(auth.searchParams.get('callback_url') as string);
      cb.searchParams.set('code', 'c');
      cb.searchParams.set('state', auth.searchParams.get('state') as string);
      setTimeout(() => void globalThis.fetch(cb), 5);
    });
    const r = await runCli(
      { ...home.ctx, fetch: fakeFetch, openBrowser, prompt: answers('') },
      'auth',
      'login',
      'openrouter',
    );
    expect(r.code).toBe(0);
    expect(r.out).toContain('Opening your browser to log in to OpenRouter.');
    expect(home.secrets.data.get('openrouter')).toBe('sk-or-v1-oauth');
  });

  it('OpenRouter: answering "n" pastes a key instead', async () => {
    const home = tempHome();
    const r = await runCli(
      { ...home.ctx, fetch: status(200), prompt: answers('n', 'sk-or-v1-pasted') },
      'auth',
      'login',
      'openrouter',
    );
    expect(r.code).toBe(0);
    expect(home.secrets.data.get('openrouter')).toBe('sk-or-v1-pasted');
  });

  it('login refuses providers without pasted keys, and unknown providers', async () => {
    const home = tempHome();
    const local = await runCli({ ...home.ctx, prompt: answers() }, 'auth', 'login', 'ollama');
    expect(local.code).toBe(1);
    expect(local.err).toContain('ollama runs locally and needs no login.');
    const unknown = await runCli({ ...home.ctx, prompt: answers() }, 'auth', 'login', 'nope');
    expect(unknown.err).toMatch(/^error: "nope" is not a known provider\.\nProviders you can log in to: anthropic, /);
  });

  it('AC2: auth list shows env as the source; logout removes a saved key', async () => {
    const home = tempHome({ ANTHROPIC_API_KEY: KEY });
    home.secrets.data.set('openai', 'sk-openai-SECRET');
    const list = await runCli(home.ctx, 'auth', 'list');
    expect(list.code).toBe(0);
    const lines = list.out.split('\n');
    expect(lines[0]).toMatch(/^PROVIDER\s+KEY\s+SOURCE$/);
    expect(lines.find((l) => l.startsWith('anthropic'))).toMatch(/^anthropic\s+✓\s+env \(ANTHROPIC_API_KEY\)$/);
    expect(lines.find((l) => l.startsWith('openai '))).toMatch(/^openai\s+✓\s+keychain$/);
    expect(lines.find((l) => l.startsWith('groq'))).toMatch(/^groq\s+✗\s+not set$/);
    expect(lines.find((l) => l.startsWith('ollama'))).toMatch(/local, no key needed$/);

    const out = await runCli(home.ctx, 'auth', 'logout', 'openai');
    expect(out.out).toBe('Removed the saved openai key.\n');
    const again = await runCli(home.ctx, 'auth', 'logout', 'anthropic');
    expect(again.out).toBe(
      'No saved anthropic key.\nA anthropic key is still available from the ANTHROPIC_API_KEY environment variable.\n',
    );
  });

  it('no command output ever contains key material', async () => {
    const home = tempHome({ ANTHROPIC_API_KEY: KEY });
    home.secrets.data.set('openrouter', 'sk-or-v1-STOREDSECRET');
    const outputs = [
      await runCli(home.ctx, 'auth', 'list'),
      await runCli(home.ctx, 'auth', 'list', 'anthropic'),
      await runCli({ ...home.ctx, fetch: status(401), prompt: answers(KEY) }, 'auth', 'login', 'groq'),
      await runCli(home.ctx, 'auth', 'logout', 'openrouter'),
    ];
    for (const r of outputs) {
      expect(r.out + r.err).not.toContain('VERYSECRET');
      expect(r.out + r.err).not.toContain('STOREDSECRET');
    }
  });
});
