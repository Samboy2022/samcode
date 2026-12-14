import type { ModelRef } from '../api/types.js';

/** Split `provider/model-id` at the first `/` (model ids may contain more slashes: `openrouter/deepseek/deepseek-chat`). */
export function parseModelRef(ref: string): { provider: string; modelId: string } | undefined {
  const slash = ref.indexOf('/');
  if (slash <= 0 || slash === ref.length - 1) return undefined;
  return { provider: ref.slice(0, slash), modelId: ref.slice(slash + 1) };
}

export function isModelRef(value: string): value is ModelRef {
  return parseModelRef(value) !== undefined;
}
