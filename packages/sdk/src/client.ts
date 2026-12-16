/**
 * Typed HTTP + SSE client for the SamCode local server ([S14] §3, Task 7.2).
 */
import {
  type EventFilter,
  type SamCodeEvent,
  type SamCodeEventOf,
  SseParser,
  type Unsubscribe,
  type Usage,
} from './events.js';
import type {
  AgentInfo,
  CommandInfo,
  CompactBody,
  CompactResponse,
  ConfigScope,
  CreateSessionBody,
  ErrorResponse,
  FilesResponse,
  HealthResponse,
  McpServerStatus,
  ModelInfo,
  PatchConfigBody,
  PermissionAnswer,
  ProviderInfo,
  RewindBody,
  SessionDetail,
  SessionInfo,
  TurnHandle,
  UserInput,
} from './generated.js';
import { type SpawnedServer, type SpawnServerOptions, spawnLocalServer } from './spawn.js';

export type SamCodeClientOptions =
  | {
      url: string;
      token: string;
      fetch?: typeof fetch;
    }
  | ({
      spawn: true;
      fetch?: typeof fetch;
    } & SpawnServerOptions);

/** Error thrown when the SamCode server returns a non-2xx response or a turn fails. */
export class SamCodeClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly hint?: string;

  constructor(status: number, code: string, message: string, hint?: string) {
    super(message);
    this.name = 'SamCodeClientError';
    this.status = status;
    this.code = code;
    if (hint !== undefined) this.hint = hint;
  }
}

export interface WaitForIdleOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface TurnCompletion {
  turnId?: string;
  state: 'done' | 'interrupted' | 'budget_exceeded';
  usage?: Usage;
}

export interface RunToCompletionOptions extends WaitForIdleOptions {
  onEvent?: (event: SamCodeEvent) => void;
  onPermission?: (req: SamCodeEventOf<'permission.asked'>['data']) => PermissionAnswer | Promise<PermissionAnswer>;
  onQuestion?: (req: SamCodeEventOf<'question.asked'>['data']) => string | string[] | Promise<string | string[]>;
}

export interface RunToCompletionResult extends TurnCompletion {
  turnId: string;
  text: string;
  events: SamCodeEvent[];
}

export interface SamCodeClient {
  readonly url: string;
  close(): Promise<void>;
  health(): Promise<HealthResponse>;
  openapi(): Promise<Record<string, unknown>>;
  sessions: {
    create(opts?: CreateSessionBody): Promise<SessionInfo>;
    list(q?: { cwd?: string; limit?: number }): Promise<SessionInfo[]>;
    get(id: string): Promise<SessionDetail>;
    delete(id: string): Promise<void>;
    prompt(sessionId: string, input: UserInput): Promise<TurnHandle>;
    interrupt(sessionId: string): Promise<void>;
    undo(sessionId: string): Promise<void>;
    rewind(sessionId: string, body: RewindBody): Promise<void>;
    compact(sessionId: string, body?: CompactBody): Promise<CompactResponse>;
    setModel(sessionId: string, model: string): Promise<void>;
    setAgent(sessionId: string, agent: string): Promise<void>;
    export(sessionId: string, format?: 'md' | 'json'): Promise<string>;
  };
  permissions: {
    answer(requestId: string, answer: PermissionAnswer): Promise<void>;
  };
  questions: {
    answer(requestId: string, answer: string | string[]): Promise<void>;
  };
  events: {
    subscribe(filter: EventFilter, cb: (event: SamCodeEvent) => void, onError?: (err: Error) => void): Unsubscribe;
  };
  turns: {
    waitForIdle(sessionId: string, opts?: WaitForIdleOptions): Promise<TurnCompletion>;
    runToCompletion(sessionId: string, input: UserInput, opts?: RunToCompletionOptions): Promise<RunToCompletionResult>;
  };
  providers: {
    list(): Promise<ProviderInfo[]>;
  };
  models: {
    list(provider?: string): Promise<ModelInfo[]>;
  };
  agents: {
    list(): Promise<AgentInfo[]>;
  };
  commands: {
    list(): Promise<CommandInfo[]>;
  };
  mcp: {
    status(): Promise<McpServerStatus[]>;
  };
  config: {
    get(): Promise<Record<string, unknown>>;
    update(scope: ConfigScope, patch: PatchConfigBody): Promise<void>;
  };
  files: {
    search(query?: string, limit?: number): Promise<string[]>;
  };
}

/** Create a typed client connected to a running SamCode server, or spawn a local server (`{ spawn: true }`). */
export async function createSamCodeClient(options: SamCodeClientOptions): Promise<SamCodeClient> {
  const fetchFn = options.fetch ?? globalThis.fetch;
  let spawned: SpawnedServer | undefined;
  let baseUrl: string;
  let token: string;

  if ('spawn' in options && options.spawn) {
    spawned = await spawnLocalServer(options);
    baseUrl = spawned.url.replace(/\/$/, '');
    token = spawned.token;
  } else {
    baseUrl = (options as { url: string }).url.replace(/\/$/, '');
    token = (options as { token: string }).token;
  }

  const activeStreams = new Set<AbortController>();

  async function requestRaw(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      ...extraHeaders,
    };
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetchFn(`${baseUrl}${path}`, init);
    if (!res.ok) {
      let code = 'HTTP_ERROR';
      let message = `HTTP ${res.status} ${res.statusText}`;
      let hint: string | undefined;
      try {
        const parsed = (await res.json()) as Partial<ErrorResponse>;
        if (parsed.error?.code) code = parsed.error.code;
        if (parsed.error?.message) message = parsed.error.message;
        if (parsed.error?.hint) hint = parsed.error.hint;
      } catch {
        // non-JSON error body
      }
      throw new SamCodeClientError(res.status, code, message, hint);
    }
    return res;
  }

  async function requestJson<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await requestRaw(method, path, body);
    return (await res.json()) as T;
  }

  async function requestVoid(method: string, path: string, body?: unknown): Promise<void> {
    await requestRaw(method, path, body);
  }

  function subscribeWithReady(
    filter: EventFilter,
    cb: (event: SamCodeEvent) => void,
    onError?: (err: Error) => void,
  ): { stop: Unsubscribe; ready: Promise<void> } {
    const controller = new AbortController();
    activeStreams.add(controller);
    const params = new URLSearchParams();
    if (filter.sessionId) params.set('sessionId', filter.sessionId);
    if (filter.types?.length) params.set('types', filter.types.join(','));
    const qs = params.toString();
    const url = `${baseUrl}/events${qs ? `?${qs}` : ''}`;

    let resolveReady: (() => void) | undefined;
    let rejectReady: ((err: Error) => void) | undefined;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });

    (async () => {
      try {
        const res = await fetchFn(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = new SamCodeClientError(res.status, 'SSE_ERROR', `SSE failed with HTTP ${res.status}`);
          rejectReady?.(err);
          onError?.(err);
          return;
        }
        resolveReady?.();
        const reader = res.body?.getReader();
        if (!reader) return;
        const decoder = new TextDecoder();
        const parser = new SseParser();
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            parser.feed(decoder.decode(value, { stream: true }), cb);
          }
        }
      } catch (err) {
        if (controller.signal.aborted) {
          resolveReady?.();
          return;
        }
        const error = err instanceof Error ? err : new Error(String(err));
        rejectReady?.(error);
        onError?.(error);
      } finally {
        activeStreams.delete(controller);
      }
    })();

    const stop: Unsubscribe = () => {
      controller.abort();
      activeStreams.delete(controller);
    };
    return { stop, ready };
  }

  const sessions: SamCodeClient['sessions'] = {
    create: (opts = {}) => requestJson<SessionInfo>('POST', '/sessions', opts),
    list: (q = {}) => {
      const params = new URLSearchParams();
      if (q.cwd) params.set('cwd', q.cwd);
      if (q.limit !== undefined) params.set('limit', String(q.limit));
      const qs = params.toString();
      return requestJson<SessionInfo[]>('GET', `/sessions${qs ? `?${qs}` : ''}`);
    },
    get: (id) => requestJson<SessionDetail>('GET', `/sessions/${encodeURIComponent(id)}`),
    delete: (id) => requestVoid('DELETE', `/sessions/${encodeURIComponent(id)}`),
    prompt: (sessionId, input) =>
      requestJson<TurnHandle>('POST', `/sessions/${encodeURIComponent(sessionId)}/prompt`, input),
    interrupt: (sessionId) => requestVoid('POST', `/sessions/${encodeURIComponent(sessionId)}/interrupt`),
    undo: (sessionId) => requestVoid('POST', `/sessions/${encodeURIComponent(sessionId)}/undo`),
    rewind: (sessionId, body) => requestVoid('POST', `/sessions/${encodeURIComponent(sessionId)}/rewind`, body),
    compact: (sessionId, body = {}) =>
      requestJson<CompactResponse>('POST', `/sessions/${encodeURIComponent(sessionId)}/compact`, body),
    setModel: (sessionId, model) => requestVoid('PUT', `/sessions/${encodeURIComponent(sessionId)}/model`, { model }),
    setAgent: (sessionId, agent) => requestVoid('PUT', `/sessions/${encodeURIComponent(sessionId)}/agent`, { agent }),
    export: async (sessionId, format = 'md') => {
      const res = await requestRaw(
        'GET',
        `/sessions/${encodeURIComponent(sessionId)}/export?format=${encodeURIComponent(format)}`,
      );
      return res.text();
    },
  };

  const permissions: SamCodeClient['permissions'] = {
    answer: (requestId, answer) => requestVoid('POST', `/permissions/${encodeURIComponent(requestId)}`, answer),
  };

  const questions: SamCodeClient['questions'] = {
    answer: (requestId, answer) => requestVoid('POST', `/questions/${encodeURIComponent(requestId)}`, { answer }),
  };

  const events: SamCodeClient['events'] = {
    subscribe: (filter, cb, onError) => subscribeWithReady(filter, cb, onError).stop,
  };

  const turns: SamCodeClient['turns'] = {
    async waitForIdle(sessionId, opts = {}): Promise<TurnCompletion> {
      return new Promise<TurnCompletion>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stopStream: Unsubscribe | undefined;

        const finish = (err?: Error, result?: TurnCompletion) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          opts.signal?.removeEventListener('abort', onAbort);
          stopStream?.();
          if (err) reject(err);
          else if (result) resolve(result);
        };

        const onAbort = () => finish(new SamCodeClientError(0, 'ABORTED', 'waitForIdle aborted.'));
        if (opts.signal?.aborted) {
          onAbort();
          return;
        }
        opts.signal?.addEventListener('abort', onAbort, { once: true });

        if (opts.timeoutMs !== undefined && opts.timeoutMs > 0) {
          timer = setTimeout(
            () => finish(new SamCodeClientError(0, 'TIMEOUT', `Timed out after ${opts.timeoutMs}ms waiting for idle.`)),
            opts.timeoutMs,
          );
        }

        const sub = subscribeWithReady(
          { sessionId, types: ['turn.completed', 'turn.failed'] },
          (event) => {
            if (event.type === 'turn.completed') {
              finish(undefined, {
                turnId: event.data.turnId,
                state: event.data.state,
                ...(event.data.usage ? { usage: event.data.usage } : {}),
              });
            } else if (event.type === 'turn.failed') {
              finish(
                new SamCodeClientError(500, event.data.error.code, event.data.error.message, event.data.error.hint),
              );
            }
          },
          (err) => finish(err),
        );
        stopStream = sub.stop;

        // After SSE is subscribed, check current state in case the turn already finished.
        sub.ready
          .then(() => sessions.get(sessionId))
          .then((detail) => {
            if (!settled && detail.turnState === 'idle') {
              finish(undefined, { state: 'done' });
            }
          })
          .catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
      });
    },

    async runToCompletion(sessionId, input, opts = {}): Promise<RunToCompletionResult> {
      const collected: SamCodeEvent[] = [];
      let text = '';
      let turnId = '';

      return new Promise<RunToCompletionResult>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stopStream: Unsubscribe | undefined;

        const finish = (err?: Error, result?: RunToCompletionResult) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          opts.signal?.removeEventListener('abort', onAbort);
          stopStream?.();
          if (err) reject(err);
          else if (result) resolve(result);
        };

        const onAbort = () => finish(new SamCodeClientError(0, 'ABORTED', 'runToCompletion aborted.'));
        if (opts.signal?.aborted) {
          onAbort();
          return;
        }
        opts.signal?.addEventListener('abort', onAbort, { once: true });

        if (opts.timeoutMs !== undefined && opts.timeoutMs > 0) {
          timer = setTimeout(
            () => finish(new SamCodeClientError(0, 'TIMEOUT', `Timed out after ${opts.timeoutMs}ms.`)),
            opts.timeoutMs,
          );
        }

        const sub = subscribeWithReady(
          { sessionId },
          (event) => {
            collected.push(event);
            opts.onEvent?.(event);
            if (event.type === 'message.part.delta' && event.data.kind === 'text') {
              text += event.data.text ?? '';
            } else if (event.type === 'permission.asked' && opts.onPermission) {
              Promise.resolve(opts.onPermission(event.data))
                .then((ans) => permissions.answer(event.data.requestId, ans))
                .catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
            } else if (event.type === 'question.asked' && opts.onQuestion) {
              Promise.resolve(opts.onQuestion(event.data))
                .then((ans) => questions.answer(event.data.requestId, ans))
                .catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
            } else if (event.type === 'turn.completed') {
              finish(undefined, {
                turnId: event.data.turnId || turnId,
                state: event.data.state,
                ...(event.data.usage ? { usage: event.data.usage } : {}),
                text,
                events: collected,
              });
            } else if (event.type === 'turn.failed') {
              finish(
                new SamCodeClientError(500, event.data.error.code, event.data.error.message, event.data.error.hint),
              );
            }
          },
          (err) => finish(err),
        );
        stopStream = sub.stop;

        sub.ready
          .then(() => sessions.prompt(sessionId, input))
          .then((handle) => {
            turnId = handle.turnId;
          })
          .catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
      });
    },
  };

  return {
    url: baseUrl,
    async close() {
      for (const ctrl of activeStreams) ctrl.abort();
      activeStreams.clear();
      if (spawned) await spawned.close();
    },
    health: () => requestJson<HealthResponse>('GET', '/health'),
    openapi: () => requestJson<Record<string, unknown>>('GET', '/openapi.json'),
    sessions,
    permissions,
    questions,
    events,
    turns,
    providers: { list: () => requestJson<ProviderInfo[]>('GET', '/providers') },
    models: {
      list: (provider) =>
        requestJson<ModelInfo[]>('GET', provider ? `/models?provider=${encodeURIComponent(provider)}` : '/models'),
    },
    agents: { list: () => requestJson<AgentInfo[]>('GET', '/agents') },
    commands: { list: () => requestJson<CommandInfo[]>('GET', '/commands') },
    mcp: { status: () => requestJson<McpServerStatus[]>('GET', '/mcp') },
    config: {
      get: () => requestJson<Record<string, unknown>>('GET', '/config'),
      update: (scope, patch) => requestVoid('PATCH', `/config?scope=${encodeURIComponent(scope)}`, patch),
    },
    files: {
      search: async (query = '', limit?: number) => {
        const params = new URLSearchParams();
        if (query) params.set('query', query);
        if (limit !== undefined) params.set('limit', String(limit));
        const qs = params.toString();
        const res = await requestJson<FilesResponse>('GET', `/files${qs ? `?${qs}` : ''}`);
        return res.files;
      },
    },
  };
}
