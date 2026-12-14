/**
 * Typed pub/sub for `SamCodeEvent` ([S05] §4 `EventBus`, §6). The SSE endpoint (Phase 7) and the
 * in-process client both read from it.
 *
 * Ordering guarantee: every subscriber sees events in the same global order they were emitted.
 * If a listener emits while an event is being delivered, the new event is queued and delivered
 * after the current one has reached every subscriber (no nested, out-of-order delivery).
 */
import type { Logger } from '../util/logger.js';
import type {
  EventFilter,
  SamCodeEvent,
  SamCodeEventDataMap,
  SamCodeEventOf,
  SamCodeEventType,
  Unsubscribe,
} from './events.js';

export type EventListener = (event: SamCodeEvent) => void;

export interface EventBusOptions {
  /** Clock for the `at` field, injectable for tests. */
  now?: () => Date;
  /** Where listener exceptions are reported. A throwing listener never stops delivery to others. */
  logger?: Logger;
}

interface Subscription {
  filter: EventFilter;
  listener: EventListener;
  active: boolean;
}

export function matchesFilter(filter: EventFilter, event: SamCodeEvent): boolean {
  if (filter.sessionId !== undefined && event.sessionId !== filter.sessionId) return false;
  if (filter.types !== undefined && !filter.types.includes(event.type)) return false;
  return true;
}

export class EventBus {
  readonly #subs = new Set<Subscription>();
  readonly #queue: SamCodeEvent[] = [];
  #draining = false;
  readonly #now: () => Date;
  readonly #logger: Logger | undefined;

  constructor(options: EventBusOptions = {}) {
    this.#now = options.now ?? (() => new Date());
    this.#logger = options.logger;
  }

  /** Listen to events that match `filter` (`{}` = everything). Returns a function that stops listening. */
  subscribe(filter: EventFilter, listener: EventListener): Unsubscribe {
    const sub: Subscription = { filter, listener, active: true };
    this.#subs.add(sub);
    return () => {
      sub.active = false;
      this.#subs.delete(sub);
    };
  }

  /** Build an event (stamping `at`) and publish it. Returns the event. */
  emit<T extends SamCodeEventType>(
    type: T,
    data: SamCodeEventDataMap[T],
    options: { sessionId?: string } = {},
  ): SamCodeEventOf<T> {
    const event = { type, at: this.#now().toISOString(), data } as SamCodeEventOf<T>;
    if (options.sessionId !== undefined) event.sessionId = options.sessionId;
    this.publish(event);
    return event;
  }

  /** Publish an already-built event. */
  publish(event: SamCodeEvent): void {
    this.#queue.push(event);
    if (this.#draining) return;
    this.#draining = true;
    try {
      for (let next = this.#queue.shift(); next !== undefined; next = this.#queue.shift()) this.#deliver(next);
    } finally {
      this.#draining = false;
      this.#queue.length = 0;
    }
  }

  /** Number of active subscriptions. */
  get listenerCount(): number {
    return this.#subs.size;
  }

  #deliver(event: SamCodeEvent): void {
    // Snapshot: subscribers added during delivery start with the next event.
    for (const sub of [...this.#subs]) {
      if (!sub.active || !matchesFilter(sub.filter, event)) continue;
      try {
        sub.listener(event);
      } catch (err) {
        this.#logger?.error('event listener threw', { eventType: event.type, err: String(err) });
      }
    }
  }
}
