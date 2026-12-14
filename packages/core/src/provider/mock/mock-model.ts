/**
 * `MockLanguageModel` ([S15] §2): an AI SDK `LanguageModelV4` that plays a script, one entry per
 * model call (step). Used by every loop test and, through `SAMCODE_TEST_MODEL=mock:<file>`, by the
 * CLI smoke test. Lazy-loaded: never on the startup path.
 *
 *   script([
 *     toolCall('read', { path: 'src/a.ts' }),
 *     step(toolCall('read', { path: 'a' }), toolCall('read', { path: 'b' })),   // parallel calls
 *     text('Done.'),
 *   ])
 */
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { APICallError } from '@ai-sdk/provider';

export type MockPart =
  | { kind: 'text'; text: string }
  | { kind: 'reasoning'; text: string }
  | { kind: 'tool-call'; name: string; input: unknown; id?: string }
  /** Tool call whose input is not valid JSON (the model's mistake). */
  | { kind: 'raw-tool-call'; name: string; rawInput: string; id?: string };

export type MockFailure =
  | { kind: 'rate-limit'; status: 429 | 529 | 500 | 503; retryAfterSeconds?: number }
  | { kind: 'auth'; status: 401 | 403 }
  | { kind: 'context-length' }
  | { kind: 'network' }
  /** Streams `partial` text, then waits until the call is aborted (for interrupt tests). */
  | { kind: 'hang'; partial?: string };

export interface MockStep {
  parts: MockPart[];
  /** Tokens reported for this step. */
  usage?: { input: number; output: number; cacheRead?: number; cacheWrite?: number; reasoning?: number };
  /** Defaults: `tool-calls` when there are tool calls, else `stop`. */
  finish?: 'stop' | 'length' | 'tool-calls' | 'content-filter' | 'error' | 'other';
  failure?: MockFailure;
}

export type MockScriptEntry = MockStep | MockPart;

// ── helpers ─────────────────────────────────────────────────────────────────────────────
export const text = (t: string): MockPart => ({ kind: 'text', text: t });
export const reasoning = (t: string): MockPart => ({ kind: 'reasoning', text: t });
export const toolCall = (name: string, input: unknown, id?: string): MockPart =>
  id === undefined ? { kind: 'tool-call', name, input } : { kind: 'tool-call', name, input, id };
export const malformedToolCall = (name: string, rawInput: string): MockPart => ({
  kind: 'raw-tool-call',
  name,
  rawInput,
});
/** Several parts in one model response (e.g. parallel tool calls). */
export const step = (...parts: MockPart[]): MockStep => ({ parts });
export const fail = (failure: MockFailure): MockStep => ({ parts: [], failure });
export const rateLimited = (retryAfterSeconds?: number): MockStep =>
  fail(
    retryAfterSeconds === undefined
      ? { kind: 'rate-limit', status: 429 }
      : { kind: 'rate-limit', status: 429, retryAfterSeconds },
  );
export const contextLengthExceeded = (): MockStep => fail({ kind: 'context-length' });
export const hang = (partial?: string): MockStep =>
  fail(partial === undefined ? { kind: 'hang' } : { kind: 'hang', partial });
export const script = (entries: MockScriptEntry[]): MockStep[] =>
  entries.map((e) => ('parts' in e ? e : { parts: [e] }));

export interface MockModelOptions {
  provider?: string;
  modelId?: string;
  /** Split text/reasoning into chunks of this many characters (streaming simulation). */
  chunkSize?: number;
  /** Delay between chunks, ms. */
  chunkDelayMs?: number;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

function chunks(s: string, size: number): string[] {
  if (s.length === 0) return [];
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
  return out;
}

function failureError(f: Exclude<MockFailure, { kind: 'hang' }>): Error {
  const url = 'https://mock.invalid/v1/chat';
  if (f.kind === 'network') return new TypeError('fetch failed');
  if (f.kind === 'context-length') {
    return new APICallError({
      message: "This model's maximum context length is 1000 tokens (context_length_exceeded).",
      url,
      requestBodyValues: {},
      statusCode: 400,
      responseBody: '{"error":{"code":"context_length_exceeded"}}',
      isRetryable: false,
    });
  }
  if (f.kind === 'auth') {
    return new APICallError({
      message: 'invalid x-api-key',
      url,
      requestBodyValues: {},
      statusCode: f.status,
      isRetryable: false,
    });
  }
  const headers: Record<string, string> = {};
  if (f.retryAfterSeconds !== undefined) headers['retry-after'] = String(f.retryAfterSeconds);
  return new APICallError({
    message: f.status === 429 ? 'Rate limit exceeded' : `Server error ${f.status}`,
    url,
    requestBodyValues: {},
    statusCode: f.status,
    responseHeaders: headers,
    isRetryable: true,
  });
}

export class MockLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = 'v4' as const;
  readonly provider: string;
  readonly modelId: string;
  readonly supportedUrls = {};
  /** Every call's options, in order, for assertions (prompt, tools, reasoning…). */
  readonly calls: LanguageModelV4CallOptions[] = [];
  readonly #steps: MockStep[];
  readonly #opts: MockModelOptions;
  #next = 0;

  constructor(steps: MockScriptEntry[], options: MockModelOptions = {}) {
    this.#steps = script(steps);
    this.#opts = options;
    this.provider = options.provider ?? 'mock';
    this.modelId = options.modelId ?? 'mock-model';
  }

  /** Steps not yet played. */
  get remaining(): number {
    return this.#steps.length - this.#next;
  }

  async doGenerate(): Promise<never> {
    throw new Error('MockLanguageModel only supports streaming (SamCode always streams).');
  }

  async doStream(options: LanguageModelV4CallOptions) {
    this.calls.push(options);
    const current = this.#steps[this.#next++];
    if (current === undefined) {
      throw new Error(`Mock script exhausted after ${this.#steps.length} step(s).`);
    }
    if (current.failure !== undefined && current.failure.kind !== 'hang') throw failureError(current.failure);
    const parts = this.#parts(current);
    const signal = options.abortSignal;
    const { chunkDelayMs = 0 } = this.#opts;
    const hangs = current.failure?.kind === 'hang';
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async start(controller) {
        try {
          for (const p of parts) {
            if (chunkDelayMs > 0 && (p.type === 'text-delta' || p.type === 'reasoning-delta')) {
              await sleep(chunkDelayMs, signal);
            }
            controller.enqueue(p);
          }
          if (hangs) await sleep(3_600_000, signal);
          controller.close();
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return { stream, request: { body: {} } };
  }

  #parts(s: MockStep): LanguageModelV4StreamPart[] {
    const size = this.#opts.chunkSize ?? 8;
    const callIndex = this.#next;
    const out: LanguageModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'response-metadata', id: `mock-resp-${callIndex}`, modelId: this.modelId, timestamp: new Date(0) },
    ];
    let toolCalls = 0;
    s.parts.forEach((p, i) => {
      const id = `${callIndex}-${i}`;
      if (p.kind === 'text' || p.kind === 'reasoning') {
        const kind = p.kind;
        out.push({ type: `${kind}-start`, id } as LanguageModelV4StreamPart);
        for (const c of chunks(p.text, size))
          out.push({ type: `${kind}-delta`, id, delta: c } as LanguageModelV4StreamPart);
        out.push({ type: `${kind}-end`, id } as LanguageModelV4StreamPart);
        return;
      }
      toolCalls++;
      const callId = p.id ?? `call_mock_${callIndex}_${i}`;
      const input = p.kind === 'tool-call' ? JSON.stringify(p.input) : p.rawInput;
      out.push({ type: 'tool-input-start', id: callId, toolName: p.name });
      out.push({ type: 'tool-input-delta', id: callId, delta: input });
      out.push({ type: 'tool-input-end', id: callId });
      out.push({ type: 'tool-call', toolCallId: callId, toolName: p.name, input });
    });
    if (s.failure?.kind === 'hang') {
      if (s.failure.partial !== undefined) {
        const id = `${callIndex}-partial`;
        out.push({ type: 'text-start', id });
        for (const c of chunks(s.failure.partial, size)) out.push({ type: 'text-delta', id, delta: c });
      }
      return out; // never finishes
    }
    const u = s.usage ?? { input: 100, output: 20 };
    const usage: LanguageModelV4Usage = {
      inputTokens: {
        total: u.input,
        noCache: u.input - (u.cacheRead ?? 0) - (u.cacheWrite ?? 0),
        cacheRead: u.cacheRead,
        cacheWrite: u.cacheWrite,
      },
      outputTokens: { total: u.output, text: u.output - (u.reasoning ?? 0), reasoning: u.reasoning },
    };
    const finish = s.finish ?? (toolCalls > 0 ? 'tool-calls' : 'stop');
    out.push({ type: 'finish', usage, finishReason: { unified: finish, raw: finish } });
    return out;
  }
}
