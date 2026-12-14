/**
 * Builds the pieces of core a CLI command needs (paths, user config, providers, catalogue).
 * Shared by `run`, `auth` and `models`; everything is created lazily per command, so plain
 * `samcode --version` never touches config, providers or the network ([SAG] rule 6).
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  AuthStore,
  ConfigService,
  ModelCatalog,
  migrateLegacyConfig,
  ProviderRegistry,
  resolvePaths,
  resolveProviderConfig,
  type SamCodeConfig,
  type SamCodePaths,
  type SecretBackend,
  TrustStore,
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
  /** Piped stdin, or undefined when stdin is a terminal (`samcode run` appends it to the prompt). */
  readStdin?: () => Promise<string | undefined>;
  /** Register a Ctrl+C handler; returns an unregister function. */
  onInterrupt?: (handler: () => void) => () => void;
  /** Home folder for the one-time prototype config migration (D7); tests pass a temp folder. */
  home?: string;
  /** Opens a file in the user's editor and resolves with its exit code (`samcode config edit`). */
  openEditor?: (file: string) => Promise<number>;
}

async function readPipedStdin(): Promise<string | undefined> {
  if (process.stdin.isTTY) return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function onSigint(handler: () => void): () => void {
  process.on('SIGINT', handler);
  return () => process.off('SIGINT', handler);
}

export function defaultContext(): CliContext {
  return {
    env: process.env,
    cwd: process.cwd(),
    fetch: globalThis.fetch,
    prompt: terminalPrompter,
    openBrowser: openInBrowser,
    readStdin: readPipedStdin,
    onInterrupt: onSigint,
  };
}

export interface CliCore {
  paths: SamCodePaths;
  /** The merged config ([S10] §1). */
  config: SamCodeConfig;
  configService: ConfigService;
  trust: TrustStore;
  registry: ProviderRegistry;
  catalog: ModelCatalog;
  auth: AuthStore;
}

/**
 * The prototype's `~/.samcode/config.json` moves into the user config once (D7). Only into the real
 * user config: with `SAMCODE_CONFIG_DIR`/`SAMCODE_DATA_DIR` set (dev runs, tests) the old file is
 * left alone unless a home folder is given explicitly.
 */
function migrateLegacy(ctx: CliContext, paths: SamCodePaths): void {
  const overridden = Boolean(ctx.env.SAMCODE_CONFIG_DIR?.trim() || ctx.env.SAMCODE_DATA_DIR?.trim());
  if (overridden && ctx.home === undefined) return;
  const result = migrateLegacyConfig({ home: ctx.home ?? homedir(), configDir: paths.config, env: ctx.env });
  if (result.migrated) {
    const what = result.model ? `model ${result.model} → ${result.to}` : 'nothing to carry over';
    ctx.warn?.(`note: moved the old ~/.samcode/config.json (${what}); the old file is now ${result.backup}\n`);
  }
}

export interface LoadCliCoreOptions {
  /** Layer 2 values from flags (`-m` → `{ model }`). */
  flags?: SamCodeConfig;
  /** `--config <file>` (layer 3). */
  extraConfig?: string;
  /** Stop on an invalid config file (headless). The TUI passes false: last valid config + a note. */
  strict?: boolean;
}

export function loadCliCore(ctx: CliContext, opts: LoadCliCoreOptions = {}): CliCore {
  const paths = resolvePaths({ env: ctx.env, cwd: ctx.cwd });
  migrateLegacy(ctx, paths);
  const trust = new TrustStore(paths);
  // Headless commands stop on an invalid config (strict); the TUI keeps the last valid one (Task 4.2).
  const configService = new ConfigService({
    configDir: paths.config,
    projectDir: ctx.cwd,
    env: ctx.env,
    trusted: trust.isTrusted(ctx.cwd),
    strict: opts.strict ?? true,
    ...(opts.flags ? { flags: opts.flags } : {}),
    ...(opts.extraConfig ? { extraFile: opts.extraConfig } : {}),
  });
  const config = configService.get();
  for (const w of configService.warnings) ctx.warn?.(`warning: ${w}\n`);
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
  return { paths, config, configService, trust, registry, catalog, auth };
}
