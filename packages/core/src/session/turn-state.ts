/**
 * Turn state machine ([S05] §7.1, [S02] §4):
 *
 *   idle → streaming → tool_pending_permission → tool_running → streaming … → done → idle
 *   any active state → interrupted | error | budget_exceeded → idle
 *
 * `Session` owns one `TurnStateMachine`; `AgentRunner` (Task 2.8) drives it.
 */
import type { TurnState } from '../api/types.js';
import { SamCodeError } from '../util/errors.js';

/** States in which a turn is running ([S05] §7.1 "any active"). */
export const ACTIVE_TURN_STATES = ['streaming', 'tool_pending_permission', 'tool_running'] as const;

/** End states: the turn is over and the only way out is back to `idle`. */
export const END_TURN_STATES = ['done', 'interrupted', 'error', 'budget_exceeded'] as const;

const ABORTS = ['interrupted', 'error', 'budget_exceeded'] as const;

/** Allowed transitions, from → to. */
export const TURN_TRANSITIONS: Readonly<Record<TurnState, readonly TurnState[]>> = {
  idle: ['streaming'],
  // The model asks for tools (some need asking / all allowed), or finishes with no tool calls.
  streaming: ['tool_pending_permission', 'tool_running', 'done', ...ABORTS],
  // All asks answered → run the allowed calls.
  tool_pending_permission: ['tool_running', ...ABORTS],
  // All tools finished → next step; or the turn stops after tools (maxSteps reached, repetition
  // detector) → done (D17, Task 2.8).
  tool_running: ['streaming', 'done', ...ABORTS],
  done: ['idle'],
  interrupted: ['idle'],
  error: ['idle'],
  budget_exceeded: ['idle'],
};

export function canTransition(from: TurnState, to: TurnState): boolean {
  return TURN_TRANSITIONS[from].includes(to);
}

export function isActiveTurnState(state: TurnState): boolean {
  return (ACTIVE_TURN_STATES as readonly TurnState[]).includes(state);
}

export type TurnStateListener = (from: TurnState, to: TurnState) => void;

export class TurnStateMachine {
  #state: TurnState = 'idle';
  readonly #onChange: TurnStateListener | undefined;

  constructor(onChange?: TurnStateListener) {
    this.#onChange = onChange;
  }

  get state(): TurnState {
    return this.#state;
  }

  get active(): boolean {
    return isActiveTurnState(this.#state);
  }

  /** Move to `to`. Throws `SamCodeError('INTERNAL')` if [S05] §7.1 does not allow it. */
  transition(to: TurnState): void {
    const from = this.#state;
    if (!canTransition(from, to)) {
      throw new SamCodeError('INTERNAL', `Illegal turn state transition: ${from} → ${to}`);
    }
    this.#state = to;
    this.#onChange?.(from, to);
  }
}
