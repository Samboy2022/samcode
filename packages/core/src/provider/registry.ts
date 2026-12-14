/**
 * `ProviderRegistry` ([S05] §4, [S09] §1–§2): turns a `ModelRef` into an AI SDK `LanguageModel`.
 * Provider packages are imported lazily on first use and cached per provider.
 */
import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { ModelRef, ProviderInfo } from '../api/types.js';
import { SamCodeError } from '../util/errors.js';
import { parseModelRef } from './model-ref.js';
import {
  BUILT_IN_PROVIDERS,
  DEFAULT_CLOUD_URL,
  loadOpenAICompatible,
  type ModelFactory,
  type ProviderDef,
  type ProviderSettings,
  SAMCODE_PROVIDER_ID,
} from './providers.js';

/** Where API keys come from. `AuthStore` (Task 2.4) implements this; the default reads env vars. */
export interface CredentialSource {
  getApiKey(providerId: string): Promise<string | undefined>;
}

/** A custom OpenAI-compatible provider, already resolved from config ([S09] §2.1, Task 2.3). */
export interface CustomProviderSpec {
  id: string;
  name: string;
  baseURL: string;
  apiKey?: string;
  headers?: Record<string, string>;
}

/** Returns a model for `ref` instead of a real provider (the mock model in tests, Task 2.6). */
export type ModelOverride = (ref: ModelRef) => Promise<LanguageModelV4 | undefined>;

export interface ProviderRegistryOptions {
  credentials?: CredentialSource;
  /** Custom providers from config. An id equal to a built-in one replaces it. */
  custom?: readonly CustomProviderSpec[];
  /** Per-provider `baseURL` / `headers` overrides for built-ins (config `provider.<id>`). */
  overrides?: Readonly<Record<string, Omit<ProviderSettings, 'apiKey'>>>;
  /** SamCode Cloud ([S18] §2). The `samcode` provider resolves only when `token()` returns a value. */
  cloud?: { url?: string; token?: () => Promise<string | undefined> };
  /** `disabledProviders` / `enabledProviders` ([S10] §2). */
  disabled?: readonly string[];
  enabled?: readonly string[] | null;
  /** Environment, injectable for tests. */
  env?: Readonly<Record<string, string | undefined>>;
  modelOverride?: ModelOverride;
}

/** Reads `envKeys` of each provider; first non-empty wins. */
export function envCredentials(env: Readonly<Record<string, string | undefined>> = process.env): CredentialSource {
  return {
    async getApiKey(providerId) {
      const def = BUILT_IN_PROVIDERS.find((p) => p.id === providerId);
      for (const key of def?.envKeys ?? []) {
        const value = env[key];
        if (value) return value;
      }
      return undefined;
    },
  };
}

export class ProviderRegistry {
  readonly #defs = new Map<string, ProviderDef>();
  readonly #custom = new Map<string, CustomProviderSpec>();
  readonly #factories = new Map<string, Promise<ModelFactory>>();
  readonly #options: ProviderRegistryOptions;
  readonly #credentials: CredentialSource;

  constructor(options: ProviderRegistryOptions = {}) {
    this.#options = options;
    this.#credentials = options.credentials ?? envCredentials(options.env);
    for (const def of BUILT_IN_PROVIDERS) this.#defs.set(def.id, def);
    for (const spec of options.custom ?? []) {
      this.#defs.delete(spec.id);
      this.#custom.set(spec.id, spec);
    }
  }

  /** Ids a `ModelRef` may use, sorted. Includes `samcode` only when SamCode Cloud is configured. */
  providerIds(): string[] {
    const ids = [...this.#defs.keys(), ...this.#custom.keys()].filter((id) => this.#isAllowed(id));
    if (this.#options.cloud?.token) ids.push(SAMCODE_PROVIDER_ID);
    return ids.sort();
  }

  async listProviders(): Promise<ProviderInfo[]> {
    return Promise.all(
      this.providerIds().map(async (id) => ({ id, name: this.#name(id), configured: await this.isConfigured(id) })),
    );
  }

  /** True when the provider can be used without more setup (key present, or no key needed). */
  /** Drop the cached factory of a provider, so the next model call reads its key again (after /login, /logout). */
  forget(id: string): void {
    this.#factories.delete(id);
  }

  async isConfigured(id: string): Promise<boolean> {
    if (id === SAMCODE_PROVIDER_ID) return (await this.#options.cloud?.token?.()) !== undefined;
    if (this.#custom.has(id)) return true;
    const def = this.#defs.get(id);
    if (def === undefined) return false;
    if (def.auth !== 'api-key') return true;
    return (await this.#credentials.getApiKey(id)) !== undefined;
  }

  /** The AI SDK model for `ref`. Throws `PROVIDER_UNKNOWN` or `AUTH_FAILED` as a `SamCodeError`. */
  async getModel(ref: ModelRef): Promise<LanguageModelV4> {
    const overridden = await this.#options.modelOverride?.(ref);
    if (overridden !== undefined) return overridden;

    const parsed = parseModelRef(ref);
    if (parsed === undefined) {
      throw new SamCodeError('PROVIDER_UNKNOWN', `"${ref}" is not a model ref.`, {
        hint: 'Use `provider/model-id`, e.g. `anthropic/claude-sonnet-5-5`.',
      });
    }
    const { provider, modelId } = parsed;
    if (!this.providerIds().includes(provider)) {
      const reason = this.#knownButBlocked(provider) ? 'is disabled in your config' : 'is not a known provider';
      throw new SamCodeError('PROVIDER_UNKNOWN', `"${provider}" ${reason}.`, {
        hint: `Available providers: ${this.providerIds().join(', ')}. Custom endpoints go under \`provider\` in config.`,
      });
    }
    let factory = this.#factories.get(provider);
    if (factory === undefined) {
      factory = this.#load(provider);
      this.#factories.set(provider, factory);
      factory.catch(() => this.#factories.delete(provider)); // retry the load next time
    }
    return (await factory)(modelId);
  }

  async #load(id: string): Promise<ModelFactory> {
    if (id === SAMCODE_PROVIDER_ID) {
      const token = await this.#options.cloud?.token?.();
      if (token === undefined) {
        throw new SamCodeError('AUTH_FAILED', 'SamCode Cloud is not connected.', {
          hint: 'SamCode Cloud is not available yet; use another provider.',
        });
      }
      const url = this.#options.cloud?.url ?? DEFAULT_CLOUD_URL;
      return loadOpenAICompatible(SAMCODE_PROVIDER_ID, { apiKey: token, baseURL: `${url.replace(/\/$/, '')}/v1` });
    }
    const custom = this.#custom.get(id);
    if (custom !== undefined) {
      const settings: ProviderSettings = { baseURL: custom.baseURL };
      if (custom.apiKey !== undefined) settings.apiKey = custom.apiKey;
      if (custom.headers !== undefined) settings.headers = custom.headers;
      return loadOpenAICompatible(id, settings);
    }
    const def = this.#defs.get(id) as ProviderDef;
    const settings: ProviderSettings = { ...this.#options.overrides?.[id] };
    const apiKey = await this.#credentials.getApiKey(id);
    if (apiKey !== undefined) settings.apiKey = apiKey;
    else if (def.auth === 'api-key') {
      const env = def.envKeys[0];
      throw new SamCodeError('AUTH_FAILED', `No API key for ${def.name}.`, {
        hint: `Run /login in SamCode, \`samcode auth login ${id}\` in a terminal, or set ${env}.`,
      });
    }
    return def.load(settings);
  }

  /** Display name of a provider ("OpenRouter"), the id when unknown. No key lookups. */
  providerName(id: string): string {
    return this.#name(id);
  }

  #name(id: string): string {
    if (id === SAMCODE_PROVIDER_ID) return 'SamCode Cloud';
    return this.#custom.get(id)?.name ?? this.#defs.get(id)?.name ?? id;
  }

  #isAllowed(id: string): boolean {
    if (this.#options.disabled?.includes(id)) return false;
    const enabled = this.#options.enabled;
    return enabled === null || enabled === undefined || enabled.includes(id);
  }

  #knownButBlocked(id: string): boolean {
    return (this.#defs.has(id) || this.#custom.has(id)) && !this.#isAllowed(id);
  }
}
