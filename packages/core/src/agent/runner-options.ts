/** `AgentRunner` options and turn result ([S07] §1). Split from runner.ts to keep files small. */
import type { LanguageModel } from 'ai';
import type { ModelInfo, ModelRef, PermissionAnswer, Usage } from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import type { CheckpointStore } from '../checkpoint/store.js';
import type { ContextBuilder } from '../context/builder.js';
import type { Compactor } from '../context/compactor.js';
import type { RulesLoader } from '../context/rules.js';
import type { TokenEstimator } from '../context/tokens.js';
import type { BudgetGuard } from '../cost/budget.js';
import type { CostTracker } from '../cost/tracker.js';
import type { HookRunner } from '../hooks/runner.js';
import type { PermissionEngine } from '../permission/engine.js';
import type { ReasoningEffort } from '../provider/reasoning.js';
import type { RetryOptions } from '../provider/retry.js';
import type { Session } from '../session/session.js';
import type { SkillRegistry } from '../skills/index.js';
import type { ShellConfig } from '../tool/bash/shell.js';
import type { ToolRegistry } from '../tool/registry.js';
import type { SamCodeError } from '../util/errors.js';
import type { QuestionRequest } from './question-broker.js';
import type { AgentRegistry } from './registry.js';

export const DEFAULT_MAX_STEPS = 100;

export interface AgentRunnerOptions {
  models: { getModel(ref: ModelRef): Promise<LanguageModel> };
  permissions: PermissionEngine;
  cwd: string;
  tools?: ToolRegistry;
  bus?: EventBus;
  modelInfo?: (ref: ModelRef) => ModelInfo | undefined;
  maxSteps?: number;
  fallbackModels?: readonly ModelRef[];
  reasoning?: ReasoningEffort;
  instructions?: string;
  retry?: Pick<RetryOptions, 'retries' | 'baseDelayMs' | 'sleep' | 'random'>;
  /**
   * Compaction hook (Task 5.5): called once when the model reports the context is too long. Resolve
   * `false` when nothing was freed, so the request is not retried unchanged.
   */
  onContextOverflow?: (session: Session) => Promise<unknown>;
  askPermission?: (req: {
    requestId: string;
    callId: string;
    tool: string;
    input: unknown;
    suggestedPattern?: string;
  }) => Promise<PermissionAnswer>;
  /** Drop a pending ask whose turn was interrupted (the broker's `cancel`). */
  cancelAsk?: (requestId: string) => void;
  askUser?: (q: QuestionRequest) => Promise<string | string[]>;
  cancelQuestion?: (requestId: string) => void;
  truncateDir?: string;
  now?: () => Date;
  /** Prices each step and records it in the usage file ([S09] §8). */
  cost?: CostTracker;
  /** Snapshots before file-changing tools and bash ([S08] §4, Task 3.9). */
  checkpoints?: CheckpointStore;
  /** `budget.session` / `budget.daily` ([S09] §8, Task 3.11). */
  budget?: BudgetGuard;
  /** Assembles system prompts, rules, environment and history ([S07] §3, Task 5.1). */
  contextBuilder?: ContextBuilder;
  /** The bash tool's shell and the config `ignore` list, so the environment block matches them. */
  shell?: ShellConfig;
  ignore?: readonly string[];
  /** Rules text injected into the system prompt (Task 5.2). */
  rulesText?: string;
  /** Loads global/project/nested rules files ([S07] §4, Task 5.2). */
  rulesLoader?: RulesLoader;
  /** Optional custom fetch for `@https://…` mentions (Task 5.3). */
  fetch?: typeof globalThis.fetch;
  /** Per-model calibrated token estimator ([S07] §9, Task 5.4). */
  tokens?: TokenEstimator;
  /** Auto-compaction and overflow recovery ([S07] §5, Task 5.5). */
  compactor?: Compactor;
  /** Small model for auto-titles and summaries ([S13] §2). */
  smallModel?: ModelRef;
  /** Enable async auto-title generation after the first assistant reply (default false in raw runner, true in CLI). */
  autoTitle?: boolean;
  /** Built-in + custom agents ([S07] §2, Task 6.1). */
  agents?: AgentRegistry;
  /** Lifecycle shell hooks ([S12] §4, Task 6.5). */
  hooks?: HookRunner;
  /** Discovered SKILL.md skills ([S12] §5, Task 6.6). */
  skills?: SkillRegistry;
}

export interface TurnResult {
  turnId: string;
  state: 'done' | 'interrupted' | 'error' | 'budget_exceeded';
  usage: Usage;
  steps: number;
  /** Set when the turn stopped at a limit rather than because the model finished. */
  limit?: 'max_steps' | 'repetition' | 'budget';
  error?: SamCodeError;
}
