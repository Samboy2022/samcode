/**
 * Login helpers ([S09] §4, [S04] S2.3): key verification with a cheap test call, and the OpenRouter
 * OAuth PKCE browser flow. No key is ever logged; errors never include it.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SamCodeError } from '../util/errors.js';

/** A request that only succeeds with a valid key: list models (or OpenRouter's key info). */
interface Probe {
  url: string;
  headers: (key: string) => Record<string, string>;
  /** Status codes that mean "bad key" (besides 401/403). */
  invalid?: number[];
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });

/** Providers whose keys `samcode auth login` can verify. */
export const KEY_PROBES: Readonly<Record<string, Probe>> = {
  anthropic: {
    url: 'https://api.anthropic.com/v1/models?limit=1',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  },
  openai: { url: 'https://api.openai.com/v1/models', headers: bearer },
  google: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    headers: (key) => ({ 'x-goog-api-key': key }),
    invalid: [400], // Gemini answers 400 "API key not valid"
  },
  openrouter: { url: 'https://openrouter.ai/api/v1/key', headers: bearer },
  groq: { url: 'https://api.groq.com/openai/v1/models', headers: bearer },
  deepseek: { url: 'https://api.deepseek.com/models', headers: bearer },
  mistral: { url: 'https://api.mistral.ai/v1/models', headers: bearer },
  xai: { url: 'https://api.x.ai/v1/models', headers: bearer },
  together: { url: 'https://api.together.xyz/v1/models', headers: bearer },
  fireworks: { url: 'https://api.fireworks.ai/inference/v1/models', headers: bearer },
  cerebras: { url: 'https://api.cerebras.ai/v1/models', headers: bearer },
};

/**
 * Check a key with one cheap request. Resolves on success; throws `AUTH_FAILED` for a rejected key
 * and for anything that stops the check (network, server error), so an unverified key is never saved.
 */
export async function verifyKey(
  providerId: string,
  key: string,
  options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<void> {
  const probe = KEY_PROBES[providerId];
  if (probe === undefined) {
    throw new SamCodeError('AUTH_FAILED', `SamCode can't check ${providerId} keys at login.`, {
      hint: `Set the provider's environment variable instead (see \`samcode auth list\`).`,
    });
  }
  let res: Response;
  try {
    res = await (options.fetch ?? fetch)(probe.url, {
      headers: probe.headers(key),
      signal: options.signal ?? AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new SamCodeError('AUTH_FAILED', `Could not reach ${providerId} to check the key; nothing was saved.`, {
      hint: 'Check your internet connection (or HTTPS_PROXY), then try again.',
      cause: err,
    });
  }
  if (res.ok) return;
  if (res.status === 401 || res.status === 403 || probe.invalid?.includes(res.status)) {
    throw new SamCodeError('AUTH_FAILED', `${providerId} rejected the key (HTTP ${res.status}); it was not saved.`, {
      hint: `Copy the key again from the ${providerId} dashboard and run \`samcode auth login ${providerId}\`.`,
    });
  }
  throw new SamCodeError(
    'AUTH_FAILED',
    `${providerId} answered HTTP ${res.status} while checking the key; nothing was saved.`,
    {
      hint: 'The provider may be having problems. Try again in a minute.',
    },
  );
}

const base64url = (buf: Buffer) => buf.toString('base64url');

export interface OpenRouterOAuthOptions {
  /** Opens the URL in the user's browser. */
  openBrowser: (url: string) => Promise<void> | void;
  /** Also tells the user the URL, in case the browser does not open. */
  onUrl?: (url: string) => void;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Give up after this long (default 5 minutes). */
  timeoutMs?: number;
  authUrl?: string;
  exchangeUrl?: string;
}

const PAGE = (msg: string) =>
  `<!doctype html><meta charset="utf-8"><title>SamCode</title><body style="font-family:system-ui;padding:3em">` +
  `<h1>${msg}</h1><p>You can close this tab and return to the terminal.</p></body>`;

/**
 * OpenRouter OAuth PKCE (S256) with a one-shot localhost callback server. Resolves with the new key.
 * The server listens on `localhost` only, on a random port, and closes after the first callback.
 */
export async function openRouterOAuth(options: OpenRouterOAuthOptions): Promise<string> {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash('sha256').update(verifier).digest());
  const state = base64url(randomBytes(16));
  const doFetch = options.fetch ?? fetch;

  type Outcome = { code?: string; error?: string };
  let finish: (result: Outcome) => void = () => {};
  const callback = new Promise<Outcome>((resolve) => {
    finish = resolve;
  });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }
    const code = url.searchParams.get('code');
    const ok = code !== null && url.searchParams.get('state') === state;
    res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PAGE(ok ? 'Logged in to OpenRouter' : 'Login failed'));
    finish(ok ? { code } : { error: code === null ? 'no code in the callback' : 'state mismatch' });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, 'localhost', resolve);
  });
  try {
    const port = (server.address() as AddressInfo).port;
    const auth = new URL(options.authUrl ?? 'https://openrouter.ai/auth');
    auth.searchParams.set('callback_url', `http://localhost:${port}/callback`);
    auth.searchParams.set('code_challenge', challenge);
    auth.searchParams.set('code_challenge_method', 'S256');
    auth.searchParams.set('state', state);
    auth.searchParams.set('key_label', 'SamCode');
    options.onUrl?.(auth.toString());
    await options.openBrowser(auth.toString());

    const timeoutMs = options.timeoutMs ?? 5 * 60_000;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Outcome>((resolve) => {
      timer = setTimeout(() => resolve({ error: 'timed out waiting for the browser' }), timeoutMs);
    });
    const aborted = new Promise<Outcome>((resolve) => {
      options.signal?.addEventListener('abort', () => resolve({ error: 'cancelled' }), { once: true });
    });
    const result: Outcome = await Promise.race([callback, timeout, aborted]);
    clearTimeout(timer);
    if (result.code === undefined) {
      throw new SamCodeError('AUTH_FAILED', `OpenRouter login failed: ${result.error ?? 'no code'}.`, {
        hint: 'Run `samcode auth login openrouter` again, or paste a key from openrouter.ai/keys.',
      });
    }
    const res = await doFetch(options.exchangeUrl ?? 'https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: result.code, code_verifier: verifier, code_challenge_method: 'S256' }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as { key?: unknown };
    if (!res.ok || typeof body.key !== 'string') {
      throw new SamCodeError('AUTH_FAILED', `OpenRouter did not issue a key (HTTP ${res.status}).`, {
        hint: 'The login code expires after 10 minutes. Run `samcode auth login openrouter` again.',
      });
    }
    return body.key;
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
}
