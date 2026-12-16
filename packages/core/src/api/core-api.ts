/**
 * `CoreAPI` ([S05] §4): the only way clients (TUI, server, SDK) talk to the engine.
 * The signatures below are copied from [S05] §4; keep them in step with the spec.
 *
 * `InProcessCoreClient` is the default client ([S05] §8: TUI and core in one process). Methods
 * throw `NOT_IMPLEMENTED` until the task named in the message fills them in; `subscribe` already
 * works because the `EventBus` exists.
 */
import type { QuestionBroker } from '../agent/question-broker.js';
import { AgentRegistry, assertModelAllowedForAgent } from '../agent/registry.js';
import type { AgentRunner, TurnResult } from '../agent/runner.js';
import { EventBus } from '../bus/bus.js';
import type { EventFilter, SamCodeEvent, Unsubscribe } from '../bus/events.js';
import type { CheckpointStore } from '../checkpoint/store.js';
import { type CustomCommandDef, toCommandInfo } from '../command/index.js';
import type { ConfigService } from '../config/service.js';
import { messagesAfterCompaction } from '../context/builder.js';
import { type Compactor, estimateActiveTokens, pruneOldToolOutputs } from '../context/compactor.js';
import type { McpManager } from '../mcp/manager.js';
import type { PermissionBroker } from '../permission/broker.js';
import type { TrustState, TrustStore } from '../permission/trust.js';
import type { ModelCatalog } from '../provider/catalog.js';
import type { ProviderRegistry } from '../provider/registry.js';
import { exportSessionJson, exportSessionMarkdown } from '../session/export.js';
import type { SessionManager } from '../session/manager.js';
import { rewindSession, undoLastTurn } from '../session/rewind.js';
import { SamCodeError } from '../util/errors.js';
import { newId } from '../util/id.js';
import type {
  AgentInfo,
  CommandInfo,
  ConfigScope,
  McpServerStatus,
  ModelInfo,
  ModelRef,
  PermissionAnswer,
  ProviderInfo,
  ResolvedConfig,
  SessionDetail,
  SessionInfo,
  TurnHandle,
  UserInput,
} from './types.js';

export interface CoreAPI {
  // sessions
  createSession(opts: { cwd: string; agent?: string; model?: ModelRef; title?: string }): Promise<SessionInfo>;
  listSessions(q?: { cwd?: string; limit?: number }): Promise<SessionInfo[]>;
  getSession(id: string): Promise<SessionDetail>;
  /** Starts a turn. */
  prompt(sessionId: string, input: UserInput): Promise<TurnHandle>;
  interrupt(sessionId: string): Promise<void>;
  answerPermission(requestId: string, answer: PermissionAnswer): Promise<void>;
  answerQuestion(requestId: string, answer: string | string[]): Promise<void>;
  undo(sessionId: string): Promise<void>;
  rewind(sessionId: string, messageId: string, opts: { files: boolean; conversation: boolean }): Promise<void>;
  /** `none`: nothing could be freed (too little history). */
  compact(sessionId: string, focus?: string): Promise<{ action: 'none' | 'pruned' | 'summarised' }>;
  setModel(sessionId: string, model: ModelRef): Promise<void>;
  setAgent(sessionId: string, agent: string): Promise<void>;
  exportSession(id: string, format: 'md' | 'json'): Promise<string>;
  // catalogue & config
  listProviders(): Promise<ProviderInfo[]>;
  listModels(provider?: string): Promise<ModelInfo[]>;
  listAgents(): Promise<AgentInfo[]>;
  listCommands(): Promise<CommandInfo[]>;
  getConfig(): Promise<ResolvedConfig>;
  updateConfig(scope: ConfigScope, patch: object): Promise<void>;
  mcpStatus(): Promise<McpServerStatus[]>;
  // folder trust ([S08] §3.5; Task 3.8 — used by the trust prompt, wizard and settings)
  getTrust(cwd: string): Promise<TrustState>;
  setTrust(folder: string, trusted: boolean): Promise<void>;
  /** Removes the decision covering `cwd`; returns the folder it was made for. */
  revokeTrust(cwd: string): Promise<string | undefined>;
  // events
  subscribe(filter: EventFilter, cb: (e: SamCodeEvent) => void): Unsubscribe;
}

export interface InProcessCoreClientOptions {
  bus?: EventBus;
  registry?: ProviderRegistry;
  /** Loaded on first use (disk only, no network). */
  catalog?: ModelCatalog;
  /** The project's sessions (Task 2.7). */
  sessions?: SessionManager;
  /** Runs turns (Task 2.8); share the client's bus. */
  runner?: AgentRunner;
  /** Model for new sessions that don't name one. */
  defaultModel?: ModelRef;
  /** Pending permission asks (Task 3.6); pass its `ask`/`cancel` to the runner too. */
  permissionBroker?: PermissionBroker;
  /** Folder trust decisions (Task 3.8). */
  trust?: TrustStore;
  /** Layered config (Task 4.1). */
  config?: ConfigService;
  /** Pending `ask_user` questions (Task 3.10); pass its `ask`/`cancel` to the runner too. */
  questionBroker?: QuestionBroker;
  /** Conversation compactor (Task 5.5). */
  compactor?: Compactor;
  /** File checkpoints for `/undo` and `/rewind` (Task 5.8). */
  checkpoints?: CheckpointStore;
  /** Built-in + custom agents (Task 6.1). */
  agents?: AgentRegistry;
  /** Custom slash commands discovered from user + project folders (Task 6.3). */
  commands?: readonly CustomCommandDef[];
  /** MCP server manager (Task 6.4). */
  mcp?: McpManager;
}

function notImplemented(method: string, task: string): never {
  throw new SamCodeError('NOT_IMPLEMENTED', `CoreAPI.${method} is not implemented yet (Build Plan Task ${task}).`);
}

interface ActiveTurn {
  turnId: string;
  controller: AbortController;
  done: Promise<TurnResult>;
}

export class InProcessCoreClient implements CoreAPI {
  readonly bus: EventBus;
  readonly #o: InProcessCoreClientOptions;
  readonly #registry: ProviderRegistry | undefined;
  readonly #catalog: ModelCatalog | undefined;
  #catalogLoad: Promise<void> | undefined;
  readonly #turns = new Map<string, ActiveTurn>();

  constructor(options: InProcessCoreClientOptions = {}) {
    this.bus = options.bus ?? new EventBus();
    this.#o = options;
    this.#registry = options.registry;
    this.#catalog = options.catalog;
  }

  #sessions(method: string): SessionManager {
    return this.#o.sessions ?? notImplemented(method, '2.7');
  }

  async createSession(opts: { cwd: string; agent?: string; model?: ModelRef; title?: string }): Promise<SessionInfo> {
    const sessions = this.#sessions('createSession');
    const model = opts.model ?? this.#o.defaultModel;
    if (model === undefined) {
      throw new SamCodeError('CONFIG_INVALID', 'No model is set for the new session.', {
        hint: 'Pass --model provider/model-id or set "model" in your config.',
      });
    }
    const meta = { agent: opts.agent ?? 'build', model, ...(opts.title ? { title: opts.title } : {}) };
    return sessions.create(meta).info();
  }
  async listSessions(q: { cwd?: string; limit?: number } = {}): Promise<SessionInfo[]> {
    const all = this.#sessions('listSessions')
      .list()
      .filter((s) => q.cwd === undefined || s.cwd === q.cwd);
    return q.limit === undefined ? all : all.slice(0, q.limit);
  }
  async getSession(id: string): Promise<SessionDetail> {
    return this.#sessions('getSession').load(id).detail();
  }
  async deleteSession(id: string): Promise<void> {
    if (this.#turns.has(id)) {
      throw new SamCodeError('TURN_IN_PROGRESS', 'Cannot delete a session while a turn is running.', {
        hint: 'Interrupt the turn first.',
      });
    }
    const deleted = this.#sessions('deleteSession').delete(id);
    if (!deleted) {
      throw new SamCodeError('SESSION_NOT_FOUND', `Session "${id}" was not found.`);
    }
  }
  /** Starts a turn in the background; progress arrives as events. One active turn per session. */
  async prompt(sessionId: string, input: UserInput): Promise<TurnHandle> {
    const runner = this.#o.runner ?? notImplemented('prompt', '2.8');
    const session = this.#sessions('prompt').load(sessionId);
    const running = this.#turns.get(sessionId);
    if (running && input.queue) {
      const { queue: _q, ...queued } = input;
      session.queuedInputs.push(structuredClone(queued));
      return { sessionId, turnId: running.turnId };
    }
    if (running || session.turn.active) {
      throw new SamCodeError('TURN_IN_PROGRESS', 'This session is already running a turn.', {
        hint: 'Wait for it to finish, or interrupt it (Esc) first.',
      });
    }
    const controller = new AbortController();
    const turnId = newId('turn');
    const done = runner.runTurn(session, input, controller.signal, turnId).finally(() => this.#turns.delete(sessionId));
    this.#turns.set(sessionId, { turnId, controller, done });
    return { sessionId, turnId };
  }
  /** Aborts the session's turn (model stream, tools, child processes) and waits until it has ended. */
  async interrupt(sessionId: string): Promise<void> {
    const turn = this.#turns.get(sessionId);
    if (turn === undefined) return;
    turn.controller.abort(new DOMException('Interrupted by the user.', 'AbortError'));
    await turn.done;
  }
  /** Resolves when the session's current turn ends (not part of [S05] §4; used by `samcode run`). */
  async waitForTurn(sessionId: string): Promise<TurnResult | undefined> {
    return this.#turns.get(sessionId)?.done;
  }
  /** Answers a `permission.asked` event ([S08] §3.2). Unknown or already answered ids throw. */
  async answerPermission(requestId: string, answer: PermissionAnswer): Promise<void> {
    const broker = this.#o.permissionBroker ?? notImplemented('answerPermission', '3.6');
    broker.answer(requestId, answer);
  }
  #trust(method: string): TrustStore {
    return this.#o.trust ?? notImplemented(method, '3.8');
  }
  async getTrust(cwd: string): Promise<TrustState> {
    return this.#trust('getTrust').status(cwd);
  }
  async setTrust(folder: string, trusted: boolean): Promise<void> {
    this.#trust('setTrust').decide(folder, trusted);
    this.#syncConfigTrust();
  }
  async revokeTrust(cwd: string): Promise<string | undefined> {
    const folder = this.#trust('revokeTrust').revoke(cwd);
    this.#syncConfigTrust();
    return folder;
  }
  /** Project config layers follow the folder's trust ([S16] §3). */
  #syncConfigTrust(): void {
    const { config, trust } = this.#o;
    if (config?.projectDir !== undefined && trust) config.setTrusted(trust.isTrusted(config.projectDir));
  }
  /** Answers a `question.asked` event. Unknown or already answered ids throw `REQUEST_NOT_FOUND`. */
  async answerQuestion(requestId: string, answer: string | string[]): Promise<void> {
    const broker = this.#o.questionBroker ?? notImplemented('answerQuestion', '3.10');
    broker.answer(requestId, answer);
  }
  /** Loads a session that is not running a turn: undo, rewind and compact rewrite its history. */
  #idle(op: 'undo' | 'rewind' | 'compact', sessionId: string) {
    const session = this.#sessions(op).load(sessionId);
    if (this.#turns.has(sessionId) || session.turn.active) {
      throw new SamCodeError('TURN_IN_PROGRESS', `/${op} cannot run while a turn is in progress.`, {
        hint: 'Wait for the turn to finish, or interrupt it (Esc) first.',
      });
    }
    return session;
  }
  async undo(sessionId: string): Promise<void> {
    const session = this.#idle('undo', sessionId);
    await undoLastTurn(session, this.#o.checkpoints);
  }
  async rewind(sessionId: string, messageId: string, opts: { files: boolean; conversation: boolean }): Promise<void> {
    const session = this.#idle('rewind', sessionId);
    await rewindSession(session, messageId, opts, this.#o.checkpoints);
  }
  async compact(sessionId: string, focus?: string): Promise<{ action: 'none' | 'pruned' | 'summarised' }> {
    const compactor = this.#o.compactor ?? notImplemented('compact', '5.5');
    const session = this.#idle('compact', sessionId);
    const { action } = await compactor.compact(session, { ...(focus ? { focus } : {}), forceSummary: true });
    return { action };
  }
  /**
   * Switch the session's model mid-session ([S09] §5, Task 5.6).
   * If the new model has a smaller context window than the active history, prune old tool outputs
   * first and run compaction if still over threshold.
   */
  async setModel(sessionId: string, model: ModelRef): Promise<void> {
    if (!/^[^/\s]+\/\S+$/.test(model)) {
      throw new SamCodeError('PROVIDER_UNKNOWN', `"${model}" is not a model ref.`, {
        hint: 'Use provider/model-id, e.g. openrouter/deepseek/deepseek-v4-flash.',
      });
    }
    const session = this.#sessions('setModel').load(sessionId);
    session.setMeta({ model });
    if (this.#catalog) {
      this.#catalogLoad ??= this.#catalog.load();
      await this.#catalogLoad;
    }
    const info = this.#catalog?.get(model);
    if (info && this.#o.compactor) {
      const active = messagesAfterCompaction(session.messages);
      const before = estimateActiveTokens(active, session.prunedCallIds, info.family);
      if (this.#o.compactor.shouldCompact(before, model)) {
        pruneOldToolOutputs(session, active);
        const afterPrune = estimateActiveTokens(active, session.prunedCallIds, info.family);
        if (this.#o.compactor.shouldCompact(afterPrune, model)) {
          await this.#o.compactor.compact(session, { forceSummary: true });
        }
      }
    }
  }
  async setAgent(sessionId: string, agent: string): Promise<void> {
    const agents = this.#o.agents ?? new AgentRegistry();
    const def = agents.get(agent);
    if (!def || def.mode === 'subagent') {
      throw new SamCodeError('CONFIG_INVALID', `Unknown or non-primary agent "${agent}".`, {
        hint: `Available primary agents: ${agents
          .primaryAgents()
          .map((a) => a.name)
          .join(', ')}.`,
      });
    }
    const session = this.#sessions('setAgent').load(sessionId);
    if (this.#catalog) {
      this.#catalogLoad ??= this.#catalog.load();
      await this.#catalogLoad;
    }
    assertModelAllowedForAgent(agent, this.#catalog?.get(session.model));
    session.setMeta({ agent });
  }
  async exportSession(id: string, format: 'md' | 'json'): Promise<string> {
    const sessions = this.#sessions('exportSession');
    if (format === 'json') {
      return exportSessionJson(sessions.readRecords(id));
    }
    return exportSessionMarkdown(sessions.load(id).detail());
  }
  async listProviders(): Promise<ProviderInfo[]> {
    if (this.#registry === undefined) return notImplemented('listProviders', '2.2');
    return this.#registry.listProviders();
  }
  /** Catalogue models; with a registry, only providers that are enabled. */
  async listModels(provider?: string): Promise<ModelInfo[]> {
    const catalog = this.#catalog;
    if (catalog === undefined) return notImplemented('listModels', '2.5');
    this.#catalogLoad ??= catalog.load();
    await this.#catalogLoad;
    const allowed = this.#registry ? new Set(this.#registry.providerIds()) : undefined;
    return catalog.list(provider).filter((m) => allowed === undefined || allowed.has(m.provider));
  }
  async listAgents(): Promise<AgentInfo[]> {
    return (this.#o.agents ?? new AgentRegistry()).list();
  }
  async listCommands(): Promise<CommandInfo[]> {
    return (this.#o.commands ?? []).map(toCommandInfo);
  }
  async getConfig(): Promise<ResolvedConfig> {
    return (this.#o.config ?? notImplemented('getConfig', '4.1')).get();
  }
  async updateConfig(scope: ConfigScope, patch: object): Promise<void> {
    (this.#o.config ?? notImplemented('updateConfig', '4.1')).update(scope, patch as Record<string, unknown>);
  }
  async mcpStatus(): Promise<McpServerStatus[]> {
    return this.#o.mcp?.status() ?? [];
  }

  subscribe(filter: EventFilter, cb: (e: SamCodeEvent) => void): Unsubscribe {
    return this.bus.subscribe(filter, cb);
  }
}
