/**
 * `SamCodeEvent` ([S05] §6): every event name from the spec, shape `{ type, sessionId?, at, data }`.
 * Clients rebuild UI state from these events only; the server serialises them over SSE as `event: <type>`.
 *
 * Event names are canonical ([S05] §6). Payload (`data`) shapes are not in the specs except where
 * [S14] §3 shows them (`permission.asked` → `requestId`, `message.part.delta` → `text`); the rest are
 * minimal and grow with the tasks that emit them (D17).
 */
import type {
  CostTotals,
  McpServerStatus,
  Message,
  PermissionAnswer,
  SessionInfo,
  TodoItem,
  ToolCallPart,
  Usage,
} from '../api/types.js';

/** Every event name, in [S05] §6 order. */
export const SAMCODE_EVENT_TYPES = [
  'session.created',
  'session.updated',
  'message.created',
  'message.part.delta',
  'message.completed',
  'tool.requested',
  'permission.asked',
  'permission.answered',
  'tool.started',
  'tool.output',
  'tool.completed',
  'todo.updated',
  'question.asked',
  'turn.completed',
  'turn.failed',
  'cost.updated',
  'compaction.started',
  'compaction.completed',
  'mcp.status',
  'config.changed',
  'checkpoint.created',
  'error',
] as const;

export type SamCodeEventType = (typeof SAMCODE_EVENT_TYPES)[number];

/** Serialisable error payload (`SamCodeError.toJSON()` minus `name`). */
export interface ErrorData {
  code: string;
  message: string;
  hint: string;
}

/** `data` for each event type. */
export interface SamCodeEventDataMap {
  'session.created': { session: SessionInfo };
  'session.updated': { session: SessionInfo };
  'message.created': { message: Message };
  /** Streaming text or reasoning for part `index` of message `messageId`. */
  'message.part.delta': { messageId: string; index: number; kind: 'text' | 'reasoning'; text: string };
  'message.completed': { message: Message };
  'tool.requested': { messageId: string; part: ToolCallPart };
  'permission.asked': {
    requestId: string;
    callId: string;
    tool: string;
    input: unknown;
    /** What rules matched against, e.g. `{ tool: 'bash', value: 'npm test' }`. */
    subject?: { tool: string; value: string };
    /** Rule key a "session"/"project" answer is stored under. */
    ruleKey?: string;
    suggestedPattern?: string;
    /** Diff (edits), command (bash), domain (web_fetch)… */
    preview?: string;
    risk?: 'high';
    /** Why it is high-risk (or other context for the dialog). */
    reason?: string;
  };
  'permission.answered': { requestId: string; callId: string; answer: PermissionAnswer };
  'tool.started': { messageId: string; callId: string };
  /** Streaming output (e.g. bash stdout/stderr). */
  'tool.output': { callId: string; stream: 'stdout' | 'stderr'; text: string };
  'tool.completed': { messageId: string; part: ToolCallPart };
  'todo.updated': { todos: TodoItem[] };
  'question.asked': { requestId: string; question: string; options?: string[]; multiple?: boolean };
  /** End state of the turn ([S05] §7.1): `done`, `interrupted` or `budget_exceeded`. */
  'turn.completed': { turnId: string; state: 'done' | 'interrupted' | 'budget_exceeded'; usage?: Usage };
  'turn.failed': { turnId: string; error: ErrorData };
  'cost.updated': { totals: CostTotals };
  'compaction.started': { focus?: string };
  'compaction.completed': {
    summaryMessageId: string;
    replacedMessageIds: string[];
    tokensBefore?: number;
    tokensAfter?: number;
  };
  'mcp.status': { server: McpServerStatus };
  'config.changed': { keys: string[] };
  'checkpoint.created': { checkpointId: string; callId?: string; paths: string[] };
  error: ErrorData;
}

/** One event. `at` is an ISO-8601 UTC timestamp ([S05] §9). */
export type SamCodeEvent = {
  [T in SamCodeEventType]: { type: T; sessionId?: string; at: string; data: SamCodeEventDataMap[T] };
}[SamCodeEventType];

/** [S14] §3 `events.subscribe({ sessionId }, cb)`; `types` narrows to some event types. */
export interface EventFilter {
  sessionId?: string;
  types?: readonly SamCodeEventType[];
}

export type Unsubscribe = () => void;

/** The event of a given type. */
export type SamCodeEventOf<T extends SamCodeEventType> = Extract<SamCodeEvent, { type: T }>;

export function isSamCodeEventType(value: string): value is SamCodeEventType {
  return (SAMCODE_EVENT_TYPES as readonly string[]).includes(value);
}
