/**
 * `PermissionEngine` ([S08] §3). **Temporary stub (Task 2.8)**: the rule engine, modes, hard
 * denies and the ask dialog arrive in Task 3.5. The interface is the real one, and every tool call
 * already goes through `check()` (golden rule 1).
 *
 * The stub answers with one fixed decision: `allow` only when explicitly configured (headless test
 * mode / `--permission-default allow`), otherwise `deny` (headless default, [S08] §3.2) or `ask`.
 */
import type { PermissionSubject } from '../tool/types.js';

export type PermissionDecision =
  | { decision: 'allow' }
  | { decision: 'deny'; reason: string }
  | { decision: 'ask'; suggestedPattern?: string };

export interface PermissionCheck {
  tool: string;
  subject: PermissionSubject;
  input: unknown;
  sessionId: string;
}

export interface PermissionEngine {
  check(call: PermissionCheck): Promise<PermissionDecision>;
}

export class StubPermissionEngine implements PermissionEngine {
  constructor(readonly fallback: 'allow' | 'deny' | 'ask' = 'deny') {}

  async check(call: PermissionCheck): Promise<PermissionDecision> {
    if (this.fallback === 'allow') return { decision: 'allow' };
    if (this.fallback === 'ask') return { decision: 'ask', suggestedPattern: call.subject.value };
    return { decision: 'deny', reason: 'Denied: no user is available to approve this (--permission-default deny).' };
  }
}
