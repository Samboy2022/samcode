import { describe, expect, it, vi } from 'vitest';
import type { TurnState } from '../../src/api/types.js';
import { canTransition, isActiveTurnState, TurnStateMachine } from '../../src/session/turn-state.js';
import { SamCodeError } from '../../src/util/errors.js';

const STATES: TurnState[] = [
  'idle',
  'streaming',
  'tool_pending_permission',
  'tool_running',
  'done',
  'interrupted',
  'error',
  'budget_exceeded',
];

/** Transition table written out by hand from [S05] §7.1 (independent of the implementation's table). */
const ALLOWED: Record<TurnState, TurnState[]> = {
  idle: ['streaming'],
  streaming: ['tool_pending_permission', 'tool_running', 'done', 'interrupted', 'error', 'budget_exceeded'],
  tool_pending_permission: ['tool_running', 'interrupted', 'error', 'budget_exceeded'],
  // D17: a turn may stop right after tools (maxSteps, repetition detector).
  tool_running: ['streaming', 'done', 'interrupted', 'error', 'budget_exceeded'],
  done: ['idle'],
  interrupted: ['idle'],
  error: ['idle'],
  budget_exceeded: ['idle'],
};

const table = STATES.flatMap((from) => STATES.map((to) => ({ from, to, ok: ALLOWED[from].includes(to) })));

/** Drive a fresh machine to `state` along legal transitions. */
function machineIn(state: TurnState): TurnStateMachine {
  const path: Record<TurnState, TurnState[]> = {
    idle: [],
    streaming: ['streaming'],
    tool_pending_permission: ['streaming', 'tool_pending_permission'],
    tool_running: ['streaming', 'tool_running'],
    done: ['streaming', 'done'],
    interrupted: ['streaming', 'interrupted'],
    error: ['streaming', 'error'],
    budget_exceeded: ['streaming', 'budget_exceeded'],
  };
  const m = new TurnStateMachine();
  for (const s of path[state]) m.transition(s);
  expect(m.state).toBe(state);
  return m;
}

describe('turn state machine ([S05] §7.1)', () => {
  it.each(table)('$from → $to: allowed=$ok', ({ from, to, ok }) => {
    expect(canTransition(from, to)).toBe(ok);
    const m = machineIn(from);
    if (ok) {
      m.transition(to);
      expect(m.state).toBe(to);
    } else {
      expect(() => m.transition(to)).toThrow(SamCodeError);
      expect(m.state).toBe(from); // unchanged after an illegal move
    }
  });

  it('illegal transitions throw INTERNAL with both states in the message', () => {
    const m = new TurnStateMachine();
    try {
      m.transition('tool_running');
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SamCodeError);
      expect((err as SamCodeError).code).toBe('INTERNAL');
      expect((err as SamCodeError).message).toBe('Illegal turn state transition: idle → tool_running');
    }
  });

  it('runs a full turn with a permission ask and two steps', () => {
    const onChange = vi.fn();
    const m = new TurnStateMachine(onChange);
    const steps: TurnState[] = [
      'streaming',
      'tool_pending_permission',
      'tool_running',
      'streaming',
      'tool_running',
      'streaming',
      'done',
      'idle',
    ];
    for (const s of steps) m.transition(s);
    expect(onChange.mock.calls).toEqual(steps.map((to, i) => [i === 0 ? 'idle' : steps[i - 1], to]));
  });

  it('every active state can be interrupted, fail, or hit the budget', () => {
    for (const from of ['streaming', 'tool_pending_permission', 'tool_running'] as const) {
      expect(isActiveTurnState(from)).toBe(true);
      for (const to of ['interrupted', 'error', 'budget_exceeded'] as const) expect(canTransition(from, to)).toBe(true);
    }
    for (const s of ['idle', 'done', 'interrupted', 'error', 'budget_exceeded'] as const) {
      expect(isActiveTurnState(s)).toBe(false);
    }
  });

  it('active reflects the current state', () => {
    const m = new TurnStateMachine();
    expect(m.active).toBe(false);
    m.transition('streaming');
    expect(m.active).toBe(true);
  });
});
