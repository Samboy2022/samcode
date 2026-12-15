/**
 * Usage of model calls made outside agent steps (compaction summaries, auto-titles). They cost money
 * too, so they go to the usage file (daily budget, `/cost`) and to the session's totals (session
 * budget), like a step does ([S09] §8).
 */
import type { ModelRef, Usage } from '../api/types.js';
import type { Session } from '../session/session.js';
import { newId } from '../util/id.js';
import type { CostTracker } from './tracker.js';

interface SdkUsage {
  inputTokens?: number;
  outputTokens?: number;
  inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number };
  outputTokenDetails?: { reasoningTokens?: number };
}

export async function recordSideUsage(o: {
  session: Session;
  model: ModelRef;
  /** `totalUsage` of an AI SDK result; a rejected promise records nothing. */
  usage: PromiseLike<SdkUsage | undefined>;
  cost?: CostTracker;
  /** The message the usage belongs to, if any (e.g. the summary message). */
  messageId?: string;
  kind: 'compaction' | 'title';
}): Promise<void> {
  let u: SdkUsage | undefined;
  try {
    u = await o.usage;
  } catch {
    return;
  }
  let usage: Usage = {
    input: u?.inputTokens ?? 0,
    output: u?.outputTokens ?? 0,
    cacheRead: u?.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWrite: u?.inputTokenDetails?.cacheWriteTokens ?? 0,
    reasoning: u?.outputTokenDetails?.reasoningTokens ?? 0,
    costUsd: 0,
  };
  if (usage.input === 0 && usage.output === 0) return;
  if (o.cost) {
    const { priced: _priced, ...priced } = o.cost.record({
      sessionId: o.session.id,
      turnId: o.kind,
      model: o.model,
      usage,
    });
    usage = priced;
  }
  o.session.recordUsage(o.messageId ?? newId('msg'), usage);
}
