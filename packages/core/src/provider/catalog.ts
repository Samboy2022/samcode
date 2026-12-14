/**
 * `ModelCatalog` ([S05] §4, [S09] §3): model metadata, prices and capabilities.
 *
 * Sources, merged in order (later wins per ref):
 *   1. bundled snapshot (`@samcode-code/models`)
 *   2. remote catalogue (models.dev-style, refreshed daily, cached in `<cache>/models.json`)
 *   3. provider lists (OpenRouter `/models`, Ollama `/api/tags`, also cached)
 *   4. user config (`provider.<id>.models`; only the fields given override)
 *
 * `load()` reads disk only. Network happens in `refresh()`, which the app starts in the background
 * after startup ([SAG] rule 6); every refresh failure is silent and keeps the cache ([S04] S2.4 AC2).
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fromModelsDev, fromOllamaTags, fromOpenRouterModels, loadSnapshot } from '@samcode-code/models';
import type { ModelInfo } from '../api/types.js';
import type { ProviderConfig } from '../config/schema.js';
import { SamCodeError } from '../util/errors.js';
import type { Logger } from '../util/logger.js';
import { configModelInfo } from './custom.js';

export const DEFAULT_REMOTE_CATALOGUE = 'https://models.dev/api.json';
export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Contents of `<cache>/models.json`. */
interface CatalogCache {
  v: 1;
  fetchedAt: string;
  remote?: ModelInfo[];
  openrouter?: ModelInfo[];
  ollama?: ModelInfo[];
}

type Source = 'remote' | 'openrouter' | 'ollama';
export type RefreshResult = Record<Source, boolean>;

export interface ModelCatalogOptions {
  /** `<cache>/models.json` ([S05] §5.1). */
  cacheFile: string;
  /** Config `provider` block, for model overrides. */
  providers?: Readonly<Record<string, ProviderConfig>>;
  fetch?: typeof fetch;
  remoteUrl?: string;
  openRouterUrl?: string;
  /** Ollama root (no `/v1`). */
  ollamaUrl?: string;
  /** Skip the Ollama list (e.g. provider disabled). */
  ollama?: boolean;
  maxAgeMs?: number;
  now?: () => Date;
  logger?: Logger;
  bundled?: () => Promise<ModelInfo[]>;
}

/** "chat only": the model can't call tools, so only the `ask` agent may use it ([S09] §3). */
export function isChatOnly(model: Pick<ModelInfo, 'capabilities'>): boolean {
  return !model.capabilities.tools;
}

/** Apply a config model block over an existing entry: only the fields the user gave change. */
function applyConfig(base: ModelInfo, block: NonNullable<ProviderConfig['models']>[string]): ModelInfo {
  const next: ModelInfo = { ...base, capabilities: { ...base.capabilities } };
  if (block.name !== undefined) next.name = block.name;
  if (block.context !== undefined) next.context = block.context;
  if (block.maxOutput !== undefined) next.maxOutput = block.maxOutput;
  if (block.cost !== undefined) next.cost = { ...block.cost };
  if (block.tools !== undefined) next.capabilities.tools = block.tools;
  if (block.vision !== undefined) next.capabilities.vision = block.vision;
  if (block.reasoning !== undefined) next.capabilities.reasoning = block.reasoning;
  return next;
}

export class ModelCatalog {
  readonly #opts: ModelCatalogOptions;
  #models = new Map<string, ModelInfo>();
  #cache: CatalogCache | undefined;
  #bundled: ModelInfo[] = [];
  #loaded = false;
  #refreshing: Promise<RefreshResult> | undefined;

  constructor(options: ModelCatalogOptions) {
    this.#opts = options;
  }

  /** Read the snapshot and the cache file. No network. Safe to call more than once. */
  async load(): Promise<void> {
    this.#bundled = await (this.#opts.bundled ?? loadSnapshot)();
    this.#cache = await this.#readCache();
    this.#rebuild();
    this.#loaded = true;
  }

  /** Every model, optionally for one provider. Featured models first, then catalogue order. */
  list(provider?: string): ModelInfo[] {
    this.#assertLoaded();
    const all = [...this.#models.values()];
    return provider === undefined ? all : all.filter((m) => m.provider === provider);
  }

  get(ref: string): ModelInfo | undefined {
    this.#assertLoaded();
    return this.#models.get(ref);
  }

  /** When the cache was last refreshed, if ever. */
  get fetchedAt(): string | undefined {
    return this.#cache?.fetchedAt;
  }

  isStale(): boolean {
    const at = this.#cache?.fetchedAt;
    if (at === undefined) return true;
    return this.#now().getTime() - Date.parse(at) > (this.#opts.maxAgeMs ?? DAY_MS);
  }

  /**
   * Fetch every network source. Each one that fails keeps its previous cached value; nothing throws.
   * Concurrent calls share one refresh.
   */
  refresh(): Promise<RefreshResult> {
    this.#refreshing ??= this.#doRefresh().finally(() => {
      this.#refreshing = undefined;
    });
    return this.#refreshing;
  }

  /** Start a refresh if the cache is older than a day; never awaited, never throws. */
  refreshInBackground(): void {
    if (this.isStale()) void this.refresh();
  }

  async #doRefresh(): Promise<RefreshResult> {
    const doFetch = this.#opts.fetch ?? fetch;
    const getJson = async (url: string): Promise<unknown> => {
      const res = await doFetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    };
    const attempt = async <T>(source: Source, run: () => Promise<T[]>): Promise<T[] | undefined> => {
      try {
        const models = await run();
        if (models.length === 0 && source !== 'ollama') throw new Error('empty list');
        return models;
      } catch (err) {
        this.#opts.logger?.debug('catalogue refresh failed', { source, err: String(err) });
        return undefined;
      }
    };
    const ollamaRoot = (this.#opts.ollamaUrl ?? DEFAULT_OLLAMA_URL).replace(/\/v1\/?$/, '').replace(/\/$/, '');
    const [remote, openrouter, ollama] = await Promise.all([
      attempt('remote', async () => fromModelsDev(await getJson(this.#opts.remoteUrl ?? DEFAULT_REMOTE_CATALOGUE))),
      attempt('openrouter', async () =>
        fromOpenRouterModels(await getJson(this.#opts.openRouterUrl ?? OPENROUTER_MODELS_URL)),
      ),
      this.#opts.ollama === false
        ? Promise.resolve(undefined)
        : attempt('ollama', async () => fromOllamaTags(await getJson(`${ollamaRoot}/api/tags`))),
    ]);
    const prev = this.#cache;
    const next: CatalogCache = { v: 1, fetchedAt: this.#now().toISOString() };
    const r = remote ?? prev?.remote;
    const o = openrouter ?? prev?.openrouter;
    const l = ollama ?? prev?.ollama;
    if (r !== undefined) next.remote = r;
    if (o !== undefined) next.openrouter = o;
    if (l !== undefined) next.ollama = l;
    const result: RefreshResult = { remote: !!remote, openrouter: !!openrouter, ollama: !!ollama };
    // All sources failed: keep the old cache file untouched (including its timestamp → retried next start).
    if (result.remote || result.openrouter || result.ollama) {
      this.#cache = next;
      await this.#writeCache(next).catch((err: unknown) =>
        this.#opts.logger?.warn('cannot write model cache', { err: String(err) }),
      );
      if (this.#loaded) this.#rebuild();
    }
    return result;
  }

  #rebuild(): void {
    const merged = new Map<string, ModelInfo>();
    const layer = (models: readonly ModelInfo[] | undefined) => {
      for (const m of models ?? []) merged.set(m.ref, m);
    };
    layer(this.#bundled);
    layer(this.#cache?.remote);
    layer(this.#cache?.openrouter);
    layer(this.#cache?.ollama);
    for (const [provider, block] of Object.entries(this.#opts.providers ?? {})) {
      for (const [id, m] of Object.entries(block.models ?? {})) {
        const ref = `${provider}/${id}`;
        const existing = merged.get(ref);
        merged.set(ref, existing === undefined ? configModelInfo(provider, id, m) : applyConfig(existing, m));
      }
    }
    this.#models = merged;
  }

  async #readCache(): Promise<CatalogCache | undefined> {
    try {
      const parsed = JSON.parse(await readFile(this.#opts.cacheFile, 'utf8')) as CatalogCache;
      return parsed.v === 1 && typeof parsed.fetchedAt === 'string' ? parsed : undefined;
    } catch {
      return undefined; // missing or corrupt cache = no cache
    }
  }

  async #writeCache(cache: CatalogCache): Promise<void> {
    await mkdir(dirname(this.#opts.cacheFile), { recursive: true });
    const tmp = `${this.#opts.cacheFile}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(cache));
    await rename(tmp, this.#opts.cacheFile);
  }

  #now(): Date {
    return this.#opts.now?.() ?? new Date();
  }

  #assertLoaded(): void {
    if (!this.#loaded) throw new SamCodeError('INTERNAL', 'ModelCatalog.load() must be called before use.');
  }
}
