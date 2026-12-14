/** Pending `ask_user` questions ([S08] §2, [S05] §4 `answerQuestion`). */
import type { Question } from '../tool/types.js';
import { RequestBroker } from '../util/request-broker.js';

export interface QuestionRequest extends Question {
  requestId: string;
}

export class QuestionBroker extends RequestBroker<string | string[]> {
  constructor() {
    super('question');
  }

  /** For the runner's `askUser` option. */
  readonly ask = (q: QuestionRequest): Promise<string | string[]> => this.wait(q.requestId);

  override cancel(requestId: string): void {
    super.cancel(requestId, '');
  }
}
