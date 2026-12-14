/**
 * "Most similar snippets" for an edit whose `old_string` was not found ([S08] §2.1 step 3): windows of
 * the file with as many lines as `old_string`, pre-ranked by trigram overlap, then ranked by
 * Levenshtein distance on the lines.
 */

const MAX_FILE_LINES = 50_000;
const MAX_COMPARE_CHARS = 2_000;
const PRERANK = 20;

export interface Snippet {
  /** 1-based first line. */
  start: number;
  lines: string[];
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = new Int32Array(b.length + 1);
  let cur = new Int32Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length] as number;
}

function trigrams(s: string): Set<string> {
  const t = ` ${s.trim().replace(/\s+/g, ' ')} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3));
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let common = 0;
  for (const x of a) if (b.has(x)) common++;
  return (2 * common) / (a.size + b.size);
}

const joinTrimmed = (lines: readonly string[]) =>
  lines
    .map((l) => l.trim())
    .join('\n')
    .slice(0, MAX_COMPARE_CHARS);

/** Up to `count` non-overlapping windows of `fileLines` most like `oldLines`. */
export function similarSnippets(fileLines: readonly string[], oldLines: readonly string[], count = 3): Snippet[] {
  const n = Math.max(1, oldLines.length);
  if (fileLines.length === 0 || fileLines.length > MAX_FILE_LINES || oldLines.every((l) => l.trim() === '')) return [];
  const size = Math.min(n, fileLines.length);
  const fileSets = fileLines.map(trigrams);
  const oldSets = oldLines.slice(0, size).map(trigrams);
  const pre: { k: number; score: number }[] = [];
  for (let k = 0; k + size <= fileLines.length; k++) {
    if (fileLines.slice(k, k + size).every((l) => l.trim() === '')) continue;
    let score = 0;
    for (let i = 0; i < size; i++) score += dice(fileSets[k + i] as Set<string>, oldSets[i] as Set<string>);
    pre.push({ k, score });
  }
  pre.sort((a, b) => b.score - a.score || a.k - b.k);
  const target = joinTrimmed(oldLines);
  const ranked = pre
    .slice(0, PRERANK)
    .map(({ k }) => ({ k, d: levenshtein(joinTrimmed(fileLines.slice(k, k + size)), target) }))
    .sort((a, b) => a.d - b.d || a.k - b.k);
  const picked: Snippet[] = [];
  for (const { k } of ranked) {
    if (picked.some((p) => k < p.start - 1 + size && p.start - 1 < k + size)) continue;
    picked.push({ start: k + 1, lines: fileLines.slice(k, k + size) });
    if (picked.length === count) break;
  }
  return picked;
}
