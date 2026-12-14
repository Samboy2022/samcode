import type { SamCodeEvent } from '@samcode-code/core';
import { describe, expect, it } from 'vitest';
import { createEventBatcher, subscribeBatched } from '../../src/client/in-process.js';
import { ev, FakeClient } from '../helpers.js';

function manualTimers() {
  const pending: (() => void)[] = [];
  return {
    pending,
    timers: {
      setTimeout: (fn: () => void) => pending.push(fn),
      clearTimeout: (h: unknown) => {
        pending[(h as number) - 1] = () => undefined;
      },
    },
    fire: () => {
      for (const f of pending.splice(0)) f();
    },
  };
}

const delta = (text: string) => ev('message.part.delta', { messageId: 'a', index: 0, kind: 'text', text });

describe('event batching', () => {
  it('delivers a burst of events as one batch per frame', () => {
    const batches: SamCodeEvent[][] = [];
    const t = manualTimers();
    const b = createEventBatcher((e) => batches.push(e), { timers: t.timers });
    for (let i = 0; i < 100; i++) b.push(delta(String(i)));
    expect(batches).toHaveLength(0);
    t.fire();
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(100);
  });

  it('flushes permission asks and turn ends at once; unsubscribe stops delivery', () => {
    const client = new FakeClient();
    const batches: SamCodeEvent[][] = [];
    const t = manualTimers();
    const off = subscribeBatched(client.asCore(), (e) => batches.push(e), { timers: t.timers });
    client.emit(delta('a'), ev('permission.asked', { requestId: 'r', callId: 'c', tool: 'bash', input: {} }));
    expect(batches.map((b) => b.map((e) => e.type))).toEqual([['message.part.delta', 'permission.asked']]);
    off();
    client.emit(ev('turn.completed', { turnId: 't', state: 'done' }));
    expect(batches).toHaveLength(1);
  });
});
