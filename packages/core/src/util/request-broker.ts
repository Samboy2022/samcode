/**
 * Requests that wait for a client's answer by id: permission asks ([S08] §3.2) and `ask_user`
 * questions ([S08] §2). The runner waits on `wait`; `CoreAPI.answer*` calls `answer`.
 */
import { SamCodeError } from './errors.js';

export class RequestBroker<A> {
  readonly #pending = new Map<string, (answer: A) => void>();
  readonly #kind: string;

  constructor(kind: string) {
    this.#kind = kind;
  }

  wait(requestId: string): Promise<A> {
    return new Promise((resolve) => {
      this.#pending.set(requestId, resolve);
    });
  }

  answer(requestId: string, answer: A): void {
    const resolve = this.#pending.get(requestId);
    if (resolve === undefined) {
      throw new SamCodeError('REQUEST_NOT_FOUND', `No pending ${this.#kind} request ${requestId}.`);
    }
    this.#pending.delete(requestId);
    resolve(answer);
  }

  /** Drop a request whose turn was interrupted; it resolves with `fallback`, which nobody sees. */
  cancel(requestId: string, fallback: A): void {
    const resolve = this.#pending.get(requestId);
    this.#pending.delete(requestId);
    resolve?.(fallback);
  }

  get pending(): string[] {
    return [...this.#pending.keys()];
  }
}
