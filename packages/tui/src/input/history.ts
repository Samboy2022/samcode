/**
 * Input history ([S04] S6.4 AC1): ↑/↓ on an empty input (or while browsing) walk past prompts;
 * Ctrl+R searches them, newest first. Pure helpers; persistence is the host's `InputHistoryStore`.
 */

export const HISTORY_MAX = 500;

/** History with `text` appended (consecutive duplicates dropped, capped). */
export function pushHistory(history: readonly string[], text: string): string[] {
  const next = history.at(-1) === text ? [...history] : [...history, text];
  return next.slice(-HISTORY_MAX);
}

/**
 * The newest entry containing `query` (case-insensitive), searching back from index `before`
 * (exclusive). Returns its index, or -1.
 */
export function searchHistory(history: readonly string[], query: string, before = history.length): number {
  const q = query.toLowerCase();
  for (let i = Math.min(before, history.length) - 1; i >= 0; i--) {
    if ((history[i] ?? '').toLowerCase().includes(q)) return i;
  }
  return -1;
}
