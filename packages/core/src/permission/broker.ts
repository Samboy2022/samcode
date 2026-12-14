/**
 * Pending permission asks ([S08] §3.2, [S05] §4 `answerPermission`): the runner's `askPermission`
 * waits here until a client answers by request id. Dispatch shows asks one at a time per session.
 */
import type { PermissionAnswer } from '../api/types.js';
import { SamCodeError } from '../util/errors.js';

export interface AskRequest {
  requestId: string;
  callId: string;
  tool: string;
  input: unknown;
  suggestedPattern?: string;
}

export class PermissionBroker {
  readonly #pending = new Map<string, (answer: PermissionAnswer) => void>();

  /** For the runner's `askPermission` option. */
  readonly ask = (req: AskRequest): Promise<PermissionAnswer> =>
    new Promise((resolve) => {
      this.#pending.set(req.requestId, resolve);
    });

  answer(requestId: string, answer: PermissionAnswer): void {
    const resolve = this.#pending.get(requestId);
    if (resolve === undefined) {
      throw new SamCodeError('PERMISSION_REQUEST_NOT_FOUND', `No pending permission request ${requestId}.`);
    }
    this.#pending.delete(requestId);
    resolve(answer);
  }

  /** Drop a request whose turn was interrupted (it is answered with a denial nobody sees). */
  cancel(requestId: string): void {
    const resolve = this.#pending.get(requestId);
    this.#pending.delete(requestId);
    resolve?.({ answer: 'deny' });
  }

  get pending(): string[] {
    return [...this.#pending.keys()];
  }
}
