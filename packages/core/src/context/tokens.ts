/**
 * Token estimation and context meter ([S07] §9, [S04] S8.5, FR-6.3):
 * - OpenAI-family (`gpt`) uses a fast cl100k/o200k-compatible pre-tokenizer heuristic.
 * - Other families use `chars / 3.6`.
 * - Per-model running correction factor calibrated from provider-reported usage so pre-flight
 *   estimates stay within ±10 % of actual token counts.
 * - Effective context window = `context - maxOutput` ([S07] §5, Task 5.4).
 */
import type { Message, ModelInfo, ModelRef, Part } from '../api/types.js';

const DEFAULT_CHARS_PER_TOKEN = 3.6;
const MIN_FACTOR = 0.4;
const MAX_FACTOR = 2.5;
const EMA_ALPHA = 0.5;
const IMAGE_TOKENS_ESTIMATE = 1_000;
const PER_MESSAGE_OVERHEAD = 4;

/**
 * Fast cl100k/o200k-compatible token count approximation for OpenAI-family models without
 * shipping multi-megabyte BPE tables in the CLI bundle.
 */
export function estimateOpenAiTokens(text: string): number {
  if (!text) return 0;
  // Approximate BPE pre-tokenization: contractions, words, 1–3 digit numbers, punctuation, whitespace.
  const pieces = text.match(/'(?:s|t|re|ve|m|ll|d)|[A-Za-z]+|[0-9]{1,3}|[^\sA-Za-z0-9]+|\s+/g);
  if (!pieces) return Math.ceil(text.length / 4);
  let count = 0;
  for (const p of pieces) {
    if (p.length <= 4) {
      count += 1;
    } else if (/^\s+$/.test(p)) {
      count += Math.ceil(p.length / 4);
    } else {
      // Longer identifiers / words split roughly every 4–5 chars in cl100k_base/o200k_base
      count += Math.ceil(p.length / 4.2);
    }
  }
  return count;
}

/** Raw (uncalibrated) token estimate for plain text. */
export function estimateTextTokens(text: string, family?: ModelInfo['family']): number {
  if (!text) return 0;
  if (family === 'gpt') return estimateOpenAiTokens(text);
  return Math.ceil(text.length / DEFAULT_CHARS_PER_TOKEN);
}

/** Estimate tokens for a single message part. */
export function estimatePartTokens(part: Part, family?: ModelInfo['family']): number {
  switch (part.type) {
    case 'text':
      return estimateTextTokens(part.text, family);
    case 'reasoning':
      return estimateTextTokens(part.text, family);
    case 'image':
      return IMAGE_TOKENS_ESTIMATE;
    case 'file':
      return estimateTextTokens(part.path, family) + 10;
    case 'compaction':
      return estimateTextTokens(part.summary, family) + 16;
    case 'tool_call': {
      const inputStr = typeof part.input === 'string' ? part.input : JSON.stringify(part.input ?? {});
      const outStr = part.output ?? part.error ?? '';
      const imgTokens = (part.attachments?.length ?? 0) * IMAGE_TOKENS_ESTIMATE;
      return (
        estimateTextTokens(part.tool, family) +
        estimateTextTokens(inputStr, family) +
        estimateTextTokens(outStr, family) +
        imgTokens +
        12
      );
    }
    case 'step_start':
    case 'step_finish':
      return 0;
  }
}

/** Estimate tokens for a list of session messages (ignoring `system_note`). */
export function estimateMessagesTokens(messages: readonly Message[], family?: ModelInfo['family']): number {
  let total = 0;
  for (const m of messages) {
    if (m.role === 'system_note') continue;
    total += PER_MESSAGE_OVERHEAD;
    for (const p of m.parts) total += estimatePartTokens(p, family);
  }
  return total;
}

/** Effective usable context window = `window - maxOutput` ([S07] §5, Task 5.4). */
export function effectiveContextWindow(modelInfo: Pick<ModelInfo, 'context' | 'maxOutput'>): number {
  const usable = modelInfo.context - modelInfo.maxOutput;
  return usable > 0 ? usable : modelInfo.context;
}

/** Context usage fraction `used / (window - maxOutput)` (clamped to `>= 0`). */
export function contextUsageRatio(usedTokens: number, modelInfo: Pick<ModelInfo, 'context' | 'maxOutput'>): number {
  const usable = effectiveContextWindow(modelInfo);
  if (usable <= 0) return 0;
  return Math.max(0, usedTokens / usable);
}

/** Per-model calibrated token estimator ([S07] §9). */
export class TokenEstimator {
  readonly #factors = new Map<ModelRef, number>();

  /** Current correction factor for `modelRef` (defaults to `1.0`). */
  factor(modelRef: ModelRef): number {
    return this.#factors.get(modelRef) ?? 1;
  }

  /** Calibrate the running correction factor from a step's estimated vs provider-reported input tokens. */
  calibrate(modelRef: ModelRef, estimatedRaw: number, reportedActual: number): number {
    if (estimatedRaw <= 0 || reportedActual <= 0) return this.factor(modelRef);
    const ratio = Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, reportedActual / estimatedRaw));
    const prev = this.#factors.get(modelRef);
    const next = prev === undefined ? ratio : prev * (1 - EMA_ALPHA) + ratio * EMA_ALPHA;
    this.#factors.set(modelRef, next);
    return next;
  }

  /** Calibrated estimate for system instructions + messages. */
  estimatePrompt(
    modelRef: ModelRef,
    input: { systemText: string; messages: readonly Message[]; family?: ModelInfo['family'] },
  ): { raw: number; calibrated: number } {
    const raw =
      estimateTextTokens(input.systemText, input.family) + estimateMessagesTokens(input.messages, input.family);
    const calibrated = Math.ceil(raw * this.factor(modelRef));
    return { raw, calibrated };
  }
}
