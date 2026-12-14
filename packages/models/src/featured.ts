/**
 * Models listed first in pickers: the prototype's tested presets (`OPENROUTER_PRESETS`,
 * `ANTHROPIC_PRESETS` in the prototype's `config.ts`, removed in Task 4.2) as provider-prefixed refs (Task 2.5).
 */
export const FEATURED_MODELS = [
  'openrouter/deepseek/deepseek-v4-flash',
  'openrouter/deepseek/deepseek-v4-pro',
  'openrouter/deepseek/deepseek-v3.2',
  'openrouter/z-ai/glm-5.3-flash',
  'openrouter/qwen/qwen3-coder-next',
  'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
  'openrouter/nvidia/nemotron-3.5-lightning:free',
  'openrouter/anthropic/claude-haiku-5.5',
  'openrouter/anthropic/claude-sonnet-5.5',
  'anthropic/claude-haiku-5-5',
  'anthropic/claude-sonnet-5-5',
  'anthropic/claude-opus-5-5',
] as const;
