/**
 * Spending limits ([S09] §8, [S10] `budget`): `budget.session` and `budget.daily` in USD.
 * Warn once at 80 %, stop at 100 % (turn state `budget_exceeded`).
 */
import type { CostTracker } from './tracker.js';

export const BUDGET_WARN_SHARE = 0.8;

export interface BudgetLimits {
  session?: number | null;
  daily?: number | null;
}

export type BudgetStatus =
  | { state: 'ok' }
  | { state: 'warn' | 'exceeded'; which: 'session' | 'daily'; spentUsd: number; limitUsd: number };

export class BudgetGuard {
  readonly #limits: BudgetLimits;
  readonly #tracker: CostTracker | undefined;
  readonly #now: () => Date;
  readonly #warned = new Set<string>();

  constructor(limits: BudgetLimits, opts: { tracker?: CostTracker; now?: () => Date } = {}) {
    this.#limits = limits;
    this.#tracker = opts.tracker;
    this.#now = opts.now ?? (() => new Date());
  }

  /** `sessionSpentUsd`: the session's total so far. Daily spend comes from the usage file (all sessions). */
  check(sessionId: string, sessionSpentUsd: number): BudgetStatus {
    const found: Exclude<BudgetStatus, { state: 'ok' }>[] = [];
    const { session, daily } = this.#limits;
    const day = this.#now().toISOString().slice(0, 10);
    if (session) this.#push(found, 'session', sessionSpentUsd, session);
    if (daily && this.#tracker) this.#push(found, 'daily', this.#tracker.totals({ day }).costUsd, daily);
    const exceeded = found.find((s) => s.state === 'exceeded');
    if (exceeded) return exceeded;
    // Each warning is given once per session (session limit) or per day (daily limit).
    for (const s of found) {
      const key = s.which === 'session' ? `session:${sessionId}` : `daily:${day}`;
      if (this.#warned.has(key)) continue;
      this.#warned.add(key);
      return s;
    }
    return { state: 'ok' };
  }

  #push(
    out: Exclude<BudgetStatus, { state: 'ok' }>[],
    which: 'session' | 'daily',
    spentUsd: number,
    limitUsd: number,
  ): void {
    if (spentUsd >= limitUsd) out.push({ state: 'exceeded', which, spentUsd, limitUsd });
    else if (spentUsd >= limitUsd * BUDGET_WARN_SHARE) out.push({ state: 'warn', which, spentUsd, limitUsd });
  }
}

const usd = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;

export function budgetNote(s: Exclude<BudgetStatus, { state: 'ok' }>): string {
  const what = s.which === 'session' ? 'session budget' : 'daily budget';
  const key = s.which === 'session' ? 'budget.session' : 'budget.daily';
  if (s.state === 'warn') {
    return `${Math.round(BUDGET_WARN_SHARE * 100)} % of the ${what} used (${usd(s.spentUsd)} of ${usd(s.limitUsd)}).`;
  }
  return `Stopped: the ${what} is used up (${usd(s.spentUsd)} of ${usd(s.limitUsd)}). Raise ${key} in your config to continue.`;
}
