/**
 * Reasoning controls ([S09] §7, `/think`). One SamCode effort maps to each provider's own option:
 * Anthropic thinking budget, OpenAI `reasoningEffort`, Gemini `thinkingBudget`, OpenRouter
 * `reasoning.effort`. Providers/models without a mapping get no option and one notice per session.
 */
import type { ModelInfo } from '../api/types.js';
import type { ReasoningEffort } from '../config/schema.js';

export type { ReasoningEffort };

export const THINKING_BUDGETS: Record<Exclude<ReasoningEffort, 'off'>, number> = {
  low: 4_000,
  medium: 16_000,
  high: 32_000,
};

export type ProviderOptions = Record<string, Record<string, unknown>>;

export interface ReasoningMapping {
  providerOptions: ProviderOptions;
  /** True when an effort was asked for but this provider/model has no way to apply it. */
  unsupported: boolean;
}

export function reasoningOptions(provider: string, effort: ReasoningEffort, model?: ModelInfo): ReasoningMapping {
  if (effort === 'off') return { providerOptions: {}, unsupported: false };
  if (model !== undefined && !model.capabilities.reasoning) return { providerOptions: {}, unsupported: true };
  const budget = THINKING_BUDGETS[effort];
  switch (provider) {
    case 'anthropic':
      return {
        providerOptions: { anthropic: { thinking: { type: 'enabled', budgetTokens: budget } } },
        unsupported: false,
      };
    case 'openai':
    case 'azure':
      return { providerOptions: { openai: { reasoningEffort: effort } }, unsupported: false };
    case 'google':
    case 'google-vertex':
      return {
        providerOptions: { google: { thinkingConfig: { thinkingBudget: budget, includeThoughts: true } } },
        unsupported: false,
      };
    case 'openrouter':
      return { providerOptions: { openrouter: { reasoning: { effort } } }, unsupported: false };
    default:
      return { providerOptions: {}, unsupported: true };
  }
}
