import { describe, expect, it, vi } from 'vitest';
import { createAuthBridge } from '../src/auth-bridge.js';
import { loadCliCore } from '../src/core.js';
import { tempHome } from './helpers.js';

const KEY = 'sk-ant-api03-VERYSECRETKEYMATERIAL000';
const status = (code: number) => vi.fn(async () => new Response('{}', { status: code })) as unknown as typeof fetch;

function setup(code = 200, env: Record<string, string> = {}) {
  const home = tempHome(env);
  const { auth, registry } = loadCliCore(home.ctx);
  const fetch = status(code);
  const forget = vi.spyOn(registry, 'forget');
  return { home, bridge: createAuthBridge({ auth, registry, fetch }), fetch, forget };
}

describe('TUI auth bridge (/login, /logout)', () => {
  it('lists providers with status; local and cloud ones are not loginable', async () => {
    const { bridge } = setup(200, { OPENAI_API_KEY: 'sk-env' });
    const rows = await bridge.providers();
    const by = (id: string) => rows.find((r) => r.id === id);
    expect(by('openrouter')).toMatchObject({ loginable: true, browser: true, configured: false });
    expect(by('openai')).toMatchObject({ loginable: true, configured: true, source: 'env OPENAI_API_KEY' });
    expect(by('ollama')).toMatchObject({ loginable: false, note: 'Runs locally; no login needed.' });
    expect(JSON.stringify(rows)).not.toContain('sk-env');
  });

  it('verifies, saves and makes the registry reload the provider', async () => {
    const { bridge, home, fetch, forget } = setup();
    const msg = await bridge.loginWithKey('anthropic', `  ${KEY}\n`);
    expect(msg).toBe('anthropic key verified and saved to the OS keychain.');
    expect(home.secrets.data.get('anthropic')).toBe(KEY);
    expect(fetch).toHaveBeenCalledOnce();
    expect(forget).toHaveBeenCalledWith('anthropic');
  });

  it('does not save a rejected key', async () => {
    const { bridge, home } = setup(401);
    await expect(bridge.loginWithKey('anthropic', KEY)).rejects.toMatchObject({ code: 'AUTH_FAILED' });
    expect(home.secrets.data.size).toBe(0);
  });

  it('refuses unknown providers and browser login outside OpenRouter', async () => {
    const { bridge } = setup();
    await expect(bridge.loginWithKey('nope', KEY)).rejects.toMatchObject({ code: 'PROVIDER_UNKNOWN' });
    await expect(bridge.loginWithBrowser('anthropic', () => undefined)).rejects.toMatchObject({ code: 'AUTH_FAILED' });
  });

  it('logout removes the saved key and says when an env key remains', async () => {
    const { bridge, home, forget } = setup(200, { ANTHROPIC_API_KEY: 'sk-env' });
    await bridge.loginWithKey('anthropic', KEY);
    const msg = await bridge.logout('anthropic');
    expect(msg).toBe(
      'Removed the saved anthropic key. A anthropic key is still available from the ANTHROPIC_API_KEY environment variable.',
    );
    expect(home.secrets.data.size).toBe(0);
    expect(forget).toHaveBeenLastCalledWith('anthropic');
  });
});
