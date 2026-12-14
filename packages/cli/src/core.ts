/**
 * Builds the pieces of core a CLI command needs (paths, user config, providers, catalogue).
 * Shared by `run`, `auth` and `models`; everything is created lazily per command, so plain
 * `samcode --version` never touches config, providers or the network ([SAG] rule 6).
 */
import { join } from 'node:path';
import {
  envCredentials,
  loadUserConfig,
  ModelCatalog,
  ProviderRegistry,
  resolvePaths,
  resolveProviderConfig,
  type SamCodeConfig,
  type SamCodePaths,
} from '@samcode-code/core';

/** What commands get from the outside world; tests replace any of it. */
export interface CliContext {
  env: Record<string, string | undefined>;
  cwd: string;
  fetch: typeof fetch;
  /** Writes warnings (config problems); defaults to the CLI's error stream. */
  warn?: (text: string) => void;
}

export function defaultContext(): CliContext {
  return { env: process.env, cwd: process.cwd(), fetch: globalThis.fetch };
}

export interface CliCore {
  paths: SamCodePaths;
  config: SamCodeConfig;
  registry: ProviderRegistry;
  catalog: ModelCatalog;
}

export function loadCliCore(ctx: CliContext): CliCore {
  const paths = resolvePaths({ env: ctx.env, cwd: ctx.cwd });
  const { config, warnings } = loadUserConfig(paths.config, { env: ctx.env });
  for (const w of warnings) ctx.warn?.(`warning: ${w}\n`);
  const resolved = resolveProviderConfig(config);
  const env = ctx.env;
  const registry = new ProviderRegistry({
    env,
    credentials: {
      // Order ([S09] §4): env var → config apiKey (keychain joins in Task 2.4).
      getApiKey: async (id) => (await envCredentials(env).getApiKey(id)) ?? resolved.apiKeys[id],
    },
    custom: resolved.custom,
    overrides: resolved.overrides,
    disabled: config.disabledProviders ?? [],
    enabled: config.enabledProviders ?? null,
  });
  const catalog = new ModelCatalog({
    cacheFile: join(paths.cache, 'models.json'),
    providers: config.provider ?? {},
    fetch: ctx.fetch,
    ollama: registry.providerIds().includes('ollama'),
    ...(resolved.overrides.ollama?.baseURL ? { ollamaUrl: resolved.overrides.ollama.baseURL } : {}),
  });
  return { paths, config, registry, catalog };
}
