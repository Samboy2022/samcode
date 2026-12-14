/**
 * Turns the config `provider` block ([S09] §2.1) into what the registry and catalogue need:
 * custom OpenAI-compatible providers, overrides for built-ins, config API keys, and `ModelInfo`
 * entries for declared models (with their prices).
 */
import type { ModelFamily, ModelInfo, ModelRef } from '../api/types.js';
import type { ProviderConfig, ProviderModelConfig, SamCodeConfig } from '../config/schema.js';
import { SamCodeError } from '../util/errors.js';
import { BUILT_IN_PROVIDERS, type ProviderSettings, SAMCODE_PROVIDER_ID } from './providers.js';
import type { CustomProviderSpec } from './registry.js';

/** Defaults for a model declared in config without these fields. */
export const CONFIG_MODEL_DEFAULTS = { context: 128_000, maxOutput: 8_192 } as const;

export interface ResolvedProviderConfig {
  custom: CustomProviderSpec[];
  overrides: Record<string, Omit<ProviderSettings, 'apiKey'>>;
  /** `apiKey` from config for built-in providers (third in the resolution order, [S09] §4). */
  apiKeys: Record<string, string>;
  /** Models declared in config, as catalogue entries. */
  models: ModelInfo[];
}

export function guessFamily(id: string): ModelFamily {
  const lower = id.toLowerCase();
  if (lower.includes('claude')) return 'claude';
  if (lower.includes('gemini')) return 'gemini';
  if (/\bgpt|\bo\d/.test(lower)) return 'gpt';
  if (lower.includes('llama')) return 'llama';
  if (lower.includes('qwen')) return 'qwen';
  if (lower.includes('deepseek')) return 'deepseek';
  return 'other';
}

export function configModelInfo(provider: string, id: string, m: ProviderModelConfig): ModelInfo {
  const cost: ModelInfo['cost'] = { input: m.cost?.input ?? 0, output: m.cost?.output ?? 0 };
  if (m.cost?.cacheRead !== undefined) cost.cacheRead = m.cost.cacheRead;
  if (m.cost?.cacheWrite !== undefined) cost.cacheWrite = m.cost.cacheWrite;
  const info: ModelInfo = {
    ref: `${provider}/${id}` as ModelRef,
    provider,
    id,
    name: m.name ?? id,
    family: guessFamily(id),
    context: m.context ?? CONFIG_MODEL_DEFAULTS.context,
    maxOutput: m.maxOutput ?? CONFIG_MODEL_DEFAULTS.maxOutput,
    cost,
    capabilities: {
      tools: m.tools ?? true,
      vision: m.vision ?? false,
      reasoning: m.reasoning ?? false,
      promptCaching: false,
      pdf: false,
      webSearch: false,
    },
  };
  return info;
}

/**
 * True when the catalogue has no real price for the model: both prices are 0 and it is not marked
 * `free` (a config model declared without `cost`, or an unpriced catalogue entry). Shown as `—` ([S09] §8).
 */
export function isPriceUnknown(model: Pick<ModelInfo, 'cost' | 'free'>): boolean {
  return model.cost.input === 0 && model.cost.output === 0 && model.free !== true;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}

export function resolveProviderConfig(config: SamCodeConfig): ResolvedProviderConfig {
  const out: ResolvedProviderConfig = { custom: [], overrides: {}, apiKeys: {}, models: [] };
  const builtIn = new Set(BUILT_IN_PROVIDERS.map((p) => p.id));
  for (const [id, p] of Object.entries(config.provider ?? {}) as [string, ProviderConfig][]) {
    if (id === SAMCODE_PROVIDER_ID) {
      throw new SamCodeError('CONFIG_INVALID', 'provider.samcode: the id "samcode" is reserved for SamCode Cloud.');
    }
    const apiKey = nonEmpty(p.apiKey);
    if (p.type === 'openai-compatible') {
      const spec: CustomProviderSpec = { id, name: p.name ?? id, baseURL: p.baseURL as string };
      if (apiKey !== undefined) spec.apiKey = apiKey;
      if (p.headers !== undefined) spec.headers = p.headers;
      out.custom.push(spec);
    } else if (builtIn.has(id)) {
      const o: Omit<ProviderSettings, 'apiKey'> = {};
      if (p.baseURL !== undefined) o.baseURL = p.baseURL;
      if (p.headers !== undefined) o.headers = p.headers;
      if (Object.keys(o).length > 0) out.overrides[id] = o;
      if (apiKey !== undefined) out.apiKeys[id] = apiKey;
    } else {
      throw new SamCodeError(
        'CONFIG_INVALID',
        `provider.${id}: unknown provider. Add "type": "openai-compatible" and a "baseURL" to define a custom one.`,
      );
    }
    for (const [modelId, m] of Object.entries(p.models ?? {})) out.models.push(configModelInfo(id, modelId, m));
  }
  return out;
}
