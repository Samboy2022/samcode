/**
 * `CoreAPI` ([S05] §4): the only way clients (TUI, server, SDK) talk to the engine.
 * The signatures below are copied from [S05] §4; keep them in step with the spec.
 *
 * `InProcessCoreClient` is the default client ([S05] §8: TUI and core in one process). Methods
 * throw `NOT_IMPLEMENTED` until the task named in the message fills them in; `subscribe` already
 * works because the `EventBus` exists.
 */
import { EventBus } from '../bus/bus.js';
import type { EventFilter, SamCodeEvent, Unsubscribe } from '../bus/events.js';
import type { ModelCatalog } from '../provider/catalog.js';
import type { ProviderRegistry } from '../provider/registry.js';
import { SamCodeError } from '../util/errors.js';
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
  compact(sessionId: string, focus?: string): Promise<void>;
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
  // events
  subscribe(filter: EventFilter, cb: (e: SamCodeEvent) => void): Unsubscribe;
}

export interface InProcessCoreClientOptions {
  bus?: EventBus;
  registry?: ProviderRegistry;
  /** Loaded on first use (disk only, no network). */
  catalog?: ModelCatalog;
}

function notImplemented(method: string, task: string): never {
  throw new SamCodeError('NOT_IMPLEMENTED', `CoreAPI.${method} is not implemented yet (Build Plan Task ${task}).`);
}

export class InProcessCoreClient implements CoreAPI {
  readonly bus: EventBus;
  readonly #registry: ProviderRegistry | undefined;
  readonly #catalog: ModelCatalog | undefined;
  #catalogLoad: Promise<void> | undefined;

  constructor(options: InProcessCoreClientOptions = {}) {
    this.bus = options.bus ?? new EventBus();
    this.#registry = options.registry;
    this.#catalog = options.catalog;
  }

  async createSession(_opts: { cwd: string; agent?: string; model?: ModelRef; title?: string }): Promise<SessionInfo> {
    return notImplemented('createSession', '2.7');
  }
  async listSessions(_q?: { cwd?: string; limit?: number }): Promise<SessionInfo[]> {
    return notImplemented('listSessions', '2.7');
  }
  async getSession(_id: string): Promise<SessionDetail> {
    return notImplemented('getSession', '2.7');
  }
  async prompt(_sessionId: string, _input: UserInput): Promise<TurnHandle> {
    return notImplemented('prompt', '2.8');
  }
  async interrupt(_sessionId: string): Promise<void> {
    return notImplemented('interrupt', '2.9');
  }
  async answerPermission(_requestId: string, _answer: PermissionAnswer): Promise<void> {
    return notImplemented('answerPermission', '3.6');
  }
  async answerQuestion(_requestId: string, _answer: string | string[]): Promise<void> {
    return notImplemented('answerQuestion', '3.10');
  }
  async undo(_sessionId: string): Promise<void> {
    return notImplemented('undo', '5.8');
  }
  async rewind(
    _sessionId: string,
    _messageId: string,
    _opts: { files: boolean; conversation: boolean },
  ): Promise<void> {
    return notImplemented('rewind', '5.8');
  }
  async compact(_sessionId: string, _focus?: string): Promise<void> {
    return notImplemented('compact', '5.5');
  }
  async setModel(_sessionId: string, _model: ModelRef): Promise<void> {
    return notImplemented('setModel', '5.6');
  }
  async setAgent(_sessionId: string, _agent: string): Promise<void> {
    return notImplemented('setAgent', '6.1');
  }
  async exportSession(_id: string, _format: 'md' | 'json'): Promise<string> {
    return notImplemented('exportSession', '5.7');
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
    return notImplemented('listAgents', '6.1');
  }
  async listCommands(): Promise<CommandInfo[]> {
    return notImplemented('listCommands', '4.9');
  }
  async getConfig(): Promise<ResolvedConfig> {
    return notImplemented('getConfig', '4.1');
  }
  async updateConfig(_scope: ConfigScope, _patch: object): Promise<void> {
    return notImplemented('updateConfig', '4.1');
  }
  async mcpStatus(): Promise<McpServerStatus[]> {
    return notImplemented('mcpStatus', '6.4');
  }

  subscribe(filter: EventFilter, cb: (e: SamCodeEvent) => void): Unsubscribe {
    return this.bus.subscribe(filter, cb);
  }
}
