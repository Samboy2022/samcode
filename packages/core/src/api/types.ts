/**
 * Core data model ([S05] §5) and the support types `CoreAPI` ([S05] §4) refers to.
 *
 * The first block is copied from [S05] §5 verbatim: do not rename or reshape it without changing the spec.
 * The second block ("support types") is not defined in the specs; it is the smallest shape the
 * owning tasks need and is filled in by them (Decisions log D17).
 */

// ── [S05] §5 — canonical ────────────────────────────────────────────────────────────────

/** `provider/model-id`, e.g. `anthropic/claude-sonnet-5-5`, `openrouter/deepseek/deepseek-chat`. */
export type ModelRef = `${string}/${string}`;

export type SessionStatus = 'active' | 'idle' | 'archived';

export interface SessionInfo {
  id: string;
  title: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  agent: string;
  model: ModelRef;
  status: SessionStatus;
  cost: CostTotals;
  parentId?: string;
}

export type MessageRole = 'user' | 'assistant' | 'system_note';

export interface Message {
  id: string;
  sessionId: string;
  role: MessageRole;
  createdAt: string;
  agent: string;
  model?: ModelRef;
  parts: Part[];
  usage?: Usage;
  finish?: FinishReason;
}

export type ToolCallState =
  | 'requested'
  | 'asking'
  | 'allowed'
  | 'denied'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface TextPart {
  type: 'text';
  text: string;
  /** Added by `@mention` expansion (file, folder or URL contents): sent to the model, not shown as the user's words. */
  mention?: true;
}
export interface ReasoningPart {
  type: 'reasoning';
  text: string;
  redacted?: boolean;
  providerMeta?: unknown;
}
/** An `@mention`ed file. `range` is a 1-based inclusive line range. */
export interface FilePart {
  type: 'file';
  path: string;
  mime: string;
  range?: [number, number];
}
export interface ImagePart {
  type: 'image';
  data: string;
  mime: string;
}
export interface ToolCallPart {
  type: 'tool_call';
  callId: string;
  tool: string;
  input: unknown;
  state: ToolCallState;
  output?: string;
  error?: string;
  meta?: { diff?: string; exitCode?: number; truncatedPath?: string };
  /** Images a tool returned (e.g. `read` of a .png), sent to vision models. */
  attachments?: ImagePart[];
  startedAt?: string;
  endedAt?: string;
  checkpointId?: string;
}
export interface CompactionPart {
  type: 'compaction';
  summary: string;
  replacedMessageIds: string[];
}
export interface StepPart {
  type: 'step_start' | 'step_finish';
  usage?: Usage;
}

export type Part = TextPart | ReasoningPart | FilePart | ImagePart | ToolCallPart | CompactionPart | StepPart;

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  costUsd: number;
}

/** [S05] §7.1 / [S02] §4. `done`, `interrupted`, `error` and `budget_exceeded` are end states that return to `idle`. */
export type TurnState =
  | 'idle'
  | 'streaming'
  | 'tool_pending_permission'
  | 'tool_running'
  | 'done'
  | 'interrupted'
  | 'error'
  | 'budget_exceeded';

/** [S05] §7.3 / [S02] §4. */
export type McpServerState = 'disabled' | 'connecting' | 'connected' | 'needs_auth' | 'failed';

// ── Support types (not in the specs; D17) ─────────────────────────────────────────────

/** Running totals for a session (same counters as `Usage`). Filled by `CostTracker` (Task 2.9). */
export interface CostTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  costUsd: number;
}

/** Why a model step ended. Mirrors the AI SDK finish reasons. */
export type FinishReason = 'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'interrupted' | 'other';

export interface SessionDetail extends SessionInfo {
  messages: Message[];
  turnState: TurnState;
}

/** What the user sends to `prompt()` ([S14] §2 `POST /sessions/:id/prompt` body). */
export interface UserInput {
  parts: (TextPart | FilePart | ImagePart)[];
  agent?: string;
  model?: ModelRef;
  /**
   * While the session runs a turn, queue this message for the turn's next step boundary (FR-2.9)
   * instead of failing with `TURN_IN_PROGRESS`. Ignored when the session is idle.
   */
  queue?: boolean;
  /** Reasoning effort from this message on (`/think`, [S09] §7); kept for the session's later turns. */
  reasoning?: 'off' | 'low' | 'medium' | 'high';
}

/** Returned by `prompt()` once the turn has started ([S14] §2 `202 { turnId }`); progress arrives as events. */
export interface TurnHandle {
  sessionId: string;
  turnId: string;
}

/**
 * Answer to a `permission.asked` event ([S14] §2 `POST /permissions/:requestId`).
 * Maps the five dialog answers of [S02] FR-4.3 / [S08] §3.2: `once`, `session` (+ pattern),
 * `project` (+ pattern), `deny`, and deny with feedback (`deny` + `feedback`).
 */
export interface PermissionAnswer {
  answer: 'once' | 'session' | 'project' | 'deny';
  pattern?: string;
  feedback?: string;
}

export interface ProviderInfo {
  id: string;
  name: string;
  configured: boolean;
}

export type ModelFamily = 'claude' | 'gpt' | 'gemini' | 'llama' | 'qwen' | 'deepseek' | 'other';

/** [S09] §3. */
export interface ModelInfo {
  ref: ModelRef;
  provider: string;
  id: string;
  name: string;
  family: ModelFamily;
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

/** [S07] §2 agent `mode`. */
export type AgentMode = 'primary' | 'subagent' | 'all';

export interface AgentInfo {
  name: string;
  description: string;
  mode: AgentMode;
  model?: ModelRef;
}

export interface CommandInfo {
  name: string;
  description: string;
  source?: 'builtin' | 'user' | 'project';
  argumentHint?: string;
}

/**
 * The merged config of every layer ([S10] §1): `ConfigService.get()`, typed `SamCodeConfig`. Kept as
 * a plain record here because api/types cannot import config/schema (import cycle).
 */
export type ResolvedConfig = Record<string, unknown>;

/** The writable config layers ([S10] §1 layers 4–6). */
export type ConfigScope = 'user' | 'project' | 'local';

/** [S07] §8. */
export interface TodoItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface McpServerStatus {
  name: string;
  state: McpServerState;
  tools?: number;
  error?: string;
}
