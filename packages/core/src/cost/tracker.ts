/**
 * `CostTracker` ([S09] §8, [S04] S3.6). Prices each step's usage with the catalogue (USD per 1M
 * tokens, cache reads/writes at their own price) and appends one line per step to
 * `<state>/usage-YYYY-MM.jsonl`, so day and month totals survive restarts. Unknown price → `null`
 * cost (shown as `—`), tokens still counted.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelInfo, ModelRef, Usage } from '../api/types.js';
import { isPriceUnknown } from '../provider/custom.js';

/** A model's catalogue price (USD per 1M tokens) and its `free` flag. */
export type Price = Pick<ModelInfo, 'cost' | 'free'>;

/**
 * USD for one step. `usage.input` is the total prompt size (AI SDK: no-cache + cache read + cache
 * write); reasoning tokens are part of `output`. Cache prices fall back to the input price.
 */
export function stepCostUsd(usage: Usage, price: Price | undefined): number | undefined {
  if (price === undefined || isPriceUnknown(price)) return undefined;
  const p = price.cost;
  const fresh = Math.max(usage.input - usage.cacheRead - usage.cacheWrite, 0);
  const usd =
    fresh * p.input +
    usage.cacheRead * (p.cacheRead ?? p.input) +
    usage.cacheWrite * (p.cacheWrite ?? p.input) +
    usage.output * p.output;
  return usd / 1_000_000;
}

export interface UsageLine {
  v: 1;
  at: string;
  sessionId: string;
  turnId: string;
  model: ModelRef;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  /** null = price unknown. */
  costUsd: number | null;
}

export interface CostTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  costUsd: number;
  /** Models whose price is unknown (their tokens are counted, their cost is not). */
  unpriced: ModelRef[];
}

export interface CostTrackerOptions {
  /** `paths.state`. */
  stateDir: string;
  price: (model: ModelRef) => Price | undefined;
  now?: () => Date;
}

function emptyTotals(): CostTotals {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd: 0, unpriced: [] };
}

function add(t: CostTotals, l: UsageLine): CostTotals {
  t.input += l.input;
  t.output += l.output;
  t.cacheRead += l.cacheRead;
  t.cacheWrite += l.cacheWrite;
  t.reasoning += l.reasoning;
  if (l.costUsd === null) {
    if (!t.unpriced.includes(l.model)) t.unpriced.push(l.model);
  } else t.costUsd += l.costUsd;
  return t;
}

export class CostTracker {
  readonly #o: CostTrackerOptions;

  constructor(options: CostTrackerOptions) {
    this.#o = options;
  }

  fileFor(date: Date): string {
    return join(this.#o.stateDir, `usage-${date.toISOString().slice(0, 7)}.jsonl`);
  }

  /** Price one step, append it to the month's usage file and return the usage with `costUsd` filled. */
  record(step: { sessionId: string; turnId: string; model: ModelRef; usage: Usage }): Usage & { priced: boolean } {
    const now = this.#o.now?.() ?? new Date();
    const cost = stepCostUsd(step.usage, this.#o.price(step.model));
    const line: UsageLine = {
      v: 1,
      at: now.toISOString(),
      sessionId: step.sessionId,
      turnId: step.turnId,
      model: step.model,
      input: step.usage.input,
      output: step.usage.output,
      cacheRead: step.usage.cacheRead,
      cacheWrite: step.usage.cacheWrite,
      reasoning: step.usage.reasoning,
      costUsd: cost ?? null,
    };
    mkdirSync(this.#o.stateDir, { recursive: true });
    appendFileSync(this.fileFor(now), `${JSON.stringify(line)}\n`, { mode: 0o600 });
    return { ...step.usage, costUsd: cost ?? 0, priced: cost !== undefined };
  }

  /** Lines of one month (`YYYY-MM`); a cut or invalid line is skipped. */
  lines(month: string): UsageLine[] {
    const file = join(this.#o.stateDir, `usage-${month}.jsonl`);
    if (!existsSync(file)) return [];
    const out: UsageLine[] = [];
    for (const raw of readFileSync(file, 'utf8').split('\n')) {
      if (raw.trim() === '') continue;
      try {
        const l = JSON.parse(raw) as UsageLine;
        if (l.v === 1 && typeof l.at === 'string') out.push(l);
      } catch {
        // crash mid-write: ignore
      }
    }
    return out;
  }

  totals(
    filter: { sessionId?: string; turnId?: string; day?: string; month?: string; model?: ModelRef } = {},
  ): CostTotals {
    const now = this.#o.now?.() ?? new Date();
    const month = filter.month ?? filter.day?.slice(0, 7) ?? now.toISOString().slice(0, 7);
    return this.lines(month)
      .filter(
        (l) =>
          (filter.sessionId === undefined || l.sessionId === filter.sessionId) &&
          (filter.turnId === undefined || l.turnId === filter.turnId) &&
          (filter.day === undefined || l.at.startsWith(filter.day)) &&
          (filter.model === undefined || l.model === filter.model),
      )
      .reduce(add, emptyTotals());
  }

  /** Totals per model (for `/cost`). */
  byModel(filter: { sessionId?: string; day?: string; month?: string } = {}): Record<ModelRef, CostTotals> {
    const now = this.#o.now?.() ?? new Date();
    const month = filter.month ?? filter.day?.slice(0, 7) ?? now.toISOString().slice(0, 7);
    const out: Record<string, CostTotals> = {};
    for (const l of this.lines(month)) {
      if (filter.sessionId !== undefined && l.sessionId !== filter.sessionId) continue;
      if (filter.day !== undefined && !l.at.startsWith(filter.day)) continue;
      out[l.model] = add(out[l.model] ?? emptyTotals(), l);
    }
    return out as Record<ModelRef, CostTotals>;
  }
}
