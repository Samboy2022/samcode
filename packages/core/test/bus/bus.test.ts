import { describe, expect, it, vi } from 'vitest';
import { EventBus, matchesFilter } from '../../src/bus/bus.js';
import type { SamCodeEvent } from '../../src/bus/events.js';
import type { Logger } from '../../src/util/logger.js';

const fixedNow = () => new Date('2026-12-14T10:00:00.000Z');

function silentLogger(): Logger & { error: ReturnType<typeof vi.fn> } {
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: () => logger };
  return logger;
}

describe('EventBus', () => {
  it('emit builds { type, sessionId?, at, data } and returns it', () => {
    const bus = new EventBus({ now: fixedNow });
    const seen: SamCodeEvent[] = [];
    bus.subscribe({}, (e) => seen.push(e));

    const withSession = bus.emit('config.changed', { keys: ['theme'] }, { sessionId: 'ses_1' });
    const without = bus.emit('compaction.started', {});

    expect(withSession).toEqual({
      type: 'config.changed',
      sessionId: 'ses_1',
      at: '2026-12-14T10:00:00.000Z',
      data: { keys: ['theme'] },
    });
    expect('sessionId' in without).toBe(false);
    expect(seen).toEqual([withSession, without]);
  });

  it('filters by sessionId and by types', () => {
    const bus = new EventBus({ now: fixedNow });
    const bySession: string[] = [];
    const byType: string[] = [];
    bus.subscribe({ sessionId: 'ses_a' }, (e) => bySession.push(`${e.type}@${e.sessionId}`));
    bus.subscribe({ types: ['tool.started'] }, (e) => byType.push(`${e.type}@${e.sessionId}`));

    bus.emit('tool.started', { messageId: 'm', callId: 'c' }, { sessionId: 'ses_a' });
    bus.emit('tool.started', { messageId: 'm', callId: 'c' }, { sessionId: 'ses_b' });
    bus.emit('config.changed', { keys: [] }, { sessionId: 'ses_a' });

    expect(bySession).toEqual(['tool.started@ses_a', 'config.changed@ses_a']);
    expect(byType).toEqual(['tool.started@ses_a', 'tool.started@ses_b']);
  });

  it('an event without sessionId does not match a session filter', () => {
    const event: SamCodeEvent = { type: 'config.changed', at: 'x', data: { keys: [] } };
    expect(matchesFilter({ sessionId: 's' }, event)).toBe(false);
    expect(matchesFilter({}, event)).toBe(true);
  });

  it('unsubscribe stops delivery', () => {
    const bus = new EventBus();
    const cb = vi.fn();
    const off = bus.subscribe({}, cb);
    bus.emit('compaction.started', {});
    off();
    off(); // idempotent
    bus.emit('compaction.started', {});
    expect(cb).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount).toBe(0);
  });

  describe('ordering', () => {
    it('events emitted from inside a listener are delivered after the current event reaches everyone', () => {
      const bus = new EventBus();
      const log: string[] = [];
      bus.subscribe({}, (e) => {
        log.push(`A:${e.type}`);
        if (e.type === 'turn.completed') bus.emit('session.updated', { session: {} as never });
      });
      bus.subscribe({}, (e) => log.push(`B:${e.type}`));

      bus.emit('turn.completed', { turnId: 't', state: 'done' });

      // Without queueing B would see session.updated before turn.completed.
      expect(log).toEqual(['A:turn.completed', 'B:turn.completed', 'A:session.updated', 'B:session.updated']);
    });

    it('every subscriber sees the same global order', () => {
      const bus = new EventBus();
      const a: string[] = [];
      const b: string[] = [];
      bus.subscribe({}, (e) => {
        a.push(e.type);
        if (e.type === 'message.created') {
          bus.emit('message.part.delta', { messageId: 'm', index: 0, kind: 'text', text: 'hi' });
          bus.emit('message.completed', { message: {} as never });
        }
      });
      bus.subscribe({}, (e) => b.push(e.type));
      bus.emit('message.created', { message: {} as never });
      expect(a).toEqual(['message.created', 'message.part.delta', 'message.completed']);
      expect(b).toEqual(a);
    });

    it('a subscriber added during delivery starts with the next event', () => {
      const bus = new EventBus();
      const late = vi.fn();
      bus.subscribe({}, () => {
        if (bus.listenerCount === 1) bus.subscribe({}, late);
      });
      bus.emit('compaction.started', {});
      expect(late).not.toHaveBeenCalled();
      bus.emit('compaction.started', {});
      expect(late).toHaveBeenCalledTimes(1);
    });

    it('a subscriber removed during delivery gets nothing more', () => {
      const bus = new EventBus();
      const second = vi.fn();
      let offSecond = () => {};
      bus.subscribe({}, () => offSecond());
      offSecond = bus.subscribe({}, second);
      bus.emit('compaction.started', {});
      expect(second).not.toHaveBeenCalled();
    });
  });

  it('a throwing listener is logged and does not stop the others', () => {
    const logger = silentLogger();
    const bus = new EventBus({ logger });
    const after = vi.fn();
    bus.subscribe({}, () => {
      throw new Error('boom');
    });
    bus.subscribe({}, after);
    bus.emit('compaction.started', {});
    expect(after).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith('event listener threw', {
      eventType: 'compaction.started',
      err: 'Error: boom',
    });
    // The bus still works afterwards.
    bus.emit('compaction.started', {});
    expect(after).toHaveBeenCalledTimes(2);
  });
});
