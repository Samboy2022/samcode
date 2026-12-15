/**
 * `Compactor` ([S05] §4, [S07] §5, [S04] S8.4, FR-6.4):
 * Keeps long sessions inside the model's context window:
 * 1. Tool-output pruning: replaces outputs of `read`/`grep`/`bash` older than the last 3 turns
 *    with `[output pruned — re-run if needed]`. If ≥ 20 % of tokens are freed (and not forced),
 *    skips full summarisation.
 * 2. Full summarisation via `smallModel` (fallback `session.model`): keeps the last
 *    `keepRecentTurns` (default 2) turns intact, writes a `compaction` message + JSONL record,
 *    while preserving original messages in the log for `/rewind`.
 */
import type { LanguageModel } from 'ai';
import { PRUNED_OUTPUT_PLACEHOLDER } from '../agent/history.js';
import type { Message, ModelInfo, ModelRef, TodoItem, ToolCallPart } from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import { recordSideUsage } from '../cost/side-usage.js';
import type { CostTracker } from '../cost/tracker.js';
import type { Session } from '../session/session.js';
import { newId } from '../util/id.js';
import { messagesAfterCompaction } from './builder.js';
import { contextUsageRatio, estimateMessagesTokens, estimateTextTokens } from './tokens.js';

export { PRUNED_OUTPUT_PLACEHOLDER };
export const DEFAULT_COMPACTION_THRESHOLD = 0.85;
export const DEFAULT_KEEP_RECENT_TURNS = 2;
export const PRUNE_KEEP_RECENT_TURNS = 3;
export const PRUNE_SUFFICIENT_SHARE = 0.2;
/** Inside one long turn, the latest steps whose tool outputs are never pruned. */
export const PRUNE_KEEP_RECENT_STEPS = 4;
const PRUNABLE_TOOLS = new Set(['read', 'grep', 'bash']);

export interface CompactorConfig {
  enabled?: boolean;
  /** Fraction of `context - maxOutput` that triggers auto-compaction (default 0.85). */
  threshold?: number;
  /** Recent user turns to keep intact (default 2). */
  keepRecentTurns?: number;
  /** Preferred small model for summarisation; falls back to `session.model`. */
  smallModel?: ModelRef;
}

export interface CompactorOptions {
  models: { getModel(ref: ModelRef): Promise<LanguageModel> };
  modelInfo?: (ref: ModelRef) => ModelInfo | undefined;
  bus?: EventBus;
  /** Records the summary call's usage (usage file + session totals, so budgets see it). */
  cost?: CostTracker;
  config?: CompactorConfig;
  now?: () => Date;
}

export interface CompactOptions {
  focus?: string;
  /** Force LLM summarisation even if pruning freed ≥ 20 % (e.g. manual `/compact` or overflow). */
  forceSummary?: boolean;
  signal?: AbortSignal;
}

export interface CompactResult {
  action: 'none' | 'pruned' | 'summarised';
  tokensBefore: number;
  tokensAfter: number;
  prunedCallIds: string[];
  summaryMessageId?: string;
  replacedMessageIds: string[];
}

/** Return the indices in `messages` where each user turn begins. */
export function turnStartIndices(messages: readonly Message[]): number[] {
  const starts: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === 'user') starts.push(i);
  }
  return starts;
}

/**
 * Mark prunable `read`/`grep`/`bash` tool outputs older than `keepRecentTurns` (default 3)
 * as pruned on `session.prunedCallIds`. Returns the newly pruned call IDs.
 */
export function pruneOldToolOutputs(
  session: Session,
  activeMessages: readonly Message[],
  keepRecentTurns = PRUNE_KEEP_RECENT_TURNS,
): string[] {
  const starts = turnStartIndices(activeMessages);
  // Older turns are pruned whole; with too few turns (one long turn of many tool steps), older steps
  // of the current turn are pruned instead and the latest few steps are kept.
  let cutoff: number;
  if (starts.length > keepRecentTurns) {
    cutoff = starts[starts.length - keepRecentTurns] ?? 0;
  } else {
    const steps = activeMessages.flatMap((m, i) => (m.role === 'assistant' ? [i] : []));
    if (steps.length <= PRUNE_KEEP_RECENT_STEPS) return [];
    cutoff = steps[steps.length - PRUNE_KEEP_RECENT_STEPS] ?? 0;
  }
  const newlyPruned: string[] = [];

  for (let i = 0; i < cutoff; i++) {
    const m = activeMessages[i];
    if (m?.role !== 'assistant') continue;
    for (const p of m.parts) {
      if (p.type !== 'tool_call') continue;
      if (!PRUNABLE_TOOLS.has(p.tool)) continue;
      if (session.prunedCallIds.has(p.callId)) continue;
      const out = p.output ?? '';
      if (out.length <= PRUNED_OUTPUT_PLACEHOLDER.length) continue;
      session.prunedCallIds.add(p.callId);
      newlyPruned.push(p.callId);
    }
  }
  return newlyPruned;
}

/** Estimate tokens of active messages taking `prunedCallIds` into account. */
export function estimateActiveTokens(
  messages: readonly Message[],
  prunedCallIds: ReadonlySet<string>,
  family?: ModelInfo['family'],
): number {
  const adjusted = messages.map((m) => ({
    ...m,
    parts: m.parts.map((p) => {
      if (p.type === 'tool_call' && prunedCallIds.has(p.callId)) {
        return { ...p, output: PRUNED_OUTPUT_PLACEHOLDER, attachments: undefined };
      }
      return p;
    }),
  }));
  return estimateMessagesTokens(adjusted, family);
}

/** Build the compaction prompt sent to `smallModel` ([S07] §5, [S04] S8.4 AC2). */
export function buildCompactionPrompt(
  olderMessages: readonly Message[],
  todos: readonly TodoItem[],
  focus?: string,
): string {
  const lines: string[] = [
    'Summarise the conversation below into a concise, structured handoff so the coding agent can continue seamlessly without the older messages.',
    'Include every section below (write "None" if empty):',
    '1. **Goal**: what the user is trying to accomplish',
    '2. **Decisions**: architectural or design decisions agreed on',
    '3. **Files changed**: exact file paths and what was changed',
    '4. **Current state**: what works, what is in progress, what remains',
    '5. **Open todos**: current checklist items',
    '6. **Errors seen**: key errors encountered and how/whether they were resolved',
    '7. **User preferences**: constraints, conventions, or preferences the user stated',
  ];
  if (focus) lines.push(`\nSpecial focus requested by the user: ${focus}`);
  if (todos.length > 0) {
    lines.push('\nCurrent todo list:');
    for (const td of todos) lines.push(`- [${td.status}] ${td.content}`);
  }
  lines.push('\n--- Conversation to summarise ---');
  for (const m of olderMessages) {
    if (m.role === 'system_note') continue;
    lines.push(`\n[${m.role}]`);
    for (const p of m.parts) {
      if (p.type === 'text') lines.push(p.text);
      else if (p.type === 'compaction') lines.push(`[Prior summary]\n${p.summary}`);
      else if (p.type === 'tool_call') {
        const tp = p as ToolCallPart;
        const out = (tp.output ?? tp.error ?? '').slice(0, 600);
        lines.push(`Tool ${tp.tool}(${JSON.stringify(tp.input)}) → ${tp.state}: ${out}`);
      }
    }
  }
  return lines.join('\n');
}

export class Compactor {
  readonly #o: CompactorOptions;

  constructor(options: CompactorOptions) {
    this.#o = options;
  }

  /** Whether `usedTokens` has reached the configured compaction threshold for `modelRef`. */
  shouldCompact(usedTokens: number, modelRef: ModelRef): boolean {
    if (this.#o.config?.enabled === false) return false;
    const info = this.#o.modelInfo?.(modelRef);
    if (!info) return false;
    const threshold = this.#o.config?.threshold ?? DEFAULT_COMPACTION_THRESHOLD;
    return contextUsageRatio(usedTokens, info) >= threshold;
  }

  async compact(session: Session, options: CompactOptions = {}): Promise<CompactResult> {
    const emit = this.#o.bus ? this.#o.bus.emit.bind(this.#o.bus) : () => {};
    const sid = { sessionId: session.id };
    const info = this.#o.modelInfo?.(session.model);
    const active = messagesAfterCompaction(session.messages);
    const tokensBefore = estimateActiveTokens(active, session.prunedCallIds, info?.family);

    const started = () => emit('compaction.started', { ...(options.focus ? { focus: options.focus } : {}) }, sid);

    // Step 1: cheaper tool-output pruning first ([S07] §5)
    const prunedCallIds = pruneOldToolOutputs(session, active, PRUNE_KEEP_RECENT_TURNS);
    const tokensAfterPrune = estimateActiveTokens(active, session.prunedCallIds, info?.family);
    const freedShare = tokensBefore > 0 ? (tokensBefore - tokensAfterPrune) / tokensBefore : 0;

    if (!options.forceSummary && prunedCallIds.length > 0 && freedShare >= PRUNE_SUFFICIENT_SHARE) {
      started();
      emit(
        'compaction.completed',
        { summaryMessageId: '', replacedMessageIds: [], tokensBefore, tokensAfter: tokensAfterPrune },
        sid,
      );
      return {
        action: 'pruned',
        tokensBefore,
        tokensAfter: tokensAfterPrune,
        prunedCallIds,
        replacedMessageIds: [],
      };
    }

    // Step 2: full summarisation with smallModel (keeping last `keepRecentTurns` intact)
    const keepRecent = this.#o.config?.keepRecentTurns ?? DEFAULT_KEEP_RECENT_TURNS;
    const starts = turnStartIndices(active);
    const splitIdx = starts.length > keepRecent ? (starts[starts.length - keepRecent] ?? 0) : 0;
    const older = active.slice(0, splitIdx).filter((m) => m.role !== 'system_note');

    if (older.length === 0) {
      // Nothing to summarise: report only if pruning freed something, so callers can tell.
      if (prunedCallIds.length > 0) {
        started();
        emit(
          'compaction.completed',
          { summaryMessageId: '', replacedMessageIds: [], tokensBefore, tokensAfter: tokensAfterPrune },
          sid,
        );
      }
      return {
        action: prunedCallIds.length > 0 ? 'pruned' : 'none',
        tokensBefore,
        tokensAfter: tokensAfterPrune,
        prunedCallIds,
        replacedMessageIds: [],
      };
    }

    started();
    const summaryModelRef = this.#o.config?.smallModel ?? session.model;
    const model = await this.#o.models.getModel(summaryModelRef);
    const { streamText } = await import('ai');
    const prompt = buildCompactionPrompt(older, session.todos, options.focus);
    const res = streamText({
      model,
      prompt,
      ...(options.signal ? { abortSignal: options.signal } : {}),
      maxRetries: 0,
      onError: () => undefined,
    });
    const summary = (await res.text).trim() || 'Earlier conversation summarised.';

    const replacedMessageIds = older.map((m) => m.id);
    const summaryMessageId = newId('msg');

    const now = (this.#o.now?.() ?? new Date()).toISOString();

    session.recordCompaction({
      summaryMessageId,
      summary,
      replacedMessageIds,
      createdAt: now,
      agent: session.agent,
      model: summaryModelRef,
    });
    // After the summary message exists, so the usage attaches to it.
    await recordSideUsage({
      session,
      model: summaryModelRef,
      usage: res.totalUsage,
      ...(this.#o.cost ? { cost: this.#o.cost } : {}),
      messageId: summaryMessageId,
      kind: 'compaction',
    });
    session.sync();

    const keptAfter = messagesAfterCompaction(session.messages);
    const tokensAfter =
      estimateActiveTokens(keptAfter, session.prunedCallIds, info?.family) +
      (keptAfter.some((m) => m.id === summaryMessageId) ? 0 : estimateTextTokens(summary, info?.family));

    emit('compaction.completed', { summaryMessageId, replacedMessageIds, tokensBefore, tokensAfter }, sid);
    return {
      action: 'summarised',
      tokensBefore,
      tokensAfter,
      prunedCallIds,
      summaryMessageId,
      replacedMessageIds,
    };
  }
}
