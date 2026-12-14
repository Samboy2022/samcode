import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AuthStore, openSecretBackend } from '../../src/provider/auth.js';
import { EncryptedFileBackend, KeyringBackend, type SecretBackend } from '../../src/provider/auth-backends.js';
import { openRouterOAuth, verifyKey } from '../../src/provider/auth-login.js';
import { SamCodeError } from '../../src/util/errors.js';
import { createLogger } from '../../src/util/logger.js';

const KEY = 'sk-ant-api03-REALLYSECRETVALUE1234567890';

function memory(): SecretBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    kind: 'keychain',
    data,
    get: async (a) => data.get(a),
    set: async (a, s) => void data.set(a, s),
    delete: async (a) => data.delete(a),
  };
}

const tmp = () => mkdtempSync(join(tmpdir(), 'samcode-auth-'));

async function rejection(p: Promise<unknown>): Promise<SamCodeError> {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(SamCodeError);
  return err as SamCodeError;
}

describe('AuthStore resolution order ([S09] §4)', () => {
  it('flag → env → config → keychain', async () => {
    const store = memory();
    store.data.set('anthropic', 'from-keychain');
    const make = (o: { flag?: string; env?: string; config?: string }) =>
      new AuthStore({
        dataDir: tmp(),
        backend: async () => store,
        env: o.env ? { ANTHROPIC_API_KEY: o.env } : {},
        configKeys: o.config ? { anthropic: o.config } : {},
        flagKeys: o.flag ? { anthropic: o.flag } : {},
      });
    expect(await make({ flag: 'f', env: 'e', config: 'c' }).resolve('anthropic')).toEqual({ key: 'f', source: 'flag' });
    expect(await make({ env: 'e', config: 'c' }).resolve('anthropic')).toEqual({
      key: 'e',
      source: 'env',
      envVar: 'ANTHROPIC_API_KEY',
    });
    expect(await make({ config: 'c' }).resolve('anthropic')).toEqual({ key: 'c', source: 'config' });
    expect(await make({}).resolve('anthropic')).toEqual({ key: 'from-keychain', source: 'keychain' });
    expect(await make({}).resolve('openai')).toBeUndefined();
  });

  it('AC2: env var wins over a stored key; status shows env as the source and no key material', async () => {
    const store = memory();
    const auth = new AuthStore({ dataDir: tmp(), backend: async () => store, env: { OPENROUTER_API_KEY: KEY } });
    await auth.save('openrouter', 'sk-or-stored');
    expect(await auth.getApiKey('openrouter')).toBe(KEY);
    const rows = await auth.status(['openrouter', 'anthropic', 'ollama', 'amazon-bedrock']);
    expect(rows).toEqual([
      {
        id: 'openrouter',
        name: 'OpenRouter',
        configured: true,
        auth: 'api-key',
        source: 'env',
        envVar: 'OPENROUTER_API_KEY',
      },
      { id: 'anthropic', name: 'Anthropic', configured: false, auth: 'api-key' },
      { id: 'ollama', name: 'Ollama (local)', configured: true, auth: 'none' },
      { id: 'amazon-bedrock', name: 'Amazon Bedrock', configured: true, auth: 'cloud-credentials' },
    ]);
    expect(JSON.stringify(rows)).not.toContain('sk-');
  });

  it('the backend is opened only when a stored key is actually needed', async () => {
    const open = vi.fn(async () => memory());
    const auth = new AuthStore({ dataDir: tmp(), backend: open, env: { OPENAI_API_KEY: 'k' } });
    await auth.resolve('openai');
    expect(open).not.toHaveBeenCalled();
    await auth.resolve('anthropic');
    await auth.resolve('groq');
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('secret backends', () => {
  it('AC4: keyring unavailable → encrypted file + warning', async () => {
    const dir = tmp();
    const warn = vi.fn();
    const backend = await openSecretBackend(dir, warn, async () => {
      throw new Error('Platform secure storage failure: no secret service');
    });
    expect(backend).toBeInstanceOf(EncryptedFileBackend);
    expect(backend.kind).toBe('file');
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatch(/No OS keychain is available.*auth\.json, mode 0600/);
  });

  it('a working keyring is used as-is', async () => {
    const kr = memory();
    expect(await openSecretBackend(tmp(), vi.fn(), async () => kr)).toBe(kr);
  });

  it('encrypted file: round trip, mode 0600, no plaintext on disk, unreadable elsewhere', async () => {
    const file = join(tmp(), 'data', 'auth.json');
    const here = new EncryptedFileBackend(file, 'machine-A');
    await here.set('anthropic', KEY);
    await here.set('openai', 'sk-other');
    expect(await here.get('anthropic')).toBe(KEY);
    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain('REALLYSECRET');
    expect(raw).not.toContain('sk-');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(await new EncryptedFileBackend(file, 'machine-B').get('anthropic')).toBeUndefined();
    expect(await here.delete('anthropic')).toBe(true);
    expect(await here.delete('anthropic')).toBe(false);
    expect(await here.get('openai')).toBe('sk-other');
  });

  it('KeyringBackend maps to service samcode-code / account <provider>', async () => {
    const calls: string[] = [];
    const entries = new Map<string, string>();
    class AsyncEntry {
      constructor(
        readonly service: string,
        readonly account: string,
      ) {
        calls.push(`${service}:${account}`);
      }
      getPassword = async () => entries.get(this.account) ?? null;
      setPassword = async (p: string) => void entries.set(this.account, p);
      deletePassword = async () => {
        if (!entries.has(this.account)) throw new Error('No matching entry');
        return entries.delete(this.account);
      };
    }
    const kr = new KeyringBackend({ AsyncEntry });
    await kr.set('openai', 'k');
    expect(await kr.get('openai')).toBe('k');
    expect(await kr.delete('openai')).toBe(true);
    expect(await kr.delete('openai')).toBe(false);
    expect(calls[0]).toBe('samcode-code:openai');
  });
});

describe('verifyKey', () => {
  const respond = (status: number) => vi.fn(async () => new Response('{}', { status })) as unknown as typeof fetch;

  it('passes on 200 and sends the key only in the provider header', async () => {
    const fetch = respond(200);
    await verifyKey('anthropic', KEY, { fetch });
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/models?limit=1');
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)['x-api-key']).toBe(KEY);
  });

  it('AC1: a rejected key → AUTH_FAILED with a hint, and the message never contains the key', async () => {
    for (const [provider, status] of [
      ['openai', 401],
      ['openrouter', 403],
      ['google', 400],
    ] as const) {
      const err = await rejection(verifyKey(provider, KEY, { fetch: respond(status) }));
      expect(err.code).toBe('AUTH_FAILED');
      expect(err.message).toBe(`${provider} rejected the key (HTTP ${status}); it was not saved.`);
      expect(err.hint).toContain(`samcode auth login ${provider}`);
      expect(`${err.message}${err.hint}`).not.toContain(KEY);
    }
  });

  it('network errors and 5xx also refuse to save', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect((await rejection(verifyKey('groq', KEY, { fetch: offline }))).message).toMatch(/Could not reach groq/);
    expect((await rejection(verifyKey('groq', KEY, { fetch: respond(503) }))).message).toMatch(/HTTP 503/);
    expect((await rejection(verifyKey('azure', KEY, { fetch: respond(200) }))).message).toMatch(/can't check azure/);
  });
});

describe('OpenRouter OAuth PKCE', () => {
  /** Plays the browser: follows the auth URL's callback with a code and the given state. */
  function browser(stateOverride?: string) {
    return async (url: string) => {
      const auth = new URL(url);
      const cb = new URL(auth.searchParams.get('callback_url') as string);
      cb.searchParams.set('code', 'the-code');
      cb.searchParams.set('state', stateOverride ?? (auth.searchParams.get('state') as string));
      setTimeout(() => void globalThis.fetch(cb), 5);
    };
  }

  it('exchanges the callback code with the PKCE verifier for a key', async () => {
    let sentUrl = '';
    const exchange = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, string>;
      expect(body.code).toBe('the-code');
      expect(body.code_challenge_method).toBe('S256');
      const { createHash } = await import('node:crypto');
      const challenge = createHash('sha256')
        .update(body.code_verifier as string)
        .digest('base64url');
      expect(new URL(sentUrl).searchParams.get('code_challenge')).toBe(challenge);
      return new Response(JSON.stringify({ key: 'sk-or-v1-new', user_id: 'u' }));
    }) as unknown as typeof fetch;
    const key = await openRouterOAuth({
      openBrowser: async (url) => {
        sentUrl = url;
        await browser()(url);
      },
      fetch: exchange,
    });
    expect(key).toBe('sk-or-v1-new');
    const auth = new URL(sentUrl);
    expect(auth.origin + auth.pathname).toBe('https://openrouter.ai/auth');
    expect(auth.searchParams.get('callback_url')).toMatch(/^http:\/\/localhost:\d+\/callback$/);
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('a callback with the wrong state is refused', async () => {
    const err = await rejection(openRouterOAuth({ openBrowser: browser('forged'), fetch: vi.fn() as never }));
    expect(err.message).toBe('OpenRouter login failed: state mismatch.');
  });

  it('times out when the browser never calls back, and a failed exchange is AUTH_FAILED', async () => {
    const t = await rejection(openRouterOAuth({ openBrowser: () => {}, timeoutMs: 30 }));
    expect(t.message).toBe('OpenRouter login failed: timed out waiting for the browser.');
    const bad = vi.fn(async () => new Response('{"error":{}}', { status: 403 })) as unknown as typeof fetch;
    const e = await rejection(openRouterOAuth({ openBrowser: browser(), fetch: bad }));
    expect(e.message).toBe('OpenRouter did not issue a key (HTTP 403).');
  });
});

describe('secret redaction', () => {
  it('a logged auth status or key-shaped value is redacted', () => {
    const dir = tmp();
    const log = createLogger({ dir, now: () => new Date('2026-12-14T00:00:00Z') });
    log.info('login', { provider: 'anthropic', apiKey: KEY, note: `key ${KEY}` });
    const text = readFileSync(join(dir, 'samcode-2026-12-14.log'), 'utf8');
    expect(text).not.toContain('REALLYSECRET');
  });
});
