import { afterEach, describe, expect, it } from 'vitest';
import { callKey, RepetitionDetector, stuckMessage } from '../../src/agent/repetition.js';
import { BudgetGuard, budgetNote } from '../../src/cost/budget.js';
import { CostTracker } from '../../src/cost/tracker.js';
import { type TempProject, tempProject } from '../fixtures.js';
import { text, toolCall } from '../mock-model.js';
import { harness } from './harness.js';

const made: TempProject[] = [];
afterEach(() => {
  for (const p of made.splice(0)) p.cleanup();
});

const call = (state: 'completed' | 'failed' | 'denied', input: unknown = { command: 'npm test' }, extra = {}) => ({
  tool: 'bash',
  input,
  state,
  action: `bash: ${(input as { command?: string }).command ?? '?'}`,
  ...extra,
});

describe('RepetitionDetector ([S07] §1.3)', () => {
  it('the same tool + input failing 3 times (not in a row) → stuck', () => {
    const d = new RepetitionDetector(50);
    expect(d.observe(1, [call('failed')])).toBeUndefined();
    expect(d.observe(2, [call('completed', { command: 'ls' })])).toBeUndefined();
    expect(d.observe(3, [call('denied')])).toBeUndefined();
    expect(d.observe(4, [call('failed')])).toBe('bash: npm test');
  });

  it('4 identical calls in a row → stuck, even when they succeed; input key order does not matter', () => {
    const d = new RepetitionDetector(50);
    const a = { command: 'ls', description: 'x' };
    const b = { description: 'x', command: 'ls' };
    expect(callKey('bash', a)).toBe(callKey('bash', b));
    expect(d.observe(1, [call('completed', a), call('completed', b)])).toBeUndefined();
    expect(d.observe(2, [call('completed', a)])).toBeUndefined();
    expect(d.observe(3, [call('completed', b)])).toBe('bash: ls');
  });

  it('past 80 % of maxSteps with no file change and nothing new for 3 steps → stuck', () => {
    const d = new RepetitionDetector(10);
    const read = (n: number) => ({
      tool: 'read',
      input: { path: `f${n}` },
      state: 'completed' as const,
      action: `read: f${n}`,
    });
    for (let s = 1; s <= 5; s++) expect(d.observe(s, [read(s)])).toBeUndefined();
    // Steps 6–8 repeat earlier reads (alternating, so no identical run): nothing new.
    expect(d.observe(6, [read(1)])).toBeUndefined();
    expect(d.observe(7, [read(2)])).toBeUndefined();
    expect(d.observe(8, [read(1)])).toBe('read: f1'); // step 8 = 80 % of 10, 3 quiet steps
    // A file change in the turn turns the heuristic off.
    const e = new RepetitionDetector(10);
    e.observe(1, [{ ...read(1), tool: 'edit', changedFiles: true }]);
    for (let s = 2; s <= 9; s++) expect(e.observe(s, [read(s % 2)])).toBeUndefined();
  });

  it('message text is exactly the spec one', () => {
    expect(stuckMessage('bash: npm test')).toBe('I seem to be stuck repeating "bash: npm test". How should I proceed?');
  });
});

describe('S3.4 AC1 — the loop stops on a repeated failing call', () => {
  it('3 identical failing calls → stuck note, limit "repetition", no 4th model call', async () => {
    const failing = toolCall('read', { path: 'missing.txt' });
    const h = harness([failing, failing, failing, text('never reached')]);
    const result = await h.run('go');
    expect(result).toMatchObject({ state: 'done', limit: 'repetition', steps: 3 });
    expect(h.mock.calls).toHaveLength(3);
    const note = h.session.messages.at(-1);
    expect(note).toMatchObject({
      role: 'system_note',
      parts: [{ type: 'text', text: stuckMessage('read: missing.txt') }],
    });
  });

  it('invalid tool input counts too', async () => {
    const bad = toolCall('read', { nope: 1 });
    const h = harness([bad, bad, bad, text('never')]);
    expect(await h.run('go')).toMatchObject({ limit: 'repetition' });
  });
});

/** A tracker pricing the mock model at $0.10 per step (100 input tokens × $1000 / 1M). */
function priced(now?: () => Date) {
  const state = tempProject();
  made.push(state);
  return new CostTracker({
    stateDir: state.dir,
    price: () => ({ cost: { input: 1000, output: 0 } }),
    ...(now ? { now } : {}),
  });
}

describe('S3.4 AC3 — budgets', () => {
  it('session budget: a note at 80 %, budget_exceeded at 100 % before the next model call', async () => {
    const tracker = priced();
    const budget = new BudgetGuard({ session: 0.25 }, { tracker });
    const h = harness(
      [toolCall('read', { path: 'a.txt' }), toolCall('read', { path: 'b.txt' }), toolCall('list', {}), text('never')],
      {
        cost: tracker,
        budget,
      },
    );
    const result = await h.run('go');
    expect(result).toMatchObject({ state: 'budget_exceeded', limit: 'budget', steps: 3 });
    expect(h.mock.calls).toHaveLength(3);
    const notes = h.session.messages
      .filter((m) => m.role === 'system_note')
      .map((m) => m.parts[0]?.type === 'text' && m.parts[0].text);
    expect(notes).toEqual([
      '80 % of the session budget used ($0.2000 of $0.2500).',
      'Stopped: the session budget is used up ($0.3000 of $0.2500). Raise budget.session in your config to continue.',
    ]);
    expect(h.events.find((e) => e.type === 'turn.completed')?.data).toMatchObject({ state: 'budget_exceeded' });
    expect(h.session.turn.state).toBe('idle');
  });

  it('daily budget counts every session of the day from the usage file and stops a new turn at once', async () => {
    // The tracker and the guard share one clock, so the test does not depend on today's date.
    const now = () => new Date('2026-12-14T10:00:00Z');
    const tracker = priced(now);
    for (let i = 0; i < 5; i++) {
      tracker.record({
        sessionId: 'other',
        turnId: 't',
        model: 'mock/model',
        usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd: 0 },
      });
    }
    const guard = new BudgetGuard({ daily: 0.5 }, { tracker, now });
    expect(guard.check('s', 0)).toMatchObject({ state: 'exceeded', which: 'daily' });
    const h = harness([text('never')], { budget: guard });
    expect(await h.run('go')).toMatchObject({ state: 'budget_exceeded', steps: 0 });
    expect(h.mock.calls).toHaveLength(0);
  });

  it('warns once per limit; nothing set → never stops', () => {
    const g = new BudgetGuard({ session: 1 });
    expect(g.check('s', 0.5)).toEqual({ state: 'ok' });
    expect(g.check('s', 0.85)).toMatchObject({ state: 'warn', which: 'session' });
    expect(g.check('s', 0.9)).toEqual({ state: 'ok' });
    expect(g.check('s', 1)).toMatchObject({ state: 'exceeded' });
    expect(new BudgetGuard({ session: null, daily: null }).check('s', 1e9)).toEqual({ state: 'ok' });
    expect(budgetNote({ state: 'warn', which: 'daily', spentUsd: 4, limitUsd: 5 })).toBe(
      '80 % of the daily budget used ($4.00 of $5.00).',
    );
  });
});
