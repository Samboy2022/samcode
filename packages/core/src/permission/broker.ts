/**
 * Pending permission asks ([S08] §3.2, [S05] §4 `answerPermission`): the runner's `askPermission`
 * waits here until a client answers by request id. Dispatch shows asks one at a time per session.
 */
import type { PermissionAnswer } from '../api/types.js';
import { RequestBroker } from '../util/request-broker.js';

export interface AskRequest {
  requestId: string;
  callId: string;
  tool: string;
  input: unknown;
  suggestedPattern?: string;
}

export class PermissionBroker extends RequestBroker<PermissionAnswer> {
  constructor() {
    super('permission');
  }

  /** For the runner's `askPermission` option. */
  readonly ask = (req: AskRequest): Promise<PermissionAnswer> => this.wait(req.requestId);

  override cancel(requestId: string): void {
    super.cancel(requestId, { answer: 'deny' });
  }
}
