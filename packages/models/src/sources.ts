/**
 * Mappers from external catalogue formats to `CatalogModel` ([S09] §3 sources):
 * - `models.dev`-style JSON (bundled snapshot at release time, remote refresh daily)
 * - OpenRouter `GET /api/v1/models`
 * - Ollama `GET /api/tags`
 * Unknown or malformed entries are skipped, never thrown: a bad upstream row must not break the catalogue.
 */
import { type CatalogModel, guessFamily } from './types.js';

/** models.dev provider id → SamCode provider id ([S09] §2). Providers not listed are ignored. */
export const MODELS_DEV_PROVIDERS: Readonly<Record<string, string>> = {
  anthropic: 'anthropic',
  openai: 'openai',
  google: 'google',
  'google-vertex': 'google-vertex',
  openrouter: 'openrouter',
  groq: 'groq',
  deepseek: 'deepseek',
  mistral: 'mistral',
  xai: 'xai',
  azure: 'azure',
  'amazon-bedrock': 'amazon-bedrock',
  togetherai: 'together',
  'fireworks-ai': 'fireworks',
  cerebras: 'cerebras',
  lmstudio: 'lmstudio',
};

export const DEFAULT_CONTEXT = 128_000;
export const DEFAULT_MAX_OUTPUT = 8_192;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function costOf(input: number, output: number, cacheRead?: number, cacheWrite?: number): CatalogModel['cost'] {
  const cost: CatalogModel['cost'] = { input, output };
  if (cacheRead !== undefined) cost.cacheRead = cacheRead;
  if (cacheWrite !== undefined) cost.cacheWrite = cacheWrite;
  return cost;
}

export function fromModelsDev(api: unknown): CatalogModel[] {
  if (!isObj(api)) return [];
  const out: CatalogModel[] = [];
  for (const [sourceId, provider] of Object.entries(MODELS_DEV_PROVIDERS)) {
    const p = api[sourceId];
    if (!isObj(p) || !isObj(p.models)) continue;
    for (const [id, raw] of Object.entries(p.models)) {
      if (!isObj(raw)) continue;
      const limit = isObj(raw.limit) ? raw.limit : {};
      const inputs = list(isObj(raw.modalities) ? raw.modalities.input : undefined);
      const c = isObj(raw.cost) ? raw.cost : undefined;
      const input = num(c?.input);
      const output = num(c?.output);
      const known = input !== undefined && output !== undefined;
      const model: CatalogModel = {
        ref: `${provider}/${id}`,
        provider,
        id,
        name: str(raw.name) ?? id,
        family: guessFamily(str(raw.family), id),
        context: num(limit.context) ?? DEFAULT_CONTEXT,
        maxOutput: num(limit.output) ?? DEFAULT_MAX_OUTPUT,
        cost: known ? costOf(input, output, num(c?.cache_read), num(c?.cache_write)) : { input: 0, output: 0 },
        capabilities: {
          tools: raw.tool_call === true,
          vision: inputs.includes('image'),
          reasoning: raw.reasoning === true,
          promptCaching: num(c?.cache_read) !== undefined,
          pdf: inputs.includes('pdf'),
          webSearch: false,
        },
      };
      const release = str(raw.release_date);
      if (release !== undefined) model.releaseDate = release;
      if (raw.status === 'deprecated') model.deprecated = true;
      if (known && input === 0 && output === 0) model.free = true;
      out.push(model);
    }
  }
  return out;
}

/** OpenRouter prices are USD per token as strings; the catalogue uses USD per 1M tokens. */
function perMillion(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : num(v);
  return n === undefined || !Number.isFinite(n) || n < 0 ? undefined : Math.round(n * 1e6 * 1e6) / 1e6;
}

export function fromOpenRouterModels(json: unknown): CatalogModel[] {
  const data = isObj(json) && Array.isArray(json.data) ? json.data : [];
  const out: CatalogModel[] = [];
  for (const raw of data) {
    if (!isObj(raw)) continue;
    const id = str(raw.id);
    if (id === undefined) continue;
    const pricing = isObj(raw.pricing) ? raw.pricing : {};
    const input = perMillion(pricing.prompt);
    const output = perMillion(pricing.completion);
    const known = input !== undefined && output !== undefined;
    const arch = isObj(raw.architecture) ? raw.architecture : {};
    const inputs = list(arch.input_modalities);
    const params = list(raw.supported_parameters);
    const top = isObj(raw.top_provider) ? raw.top_provider : {};
    const cacheRead = perMillion(pricing.input_cache_read);
    const model: CatalogModel = {
      ref: `openrouter/${id}`,
      provider: 'openrouter',
      id,
      name: str(raw.name) ?? id,
      family: guessFamily(id),
      context: num(raw.context_length) ?? DEFAULT_CONTEXT,
      maxOutput: num(top.max_completion_tokens) ?? DEFAULT_MAX_OUTPUT,
      cost: known ? costOf(input, output, cacheRead, perMillion(pricing.input_cache_write)) : { input: 0, output: 0 },
      capabilities: {
        tools: params.includes('tools'),
        vision: inputs.includes('image'),
        reasoning: params.includes('reasoning') || params.includes('include_reasoning'),
        promptCaching: cacheRead !== undefined,
        pdf: inputs.includes('file'),
        webSearch: pricing.web_search !== undefined,
      },
    };
    if (known && input === 0 && output === 0) model.free = true;
    out.push(model);
  }
  return out;
}

/** Ollama only reports names; context and capabilities are unknown, tools assumed (local, no cost). */
export function fromOllamaTags(json: unknown): CatalogModel[] {
  const models = isObj(json) && Array.isArray(json.models) ? json.models : [];
  const out: CatalogModel[] = [];
  for (const raw of models) {
    if (!isObj(raw)) continue;
    const id = str(raw.name) ?? str(raw.model);
    if (id === undefined) continue;
    const details = isObj(raw.details) ? raw.details : {};
    out.push({
      ref: `ollama/${id}`,
      provider: 'ollama',
      id,
      name: id,
      family: guessFamily(str(details.family), id),
      context: DEFAULT_CONTEXT,
      maxOutput: DEFAULT_MAX_OUTPUT,
      cost: { input: 0, output: 0 },
      capabilities: {
        tools: true,
        vision: false,
        reasoning: false,
        promptCaching: false,
        pdf: false,
        webSearch: false,
      },
      free: true,
    });
  }
  return out;
}
