/** Unified diff for edit results (`meta.diff`, shown by the TUI) — replaces the prototype's `makeDiff`. */
import { structuredPatch } from 'diff';

export interface DiffResult {
  diff: string;
  added: number;
  removed: number;
}

export function unifiedDiff(path: string, before: string, after: string): DiffResult {
  const a = before.replace(/\r\n/g, '\n');
  const b = after.replace(/\r\n/g, '\n');
  const patch = structuredPatch(`a/${path}`, `b/${path}`, a, b, '', '', { context: 3 });
  const out = [`--- a/${path}`, `+++ b/${path}`];
  let added = 0;
  let removed = 0;
  for (const h of patch.hunks) {
    out.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`);
    for (const line of h.lines) {
      if (line.startsWith('+')) added++;
      else if (line.startsWith('-')) removed++;
      out.push(line);
    }
  }
  return { diff: out.join('\n'), added, removed };
}

/** `+12 -3` for renderers. */
export const diffSummary = (d: Pick<DiffResult, 'added' | 'removed'>) => `+${d.added} -${d.removed}`;
