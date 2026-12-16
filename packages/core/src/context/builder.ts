/**
 * `ContextBuilder` ([S05] §4, [S07] §3, [S04] S8.1): assembles the system prompt and conversation
 * history in cache-friendly order (stable prefix first, volatile suffix last).
 *
 * Order ([S07] §3):
 *   1. Core identity & rules (per agent)
 *   2. Model-family adjustments (`anthropic` | `openai` | `google` | `generic`)
 *   3. Tool usage guide (+ `<tool_output>` prompt-injection reminder, [S16] T2)
 *   4. Rules files (AGENTS.md etc.), then the project overview (stack, commands, README start;
 *      built once)  <-- Anthropic cacheControl breakpoint
 *   5. Environment (OS, shell, cwd, git, date, 2-level file tree)
 *   6. Skills index (names + descriptions)
 *   7. History (messages after the last compaction) <-- Anthropic cacheControl breakpoint on last user message
 */
import type { ModelMessage, SystemModelMessage } from 'ai';
import { promptForAgent, promptForFamily, TOOL_USAGE_GUIDE } from '../agent/prompts/index.js';
import type { Message, ModelInfo, ModelRef } from '../api/types.js';
import { convertToModelMessages } from '../provider/convert.js';
import { parseModelRef } from '../provider/model-ref.js';
import type { ShellConfig } from '../tool/bash/shell.js';
import { buildEnvironmentBlock } from './environment.js';
import { buildProjectOverview } from './project-overview.js';

export interface SkillIndexEntry {
  name: string;
  description: string;
}

export interface ContextBuilderOptions {
  cwd: string;
  platform?: NodeJS.Platform;
  env?: Readonly<Record<string, string | undefined>>;
  shell?: ShellConfig;
  ignore?: readonly string[];
  now?: () => Date;
  /** `false` leaves the project overview out (tests that snapshot the prompt). */
  projectOverview?: boolean;
  /** Custom system prompt override (e.g. from custom agents or tests). */
  customIdentity?: string;
}

export interface BuildContextInput {
  agent: string;
  modelRef: ModelRef;
  modelInfo?: ModelInfo;
  messages: readonly Message[];
  /** Formatted rules text from `RulesLoader` (Task 5.2). */
  rulesText?: string;
  /** Skills index entries (Task 6.6). */
  skills?: readonly SkillIndexEntry[];
  /** Optional custom message converter (Task 5.6 `provider/convert.ts`). */
  convertMessages?: (messages: readonly Message[], modelInfo?: ModelInfo, modelRef?: ModelRef) => ModelMessage[];
  /** Tool call IDs whose outputs were pruned by `Compactor`. */
  prunedCallIds?: ReadonlySet<string>;
  /** Custom identity prompt override for custom agents (Task 6.2). */
  customIdentity?: string;
  /**
   * The environment block (git status, tree, date) is built once per turn: steps of the same turn
   * reuse it, so file edits do not change the cached prompt prefix mid-turn or re-run git each step.
   */
  turnId?: string;
  signal?: AbortSignal;
}

export interface ContextSections {
  identity: string;
  family: string;
  toolGuide: string;
  rules: string;
  /** Languages, frameworks, commands and README start ([S07] §3); built once per builder. */
  overview: string;
  environment: string;
  skills: string;
}

export interface BuiltContext {
  instructions: SystemModelMessage[];
  messages: ModelMessage[];
  sections: ContextSections;
  anthropicCaching: boolean;
}

const ANTHROPIC_CACHE_OPTIONS = { anthropic: { cacheControl: { type: 'ephemeral' } } } as const;

/** Whether to attach Anthropic `cacheControl` breakpoints ([S07] §3). */
export function usesAnthropicCaching(modelRef: ModelRef, modelInfo?: ModelInfo): boolean {
  if (modelInfo?.capabilities.promptCaching === false) return false;
  const provider = parseModelRef(modelRef)?.provider;
  if (provider === 'anthropic') return true;
  if (provider === 'openrouter' && modelInfo?.family === 'claude') return true;
  return false;
}

/**
 * The messages the model sees ([S07] §3 item 7, §5). Every message replaced by any compaction is
 * left out (a later compaction's list may not repeat an earlier one's), and summaries come first:
 * each summarises history older than every message still kept. Originals stay in
 * `session.messages` for `/rewind`.
 */
export function messagesAfterCompaction(messages: readonly Message[]): Message[] {
  const replaced = new Set<string>();
  for (const m of messages) {
    for (const p of m.parts) if (p.type === 'compaction') for (const id of p.replacedMessageIds) replaced.add(id);
  }
  if (replaced.size === 0 && !messages.some(isSummary)) return [...messages];
  const kept = messages.filter((m) => !replaced.has(m.id));
  return [...kept.filter(isSummary), ...kept.filter((m) => !isSummary(m))];
}

function isSummary(m: Message): boolean {
  return m.parts.some((p) => p.type === 'compaction');
}

function formatSkillsIndex(skills: readonly SkillIndexEntry[] | undefined): string {
  if (!skills || skills.length === 0) return '';
  return ['## Available Skills', ...skills.map((s) => `- **${s.name}**: ${s.description}`)].join('\n');
}

export class ContextBuilder {
  readonly #o: ContextBuilderOptions;
  #env: { turnId: string; text: string } | undefined;
  #overview: Promise<string> | undefined;

  constructor(options: ContextBuilderOptions) {
    this.#o = options;
  }

  async build(input: BuildContextInput): Promise<BuiltContext> {
    const identity = input.customIdentity ?? this.#o.customIdentity ?? promptForAgent(input.agent);
    const family = promptForFamily(input.modelInfo?.family);
    const toolGuide = TOOL_USAGE_GUIDE;
    const rules = input.rulesText?.trim() ?? '';
    const environment =
      input.turnId !== undefined && this.#env?.turnId === input.turnId
        ? this.#env.text
        : await this.#environment(input);
    if (input.turnId !== undefined) this.#env = { turnId: input.turnId, text: environment };
    const skills = formatSkillsIndex(input.skills);

    // Stable for the session: computed once, kept in the cached prefix.
    this.#overview ??= buildProjectOverview(this.#o.cwd, this.#o.ignore ? { ignore: this.#o.ignore } : {}).catch(
      () => '',
    );
    const overview = this.#o.projectOverview === false ? '' : await this.#overview;
    const sections: ContextSections = { identity, family, toolGuide, rules, overview, environment, skills };
    return this.#assemble(input, sections);
  }

  #environment(input: BuildContextInput): Promise<string> {
    return buildEnvironmentBlock({
      cwd: this.#o.cwd,
      ...(this.#o.platform ? { platform: this.#o.platform } : {}),
      ...(this.#o.env ? { env: this.#o.env } : {}),
      ...(this.#o.shell ? { shell: this.#o.shell } : {}),
      ...(this.#o.ignore ? { ignore: this.#o.ignore } : {}),
      ...(this.#o.now ? { now: this.#o.now() } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  }

  #assemble(input: BuildContextInput, sections: ContextSections): BuiltContext {
    const { identity, family, toolGuide, rules, overview, environment, skills } = sections;
    const anthropicCaching = usesAnthropicCaching(input.modelRef, input.modelInfo);

    const stableContent = [identity, family, toolGuide, rules, overview].filter(Boolean).join('\n\n');
    const volatileContent = [environment, skills].filter(Boolean).join('\n\n');

    const instructions: SystemModelMessage[] = [];
    if (stableContent) {
      instructions.push({
        role: 'system',
        content: stableContent,
        ...(anthropicCaching ? { providerOptions: ANTHROPIC_CACHE_OPTIONS } : {}),
      });
    }
    if (volatileContent) {
      instructions.push({
        role: 'system',
        content: volatileContent,
      });
    }

    const activeHistory = messagesAfterCompaction(input.messages);
    const rawMessages = input.convertMessages
      ? input.convertMessages(activeHistory, input.modelInfo, input.modelRef)
      : convertToModelMessages(activeHistory, {
          targetRef: input.modelRef,
          ...(input.modelInfo ? { targetInfo: input.modelInfo } : {}),
          ...(input.prunedCallIds ? { prunedCallIds: input.prunedCallIds } : {}),
        });

    const messages = anthropicCaching ? applyLastUserCacheBreakpoint(rawMessages) : rawMessages;
    return { instructions, messages, sections, anthropicCaching };
  }
}

/** Attach Anthropic `cacheControl` to the last user message ([S07] §3). */
function applyLastUserCacheBreakpoint(messages: ModelMessage[]): ModelMessage[] {
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    const msg = out[i];
    if (msg?.role === 'user') {
      out[i] = { ...msg, providerOptions: { ...msg.providerOptions, ...ANTHROPIC_CACHE_OPTIONS } };
      break;
    }
  }
  return out;
}
