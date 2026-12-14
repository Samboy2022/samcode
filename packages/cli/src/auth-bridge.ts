/**
 * `/login` and `/logout` for the TUI: the same steps as `samcode auth login|logout` (verify the key
 * with the provider, save it to the keychain or encrypted file, warn when an env var wins), exposed
 * as the TUI's `AuthBridge`. The registry forgets the provider so the next call uses the new key.
 */
import type { AuthStore, ProviderRegistry } from '@samcode-code/core';
import { KEY_PROBES, openRouterOAuth, SamCodeError, verifyKey } from '@samcode-code/core';
import type { AuthBridge, AuthProviderRow } from '@samcode-code/tui';

const WHERE = { keychain: 'the OS keychain', file: 'the encrypted key file' } as const;

export interface AuthBridgeDeps {
  auth: AuthStore;
  registry: ProviderRegistry;
  fetch?: typeof fetch;
  openBrowser?: (url: string) => Promise<void> | void;
}

function noteFor(auth: string, id: string): string | undefined {
  if (auth === 'none') return 'Runs locally; no login needed.';
  if (auth === 'cloud-credentials') return 'Uses your cloud credentials (environment or the cloud CLI).';
  if (auth === 'samcode-cloud') return 'SamCode Cloud is not available yet.';
  return KEY_PROBES[id] === undefined ? 'Set its key in config or the environment.' : undefined;
}

export function createAuthBridge(d: AuthBridgeDeps): AuthBridge {
  const saved = async (provider: string, key: string): Promise<string> => {
    const where = await d.auth.save(provider, key);
    d.registry.forget(provider);
    const active = await d.auth.resolve(provider);
    const env =
      active?.source === 'env' ? ` Note: ${active.envVar} is set in your environment and takes precedence.` : '';
    return `${provider} key verified and saved to ${WHERE[where]}.${env}`;
  };
  const check = (provider: string): void => {
    if (!d.registry.providerIds().includes(provider)) {
      throw new SamCodeError('PROVIDER_UNKNOWN', `"${provider}" is not a known provider.`, {
        hint: 'Run /login without a name to pick one.',
      });
    }
  };
  return {
    async providers(): Promise<AuthProviderRow[]> {
      const rows = await d.auth.status(d.registry.providerIds());
      return rows.map((r) => {
        const note = noteFor(r.auth, r.id);
        return {
          id: r.id,
          name: r.name,
          configured: r.configured,
          ...(r.source ? { source: r.source === 'env' && r.envVar ? `env ${r.envVar}` : r.source } : {}),
          loginable: r.auth === 'api-key' && KEY_PROBES[r.id] !== undefined,
          browser: r.id === 'openrouter',
          ...(note ? { note } : {}),
        };
      });
    },
    async loginWithKey(provider, key, signal) {
      check(provider);
      const k = key.trim();
      if (k === '') throw new SamCodeError('AUTH_FAILED', 'No key entered; nothing was saved.');
      await verifyKey(provider, k, { ...(d.fetch ? { fetch: d.fetch } : {}), ...(signal ? { signal } : {}) });
      return saved(provider, k);
    },
    async loginWithBrowser(provider, onUrl, signal) {
      check(provider);
      if (provider !== 'openrouter') {
        throw new SamCodeError('AUTH_FAILED', `${provider} has no browser login.`, {
          hint: 'Paste an API key instead.',
        });
      }
      const key = await openRouterOAuth({
        openBrowser: d.openBrowser ?? (() => {}),
        onUrl,
        ...(d.fetch ? { fetch: d.fetch } : {}),
        ...(signal ? { signal } : {}),
      });
      return saved(provider, key);
    },
    async logout(provider) {
      check(provider);
      const removed = await d.auth.remove(provider);
      d.registry.forget(provider);
      const still = await d.auth.resolve(provider);
      const from = still
        ? still.source === 'env'
          ? `the ${still.envVar} environment variable`
          : `your ${still.source}`
        : '';
      return `${removed ? `Removed the saved ${provider} key.` : `No saved ${provider} key.`}${still ? ` A ${provider} key is still available from ${from}.` : ''}`;
    },
  };
}
