/**
 * Catalogue entry. Structurally identical to `ModelInfo` in [S09] §3 / `@samcode-code/core`; this
 * package is a leaf library and must not import core, so core checks the two stay assignable.
 */
export interface CatalogModel {
  ref: `${string}/${string}`;
  provider: string;
  id: string;
  name: string;
  family: 'claude' | 'gpt' | 'gemini' | 'llama' | 'qwen' | 'deepseek' | 'other';
  context: number;
  maxOutput: number;
  /** USD per 1M tokens. */
  cost: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
  capabilities: {
    tools: boolean;
    vision: boolean;
    reasoning: boolean;
    promptCaching: boolean;
    pdf: boolean;
    webSearch: boolean;
  };
  preferredEditFormat?: 'replace' | 'patch';
  releaseDate?: string;
  deprecated?: boolean;
  free?: boolean;
}

export type ModelFamily = CatalogModel['family'];

export function guessFamily(...hints: (string | undefined)[]): ModelFamily {
  const text = hints.filter(Boolean).join(' ').toLowerCase();
  if (text.includes('claude')) return 'claude';
  if (text.includes('gemini')) return 'gemini';
  if (/\bgpt|(^|[/\s])o\d/.test(text)) return 'gpt';
  if (text.includes('llama')) return 'llama';
  if (text.includes('qwen')) return 'qwen';
  if (text.includes('deepseek')) return 'deepseek';
  return 'other';
}
