/**
 * Builds the pieces of core a CLI command needs (paths, user config, providers, catalogue).
 * Shared by `run`, `auth` and `models`; everything is created lazily per command, so plain
 * `samcode --version` never touches config, providers or the network ([SAG] rule 6).
 */
import { join } from 'node:path';
import {
  AuthStore,
  loadUserConfig,
  ModelCatalog,
  ProviderRegistry,
  resolvePaths,
  resolveProviderConfig,
  type SamCodeConfig,
  type SamCodePaths,
  type SecretBackend,
  testModelOverride,
} from '@samcode-code/core';
import { openInBrowser, type Prompter, terminalPrompter } from './prompt.js';

/** What commands get from the outside world; tests replace any of it. */
export interface CliContext {
  env: Record<string, string | undefined>;
  cwd: string;
  fetch: typeof fetch;
  /** Writes warnings (config problems); defaults to the CLI's error stream. */
  warn?: (text: string) => void;
  prompt?: Prompter;
  openBrowser?: (url: string) => Promise<void> | void;
  /** `--api-key` values by provider id ([S09] §4, first in the resolution order). */
  flagKeys?: Record<string, string>;
  /** Overrides keychain/file selection (tests). */
  secretBackend?: () => Promise<SecretBackend>;
}

export function defaultContext(): CliContext {
  return {
    env: process.env,
    cwd: process.cwd(),
    fetch: globalThis.fetch,
    prompt: terminalPrompter,
    openBrowser: openInBrowser,
  };
}

export interface CliCore {
  paths: SamCodePaths;
  config: SamCodeConfig;
  registry: ProviderRegistry;
  catalog: ModelCatalog;
  auth: AuthStore;
}

export function loadCliCore(ctx: CliContext): CliCore {
  const paths = resolvePaths({ env: ctx.env, cwd: ctx.cwd });
  const { config, warnings } = loadUserConfig(paths.config, { env: ctx.env });
  for (const w of warnings) ctx.warn?.(`warning: ${w}\n`);
  const resolved = resolveProviderConfig(config);
  const auth = new AuthStore({
    env: ctx.env,
    configKeys: resolved.apiKeys,
    flagKeys: ctx.flagKeys ?? {},
    dataDir: paths.data,
    ...(ctx.secretBackend ? { backend: ctx.secretBackend } : {}),
    onWarning: (m) => ctx.warn?.(`warning: ${m}\n`),
  });
  const modelOverride = testModelOverride(ctx.env); // SAMCODE_TEST_MODEL=mock:<file> ([S15] §2)
  const registry = new ProviderRegistry({
    env: ctx.env,
    credentials: auth,
    ...(modelOverride ? { modelOverride } : {}),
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
  return { paths, config, registry, catalog, auth };
}
