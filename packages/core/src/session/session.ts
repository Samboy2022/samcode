/**
 * `Session` ([S05] §4): messages, parts, turn state machine (§7.1), agent, model, todos, cost totals.
 *
 * Every change goes through `#apply(record)`, which both live code and replay use, so a replayed
 * session equals the live one ([S04] S3.1 AC1). Live changes are also appended to the session file.
 * Streaming deltas are never written: only whole messages and completed parts ([S13] §1).
 */
import type {
  CostTotals,
  Message,
  ModelRef,
  Part,
  SessionDetail,
  SessionInfo,
  TodoItem,
  TurnState,
  Usage,
  UserInput,
} from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import type { JsonlWriter } from '../storage/jsonl.js';
import { SamCodeError } from '../util/errors.js';
import { type HeaderRecord, RECORD_VERSION, type SessionRecord } from './records.js';
import { TurnStateMachine } from './turn-state.js';

export interface SessionDeps {
  writer?: JsonlWriter;
  bus?: EventBus;
  now?: () => Date;
  /** Called after `sync()` (once per step): the manager refreshes `index.json`. */
  onSync?: (session: Session) => void;
}

export interface ReadSnapshot {
  mtimeMs: number;
  /** sha256 of the file bytes. */
  hash: string;
}

export const zeroCost = (): CostTotals => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  reasoning: 0,
  costUsd: 0,
});

type Body<R> = R extends unknown ? Omit<R, 'v'> : never;

/** Same as `PermissionMode` in permission/rules.ts (written out to avoid an import cycle; rules.ts checks they match). */
export type SessionPermissionMode = 'default' | 'acceptEdits' | 'plan' | 'auto';

export class Session {
  readonly id: string;
  readonly cwd: string;
  readonly createdAt: string;
  readonly parentId: string | undefined;
  title = '';
  agent = 'build';
  model: ModelRef = 'unknown/unknown';
  archived = false;
  /** Permission mode ([S08] §3.4). Runtime state, not saved: a resumed session starts in the configured mode. */
  permissionMode: SessionPermissionMode = 'default';
  /** Reasoning effort set with `/think` (`UserInput.reasoning`); runtime only, like the mode. */
  reasoning: UserInput['reasoning'];
  updatedAt: string;
  messages: Message[] = [];
  todos: TodoItem[] = [];
  cost: CostTotals = zeroCost();
  /** Messages typed while a turn runs (FR-2.9), added at the next step boundary. Runtime only. */
  readonly queuedInputs: UserInput[] = [];
  /** Subfolders whose nested `AGENTS.md` has already been checked in this session ([S07] §4). Runtime only. */
  readonly loadedRuleDirs = new Set<string>();
  /** Formatted nested `AGENTS.md` blocks discovered lazily on `read` calls. Runtime only. */
  readonly nestedRules: string[] = [];
  /** Tool call IDs whose outputs were pruned by `Compactor` ([S07] §5). Originals stay in log for `/rewind`. */
  readonly prunedCallIds = new Set<string>();
  readonly turn: TurnStateMachine;
  readonly #deps: SessionDeps;
  /** What each file looked like when it was last read ([S08] §2.1 stale-read check). Not persisted (D23). */
  readonly #reads = new Map<string, ReadSnapshot>();
  readonly #closers: (() => void)[] = [];

  private constructor(header: HeaderRecord, deps: SessionDeps) {
    this.id = header.id;
    this.cwd = header.cwd;
    this.createdAt = header.createdAt;
    this.parentId = header.parentId;
    this.updatedAt = header.createdAt;
    this.#deps = deps;
    this.turn = new TurnStateMachine(() => {
      if (deps.bus) deps.bus.emit('session.updated', { session: this.info() }, { sessionId: this.id });
    });
  }

  /** A new session: writes the header and first meta record. */
  static create(
    header: Omit<HeaderRecord, 'v' | 'kind'>,
    meta: { agent: string; model: ModelRef; title?: string },
    deps: SessionDeps,
  ): Session {
    const h: HeaderRecord = { v: RECORD_VERSION, kind: 'header', ...header };
    const s = new Session(h, deps);
    deps.writer?.append(h);
    s.#record({ kind: 'meta', at: h.createdAt, ...meta });
    s.sync();
    deps.bus?.emit('session.created', { session: s.info() }, { sessionId: s.id });
    return s;
  }

  /** Rebuild from records (first must be the header). Nothing is written. */
  static replay(records: readonly SessionRecord[], deps: SessionDeps = {}): Session {
    const [header, ...rest] = records;
    if (header?.kind !== 'header') throw new SamCodeError('INTERNAL', 'Session file does not start with a header.');
    const s = new Session(header, deps);
    for (const r of rest) s.#apply(r);
    return s;
  }

  get turnState(): TurnState {
    return this.turn.state;
  }

  info(): SessionInfo {
    const info: SessionInfo = {
      id: this.id,
      title: this.title,
      cwd: this.cwd,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      agent: this.agent,
      model: this.model,
      status: this.archived ? 'archived' : this.turn.active ? 'active' : 'idle',
      cost: { ...this.cost },
    };
    if (this.parentId !== undefined) info.parentId = this.parentId;
    return info;
  }

  detail(): SessionDetail {
    return { ...this.info(), messages: structuredClone(this.messages), turnState: this.turn.state };
  }

  message(id: string): Message | undefined {
    return this.messages.find((m) => m.id === id);
  }

  /** Add a whole message (user message, or an assistant message as it starts). Emits `message.created`. */
  addMessage(message: Message): void {
    this.#record({ kind: 'message', message: structuredClone(message) });
    this.#deps.bus?.emit('message.created', { message: structuredClone(message) }, { sessionId: this.id });
  }

  /**
   * Set part `index` of a message. `persist: false` for in-progress parts (streaming text, a tool
   * call that is still running); persist once the part is complete.
   */
  setPart(messageId: string, index: number, part: Part, options: { persist: boolean }): void {
    const record = { kind: 'part.update', messageId, index, part: structuredClone(part) } as const;
    if (options.persist) this.#record(record);
    else this.#apply({ v: RECORD_VERSION, ...record });
  }

  /** Drop in-progress (never persisted) parts from `fromIndex` on, e.g. before retrying a failed step. */
  discardParts(messageId: string, fromIndex: number): void {
    const m = this.message(messageId);
    if (m !== undefined) m.parts.length = Math.min(m.parts.length, fromIndex);
  }

  /** A note shown to the user and kept in the session, never sent to the model. */
  note(text: string, id: string, agent: string): void {
    this.addMessage({
      id,
      sessionId: this.id,
      role: 'system_note',
      createdAt: this.#now(),
      agent,
      parts: [{ type: 'text', text }],
    });
  }

  /** Record a compaction summary message and its `compaction` JSONL record ([S13] §1, [S07] §5). */
  recordCompaction(opts: {
    summaryMessageId: string;
    summary: string;
    replacedMessageIds: string[];
    createdAt: string;
    agent: string;
    model?: ModelRef;
  }): void {
    this.addMessage({
      id: opts.summaryMessageId,
      sessionId: this.id,
      role: 'assistant',
      createdAt: opts.createdAt,
      agent: opts.agent,
      ...(opts.model ? { model: opts.model } : {}),
      parts: [{ type: 'compaction', summary: opts.summary, replacedMessageIds: [...opts.replacedMessageIds] }],
    });
    this.#record({
      kind: 'compaction',
      summaryMessageId: opts.summaryMessageId,
      replaced: [...opts.replacedMessageIds],
    });
  }

  /** Record a rewind event truncating `session.messages` after `toMessageId` (originals remain in JSONL, [S13] §5). */
  recordRewind(toMessageId: string, opts: { before?: boolean } = {}): void {
    this.#record({ kind: 'rewind', toMessageId, ...(opts.before ? { before: true } : {}) });
    this.#deps.bus?.emit('session.updated', { session: this.info() }, { sessionId: this.id });
  }

  /** Usage and finish reason of an assistant message; adds to the session's cost totals. */
  recordUsage(messageId: string, usage: Usage, finish?: Message['finish']): void {
    this.#record({ kind: 'usage', messageId, usage, ...(finish ? { finish } : {}) } as Body<SessionRecord>);
  }

  setMeta(meta: { title?: string; model?: ModelRef; agent?: string; archived?: boolean }): void {
    this.#record({ kind: 'meta', at: this.#now(), ...meta });
    this.#deps.bus?.emit('session.updated', { session: this.info() }, { sessionId: this.id });
  }

  setTodos(todos: TodoItem[]): void {
    this.todos = structuredClone(todos);
    this.#deps.bus?.emit('todo.updated', { todos: structuredClone(todos) }, { sessionId: this.id });
  }

  /** Record that `path` (absolute) was read at this version. */
  recordRead(path: string, snapshot: ReadSnapshot): void {
    this.#reads.set(path, { ...snapshot });
  }

  readSnapshot(path: string): ReadSnapshot | undefined {
    return this.#reads.get(path);
  }

  /** Clear in-memory stale-read snapshots (called on resume, [S13] §3). */
  clearReadSnapshots(): void {
    this.#reads.clear();
  }

  /** fsync the session file (once per step) and let the manager update the index. */
  sync(): void {
    this.#deps.writer?.sync();
    this.#deps.onSync?.(this);
  }

  /** Run `fn` when the session closes (e.g. kill its background processes, [S05] §8). */
  onClose(fn: () => void): void {
    this.#closers.push(fn);
  }

  close(): void {
    for (const fn of this.#closers.splice(0)) {
      try {
        fn();
      } catch {
        // a failing closer must not keep the session file open
      }
    }
    this.#deps.writer?.close();
  }

  #now(): string {
    return (this.#deps.now?.() ?? new Date()).toISOString();
  }

  #record(body: Body<SessionRecord>): void {
    const record = { v: RECORD_VERSION, ...body } as SessionRecord;
    this.#deps.writer?.append(record);
    this.#apply(record);
  }

  #apply(r: SessionRecord): void {
    switch (r.kind) {
      case 'header':
        throw new SamCodeError('INTERNAL', 'A session file has a second header.');
      case 'message':
        this.messages.push(structuredClone(r.message));
        this.updatedAt = maxIso(this.updatedAt, r.message.createdAt);
        return;
      case 'part.update': {
        const m = this.message(r.messageId);
        if (m === undefined) return; // part of a message dropped by a rewind
        m.parts[r.index] = structuredClone(r.part);
        return;
      }
      case 'usage': {
        const m = this.message(r.messageId);
        if (m !== undefined) {
          m.usage = { ...r.usage };
          if (r.finish !== undefined) m.finish = r.finish;
        }
        for (const k of Object.keys(this.cost) as (keyof CostTotals)[]) this.cost[k] += r.usage[k];
        return;
      }
      case 'meta':
        if (r.title !== undefined) this.title = r.title;
        if (r.model !== undefined) this.model = r.model;
        if (r.agent !== undefined) this.agent = r.agent;
        if (r.archived !== undefined) this.archived = r.archived;
        if (r.at !== undefined) this.updatedAt = maxIso(this.updatedAt, r.at);
        return;
      case 'compaction':
        return; // applied by the Compactor (Task 5.5); kept in the file for history
      case 'rewind': {
        const i = this.messages.findIndex((m) => m.id === r.toMessageId);
        if (i !== -1) this.messages = this.messages.slice(0, r.before ? i : i + 1);
        return;
      }
    }
  }
}

function maxIso(a: string, b: string): string {
  return a > b ? a : b;
}
