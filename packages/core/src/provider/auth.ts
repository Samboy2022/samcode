/**
 * `AuthStore` ([S05] §4, [S09] §4): resolves provider keys and stores them safely.
 *
 * Resolution order per provider: `--api-key` flag → env var ([S10] §3) → config `apiKey` → keychain
 * (or the encrypted-file fallback). Keys are never logged or printed ([S16] T4); `status()` reports
 * only whether a key exists and where it came from.
 */
import { join } from 'node:path';
import { EncryptedFileBackend, KeyringBackend, type SecretBackend } from './auth-backends.js';
import { BUILT_IN_PROVIDERS, type ProviderDef } from './providers.js';
import type { CredentialSource } from './registry.js';

export type KeySource = 'flag' | 'env' | 'config' | 'keychain' | 'file';

export interface ResolvedKey {
  key: string;
  source: KeySource;
  /** The env var name when `source` is `env`. */
  envVar?: string;
}

export interface AuthStatus {
  id: string;
  name: string;
  configured: boolean;
  source?: KeySource;
  envVar?: string;
  /** How this provider authenticates: keys can be stored only for `api-key` providers. */
  auth: ProviderDef['auth'];
}

export interface AuthStoreOptions {
  env?: Readonly<Record<string, string | undefined>>;
  /** `apiKey` values from config, by provider id. */
  configKeys?: Readonly<Record<string, string>>;
  /** `--api-key` given on the command line, by provider id. */
  flagKeys?: Readonly<Record<string, string>>;
  /** Data dir, for the encrypted fallback file `<data>/auth.json`. */
  dataDir: string;
  /** Overrides backend selection (tests). */
  backend?: () => Promise<SecretBackend>;
  /** Called once if the keychain is unavailable and the encrypted file is used. */
  onWarning?: (message: string) => void;
  providers?: readonly ProviderDef[];
}

/** Keychain if it works, else the encrypted file with a warning ([S04] S2.3 AC4). */
export async function openSecretBackend(
  dataDir: string,
  onWarning?: (message: string) => void,
  openKeyring: () => Promise<SecretBackend> = () => KeyringBackend.open(),
): Promise<SecretBackend> {
  try {
    return await openKeyring();
  } catch {
    const file = join(dataDir, 'auth.json');
    onWarning?.(
      `No OS keychain is available, so keys are stored in an encrypted file (${file}, mode 0600). ` +
        'Install a secret service (e.g. gnome-keyring) to use the keychain instead.',
    );
    return new EncryptedFileBackend(file);
  }
}

export class AuthStore implements CredentialSource {
  readonly #opts: AuthStoreOptions;
  readonly #providers: readonly ProviderDef[];
  #backend: Promise<SecretBackend> | undefined;

  constructor(options: AuthStoreOptions) {
    this.#opts = options;
    this.#providers = options.providers ?? BUILT_IN_PROVIDERS;
  }

  /** The storage in use, opened on first need (never at startup). */
  backend(): Promise<SecretBackend> {
    this.#backend ??= (this.#opts.backend ?? (() => openSecretBackend(this.#opts.dataDir, this.#opts.onWarning)))();
    return this.#backend;
  }

  async resolve(providerId: string): Promise<ResolvedKey | undefined> {
    const flag = this.#opts.flagKeys?.[providerId];
    if (flag) return { key: flag, source: 'flag' };
    const env = this.#opts.env ?? process.env;
    for (const name of this.#def(providerId)?.envKeys ?? []) {
      const value = env[name];
      if (value) return { key: value, source: 'env', envVar: name };
    }
    const config = this.#opts.configKeys?.[providerId];
    if (config) return { key: config, source: 'config' };
    const backend = await this.backend();
    const stored = await backend.get(providerId);
    return stored ? { key: stored, source: backend.kind } : undefined;
  }

  async getApiKey(providerId: string): Promise<string | undefined> {
    return (await this.resolve(providerId))?.key;
  }

  /** Store a key (after it was verified). Returns where it went. */
  async save(providerId: string, key: string): Promise<SecretBackend['kind']> {
    const backend = await this.backend();
    await backend.set(providerId, key);
    return backend.kind;
  }

  async remove(providerId: string): Promise<boolean> {
    return (await this.backend()).delete(providerId);
  }

  /** One row per provider for `samcode auth list`; never includes key material. */
  async status(ids: readonly string[] = this.#providers.map((p) => p.id)): Promise<AuthStatus[]> {
    const rows: AuthStatus[] = [];
    for (const id of ids) {
      const def = this.#def(id);
      const auth = def?.auth ?? 'api-key';
      const row: AuthStatus = { id, name: def?.name ?? id, configured: auth !== 'api-key', auth };
      if (auth === 'api-key') {
        const r = await this.resolve(id);
        if (r !== undefined) {
          row.configured = true;
          row.source = r.source;
          if (r.envVar !== undefined) row.envVar = r.envVar;
        }
      }
      rows.push(row);
    }
    return rows;
  }

  #def(id: string): ProviderDef | undefined {
    return this.#providers.find((p) => p.id === id);
  }
}

/**
 * Device-code login for SamCode Cloud ([S18] §2, [S09] §4 "`samcode auth login samcode`").
 * Interface only in v1; implemented with SamCode Cloud.
 */
export interface DeviceFlowAuth {
  /** Ask the server for a device code to show the user. */
  start(
    signal?: AbortSignal,
  ): Promise<{ userCode: string; verificationUri: string; expiresIn: number; interval: number }>;
  /** Poll until the user approves (resolves with a token) or the code expires (rejects). */
  poll(signal?: AbortSignal): Promise<{ token: string }>;
}
