/**
 * The TUI's link to core ([S04] S6.1 AC3): only the `CoreAPI` interface and core types. The CLI
 * builds an `InProcessCoreClient` (one process, [S05] §8) and passes it in; `--attach` (Task 7.1)
 * will pass an HTTP client with the same interface.
 *
 * Streaming arrives as many small events; `subscribeBatched` hands them over at most every
 * `intervalMs` (default 33 ms, ≤ 30 renders per second, [S11] §1).
 */
import type { CoreAPI, SamCodeEvent, SamCodeEventType } from '@samcode-code/core';

export type CoreClient = CoreAPI;

/** Default batch interval: 33 ms ≈ 30 frames per second. */
export const FRAME_MS = 33;

export interface Scheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const realTimers: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/**
 * Collects events and calls `flush` with the batch. The first event of a quiet period is delivered
 * after `intervalMs`, so a burst of deltas becomes one render. Returns a `stop` function.
 */
export function createEventBatcher(
  flush: (events: SamCodeEvent[]) => void,
  o: { intervalMs?: number; timers?: Scheduler } = {},
): { push: (e: SamCodeEvent) => void; flushNow: () => void; stop: () => void } {
  const timers = o.timers ?? realTimers;
  const interval = o.intervalMs ?? FRAME_MS;
  let queue: SamCodeEvent[] = [];
  let handle: unknown;
  const flushNow = (): void => {
    if (handle !== undefined) timers.clearTimeout(handle);
    handle = undefined;
    if (queue.length === 0) return;
    const batch = queue;
    queue = [];
    flush(batch);
  };
  return {
    push(e) {
      queue.push(e);
      if (handle === undefined) handle = timers.setTimeout(flushNow, interval);
    },
    flushNow,
    stop() {
      if (handle !== undefined) timers.clearTimeout(handle);
      handle = undefined;
      queue = [];
    },
  };
}

/** Events the main view reduces ([S05] §6). */
export const UI_EVENT_TYPES: readonly SamCodeEventType[] = [
  'message.created',
  'message.part.delta',
  'message.completed',
  'tool.requested',
  'tool.started',
  'tool.output',
  'tool.completed',
  'permission.asked',
  'permission.answered',
  'question.asked',
  'todo.updated',
  'cost.updated',
  'compaction.completed',
  'session.updated',
  'turn.completed',
  'turn.failed',
  'config.changed',
  'error',
];

/** Subscribe to the UI events, batched per frame. Returns an unsubscribe function. */
export function subscribeBatched(
  client: CoreClient,
  onBatch: (events: SamCodeEvent[]) => void,
  o: { intervalMs?: number; timers?: Scheduler } = {},
): () => void {
  const batcher = createEventBatcher(onBatch, o);
  const off = client.subscribe({ types: [...UI_EVENT_TYPES] }, (e) => {
    batcher.push(e);
    // Dialogs and turn ends should not wait for the next frame.
    if (e.type === 'permission.asked' || e.type === 'question.asked' || e.type.startsWith('turn.')) batcher.flushNow();
  });
  return () => {
    off();
    batcher.stop();
  };
}
