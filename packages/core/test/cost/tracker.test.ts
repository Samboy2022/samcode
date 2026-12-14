import { describe, expect, it } from 'vitest';
import type { Usage } from '../../src/api/types.js';
import { formatCost } from '../../src/cost/format.js';
import { CostTracker, type Price, stepCostUsd } from '../../src/cost/tracker.js';
import { harness } from '../agent/harness.js';
import { tempProject } from '../fixtures.js';
import { step, text, toolCall } from '../mock-model.js';

const usage = (u: Partial<Usage>): Usage => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  reasoning: 0,
  costUsd: 0,
  ...u,
});
const sonnet: Price = { cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } };

describe('S3.6 AC1: cost maths incl. cache', () => {
  it('usage × catalogue price, cache reads/writes at their own price', () => {
    const u = usage({ input: 1_000_000, cacheRead: 400_000, cacheWrite: 100_000, output: 200_000, reasoning: 50_000 });
    // fresh 500k × $3 + 400k × $0.30 + 100k × $3.75 + 200k × $15 (reasoning is inside output)
    expect(stepCostUsd(u, sonnet)).toBeCloseTo(1.5 + 0.12 + 0.375 + 3.0, 10);
    expect(stepCostUsd(usage({ input: 1000, cacheRead: 1000 }), { cost: { input: 2, output: 8 } })).toBeCloseTo(
      0.002,
      10,
    );
    expect(stepCostUsd(usage({ input: 500, output: 500 }), { cost: { input: 0, output: 0 }, free: true })).toBe(0);
    expect(stepCostUsd(usage({ input: 500 }), { cost: { input: 0, output: 0 } })).toBeUndefined();
    expect(stepCostUsd(usage({ input: 500 }), undefined)).toBeUndefined();
  });
});

describe('S3.6 AC2: totals persisted', () => {
  it('per turn/session/day/model, read back by a new tracker', () => {
    const p = tempProject();
    let t = Date.parse('2026-12-14T09:00:00Z');
    const now = () => {
      t += 60_000;
      return new Date(t);
    };
    const price = (m: string) => (m === 'a/priced' ? sonnet : undefined);
    const tracker = new CostTracker({ stateDir: p.dir, price, now });
    const first = tracker.record({
      sessionId: 'ses_1',
      turnId: 'turn_1',
      model: 'a/priced',
      usage: usage({ input: 1_000_000 }),
    });
    expect(first).toMatchObject({ costUsd: 3, priced: true });
    tracker.record({
      sessionId: 'ses_1',
      turnId: 'turn_2',
      model: 'b/unknown',
      usage: usage({ input: 10, output: 5 }),
    });
    tracker.record({ sessionId: 'ses_2', turnId: 'turn_3', model: 'a/priced', usage: usage({ output: 100_000 }) });

    expect(tracker.fileFor(new Date(t))).toBe(p.path('usage-2026-12.jsonl'));
    const fresh = new CostTracker({ stateDir: p.dir, price, now });
    expect(fresh.totals({ sessionId: 'ses_1' })).toEqual({
      input: 1_000_010,
      output: 5,
      cacheRead: 0,
      cacheWrite: 0,
      reasoning: 0,
      costUsd: 3,
      unpriced: ['b/unknown'],
    });
    expect(fresh.totals({ turnId: 'turn_3' }).costUsd).toBeCloseTo(1.5);
    expect(fresh.totals({ day: '2026-12-14' }).costUsd).toBeCloseTo(4.5);
    expect(fresh.totals({ day: '2026-12-15' }).costUsd).toBe(0);
    expect(Object.keys(fresh.byModel({ month: '2026-12' })).sort()).toEqual(['a/priced', 'b/unknown']);
    expect(fresh.byModel({ sessionId: 'ses_2' })['a/priced']?.output).toBe(100_000);
  });

  it('the runner prices each step and emits cost.updated', async () => {
    const p = tempProject();
    const tracker = new CostTracker({ stateDir: p.dir, price: () => ({ cost: { input: 1, output: 2 } }) });
    const h = harness(
      [
        { ...step(toolCall('read', { path: 'a.txt' })), usage: { input: 1000, output: 100 } },
        { ...step(text('ok')), usage: { input: 2000, output: 50 } },
      ],
      { cost: tracker },
    );
    const r = await h.run('go');
    // (1000×1 + 100×2 + 2000×1 + 50×2) / 1e6
    expect(r.usage.costUsd).toBeCloseTo(0.0033, 10);
    expect(h.session.cost.costUsd).toBeCloseTo(0.0033, 10);
    const last = h.events.filter((e) => e.type === 'cost.updated').at(-1)?.data as { totals: { costUsd: number } };
    expect(last.totals.costUsd).toBeCloseTo(0.0033, 10);
    expect(tracker.totals({ sessionId: h.session.id }).input).toBe(3000);
  });
});

describe('S3.6 AC3: currency display', () => {
  it('USD by default, NGN with a manual rate, — for unknown', () => {
    expect(formatCost(4.995)).toBe('$5.00');
    expect(formatCost(0.0123)).toBe('$0.0123');
    expect(formatCost(0)).toBe('$0.00');
    expect(formatCost(1.234, { code: 'NGN', rate: 1550 })).toBe('₦1,912.70');
    expect(formatCost(1.234, { code: 'NGN' })).toBe('$1.23'); // no rate → stay in USD
    expect(formatCost(undefined, { code: 'NGN', rate: 1550 })).toBe('—');
  });
});
