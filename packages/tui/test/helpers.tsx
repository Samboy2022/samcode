/** Test doubles: a scripted `CoreAPI`, TTY-like streams and event builders. */
import { EventEmitter } from 'node:events';
import type {
  CoreAPI,
  EventFilter,
  Message,
  ModelInfo,
  ModelRef,
  PermissionAnswer,
  SamCodeEvent,
  SamCodeEventDataMap,
  SamCodeEventType,
  ToolCallPart,
  UserInput,
} from '@samcode-code/core';
import type { ReactNode } from 'react';
import { ThemeProvider, themeContextValue } from '../src/theme/context.js';
import { loadTheme } from '../src/theme/engine.js';

export function ev<T extends SamCodeEventType>(type: T, data: SamCodeEventDataMap[T], sessionId = 's1'): SamCodeEvent {
  return { type, data, sessionId, at: '2026-12-14T10:00:00.000Z' } as SamCodeEvent;
}

export function message(id: string, role: Message['role'], text = ''): Message {
  return {
    id,
    sessionId: 's1',
    role,
    createdAt: '2026-12-14T10:00:00.000Z',
    agent: 'build',
    parts: text ? [{ type: 'text', text }] : [],
  };
}

export function toolPart(
  callId: string,
  tool: string,
  input: unknown,
  state: ToolCallPart['state'] = 'requested',
  extra: Partial<ToolCallPart> = {},
): ToolCallPart {
  return { type: 'tool_call', callId, tool, input, state, ...extra };
}

export const MODELS: ModelInfo[] = [
  'openrouter/deepseek/deepseek-v4-flash',
  'anthropic/claude-sonnet-5-5',
  'openai/gpt-5.2',
].map((ref, i) => {
  const [provider = '', ...rest] = ref.split('/');
  return {
    ref: ref as ModelRef,
    provider,
    id: rest.join('/'),
    name: rest.join('/'),
    family: 'other',
    context: 128000,
    maxOutput: 8000,
    cost: { input: i, output: i * 4 },
    capabilities: { tools: true, vision: false, reasoning: false, promptCaching: false, pdf: false, webSearch: false },
    ...(i === 0 ? { free: true } : {}),
  } as ModelInfo;
});

/** A `CoreAPI` whose events come from the test (`emit`) and which records calls. */
export class FakeClient {
  readonly calls: { method: string; args: unknown[] }[] = [];
  #subs: { filter: EventFilter; fn: (e: SamCodeEvent) => void }[] = [];
  /** Events to emit when `prompt` is called. */
  onPrompt?: (input: UserInput) => void;

  emit(...events: SamCodeEvent[]): void {
    for (const e of events) {
      for (const s of [...this.#subs]) if (!s.filter.types || s.filter.types.includes(e.type)) s.fn(e);
    }
  }
  subscribe(filter: EventFilter, fn: (e: SamCodeEvent) => void): () => void {
    const sub = { filter, fn };
    this.#subs.push(sub);
    return () => {
      this.#subs = this.#subs.filter((s) => s !== sub);
    };
  }
  async createSession(o: { cwd: string; model: ModelRef }) {
    this.calls.push({ method: 'createSession', args: [o] });
    return { id: 's1', model: o.model };
  }
  async prompt(sessionId: string, input: UserInput) {
    this.calls.push({ method: 'prompt', args: [sessionId, input] });
    this.onPrompt?.(input);
    return { sessionId, turnId: 't1' };
  }
  async setModel(sessionId: string, ref: ModelRef) {
    this.calls.push({ method: 'setModel', args: [sessionId, ref] });
  }
  async listModels() {
    return MODELS;
  }
  async interrupt(sessionId: string) {
    this.calls.push({ method: 'interrupt', args: [sessionId] });
  }
  async answerPermission(requestId: string, answer: PermissionAnswer) {
    this.calls.push({ method: 'answerPermission', args: [requestId, answer] });
  }
  async answerQuestion(requestId: string, answer: string) {
    this.calls.push({ method: 'answerQuestion', args: [requestId, answer] });
  }
  async getConfig() {
    return {};
  }
  asCore(): CoreAPI {
    return this as unknown as CoreAPI;
  }
  called(method: string) {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }
}

/** Stdout that looks like an 80-column TTY and keeps every write. */
export class FakeStdout extends EventEmitter {
  isTTY = true;
  columns = 80;
  rows = 24;
  writes: string[] = [];
  write = (s: string): boolean => {
    this.writes.push(s);
    return true;
  };
  get output(): string {
    return this.writes.join('');
  }
}

export class FakeStdin extends EventEmitter {
  isTTY = true;
  #data: string | null = null;
  write(data: string): void {
    this.#data = data;
    this.emit('readable');
    this.emit('data', data);
  }
  read = (): string | null => {
    const d = this.#data;
    this.#data = null;
    return d;
  };
  setEncoding(): void {}
  setRawMode(): void {}
  resume(): void {}
  pause(): void {}
  ref(): void {}
  unref(): void {}
}

export function Themed(props: { children: ReactNode }) {
  const { theme } = loadTheme('samcode-dark', { depth: 'none', background: 'dark' });
  return <ThemeProvider value={themeContextValue(theme, { reducedMotion: true })}>{props.children}</ThemeProvider>;
}

/** Let React and Ink flush (state updates, effects, throttled renders). */
export async function tick(ms = 20): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

/** Strip ANSI escapes. */
export function plain(s: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching escape sequences is the point
  return s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g, '');
}
