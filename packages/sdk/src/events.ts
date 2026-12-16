/**
 * Typed `SamCodeEvent` union and incremental SSE parser for `@samcode/sdk` ([S05] §6, [S14] §3).
 */
import type { McpServerStatus, PermissionAnswer, SessionDetail, SessionInfo } from './generated.js';

export type Message = SessionDetail['messages'][number];
export type Usage = NonNullable<Message['usage']>;
export type CostTotals = SessionInfo['cost'];

export interface TodoItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface ErrorData {
  code: string;
  message: string;
  hint?: string;
}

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

export interface SamCodeEventDataMap {
  'session.created': { session: SessionInfo };
  'session.updated': { session: SessionInfo };
  'message.created': { message: Message };
  'message.part.delta': { messageId: string; index: number; kind: 'text' | 'reasoning'; text?: string };
  'message.completed': { message: Message };
  'tool.requested': { messageId: string; part: Message['parts'][number] };
  'permission.asked': {
    requestId: string;
    callId: string;
    tool: string;
    input: unknown;
    subject?: { tool: string; value: string };
    ruleKey?: string;
    suggestedPattern?: string;
    preview?: string;
    risk?: 'high';
    reason?: string;
  };
  'permission.answered': { requestId: string; callId: string; answer: PermissionAnswer };
  'tool.started': { messageId: string; callId: string };
  'tool.output': { callId: string; stream: 'stdout' | 'stderr'; text: string };
  'tool.completed': { messageId: string; part: Message['parts'][number] };
  'todo.updated': { todos: TodoItem[] };
  'question.asked': { requestId: string; question: string; options?: string[]; multiple?: boolean };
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

export type SamCodeEvent = {
  [T in SamCodeEventType]: { type: T; sessionId?: string; at: string; data: SamCodeEventDataMap[T] };
}[SamCodeEventType];

export type SamCodeEventOf<T extends SamCodeEventType> = Extract<SamCodeEvent, { type: T }>;

export interface EventFilter {
  sessionId?: string;
  types?: readonly SamCodeEventType[];
}

export type Unsubscribe = () => void;

/** Incremental parser for `text/event-stream` chunks. */
export class SseParser {
  #buffer = '';

  feed(chunk: string, onEvent: (event: SamCodeEvent) => void): void {
    this.#buffer += chunk.replace(/\r\n/g, '\n');
    let sep = this.#buffer.indexOf('\n\n');
    while (sep !== -1) {
      const frame = this.#buffer.slice(0, sep);
      this.#buffer = this.#buffer.slice(sep + 2);
      const dataLines: string[] = [];
      for (const line of frame.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length > 0) {
        const raw = dataLines.join('\n');
        try {
          const parsed = JSON.parse(raw) as SamCodeEvent;
          if (parsed && typeof parsed.type === 'string') {
            onEvent(parsed);
          }
        } catch {
          // ignore malformed SSE payloads
        }
      }
      sep = this.#buffer.indexOf('\n\n');
    }
  }
}
