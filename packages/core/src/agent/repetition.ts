/**
 * Repetition detector ([S07] §1.3, [S04] S3.4 AC1): stop and ask the user when the agent loops.
 * Rules, per turn: the same tool + input fails 3 times; 4 identical calls in a row; or past 80 % of
 * `maxSteps` with no file change in the turn and nothing new learned in the last 3 steps.
 */
import type { ToolCallPart } from '../api/types.js';

export const STUCK_FAILURES = 3;
export const STUCK_IDENTICAL = 4;
export const STUCK_STEP_SHARE = 0.8;
const QUIET_STEPS = 3;

export function stuckMessage(action: string): string {
  return `I seem to be stuck repeating "${action}". How should I proceed?`;
}

/** Stable key: tool + input with object keys sorted. */
export function callKey(tool: string, input: unknown): string {
  return `${tool} ${stable(input)}`;
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const keys = Object.keys(v).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'undefined';
}

export interface ObservedCall {
  tool: string;
  input: unknown;
  state: ToolCallPart['state'];
  /** Short description for the message, e.g. `bash: npm test`. */
  action: string;
  /** A completed call that may have changed files (edit tools, bash). */
  changedFiles?: boolean;
}

export class RepetitionDetector {
  readonly #maxSteps: number;
  readonly #failures = new Map<string, number>();
  readonly #seen = new Set<string>();
  #lastKey: string | undefined;
  #run = 0;
  #changedFiles = false;
  #lastNewStep = 0;

  constructor(maxSteps: number) {
    this.#maxSteps = maxSteps;
  }

  /** Feed one step's tool calls (in order). Returns the action the agent is stuck on, if any. */
  observe(step: number, calls: readonly ObservedCall[]): string | undefined {
    let stuck: string | undefined;
    for (const c of calls) {
      const key = callKey(c.tool, c.input);
      this.#run = key === this.#lastKey ? this.#run + 1 : 1;
      this.#lastKey = key;
      if (this.#run >= STUCK_IDENTICAL) stuck ??= c.action;
      if (c.state === 'failed' || c.state === 'denied') {
        const n = (this.#failures.get(key) ?? 0) + 1;
        this.#failures.set(key, n);
        if (n >= STUCK_FAILURES) stuck ??= c.action;
      } else if (c.state === 'completed') {
        if (c.changedFiles) this.#changedFiles = true;
        if (!this.#seen.has(key)) this.#lastNewStep = step;
      }
      this.#seen.add(key);
    }
    if (stuck) return stuck;
    const last = calls.at(-1);
    const late = step >= Math.ceil(this.#maxSteps * STUCK_STEP_SHARE);
    if (last && late && !this.#changedFiles && step - this.#lastNewStep >= QUIET_STEPS) return last.action;
    return undefined;
  }
}
