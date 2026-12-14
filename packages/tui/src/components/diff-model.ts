/**
 * Unified diff → rows with old/new line numbers and word-level changes ([S03] §6 `DiffView`).
 * Adjacent `-` and `+` runs are paired line by line; each pair is diffed by words so only the changed
 * words get the strong highlight.
 */
import { diffWordsWithSpace } from 'diff';

export interface Seg {
  text: string;
  /** Changed inside a changed line (word-level highlight). */
  changed?: boolean;
}

export type DiffRow =
  | { kind: 'hunk'; text: string }
  | { kind: 'context'; old: number; new: number; segs: Seg[] }
  | { kind: 'del'; old: number; segs: Seg[] }
  | { kind: 'add'; new: number; segs: Seg[] };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

/** Word-level segments for a removed/added pair; whole-line when they share too little. */
export function wordSegments(a: string, b: string): { del: Seg[]; add: Seg[] } {
  const parts = diffWordsWithSpace(a, b);
  const same = parts.filter((p) => !p.added && !p.removed).reduce((n, p) => n + p.value.trim().length, 0);
  // Mostly rewritten lines read better without confetti highlighting.
  if (same < Math.min(a.trim().length, b.trim().length) * 0.3) return { del: [{ text: a }], add: [{ text: b }] };
  const del: Seg[] = [];
  const add: Seg[] = [];
  for (const p of parts) {
    if (p.removed) del.push({ text: p.value, changed: true });
    else if (p.added) add.push({ text: p.value, changed: true });
    else {
      del.push({ text: p.value });
      add.push({ text: p.value });
    }
  }
  return { del, add };
}

export function parseDiff(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldNo = 0;
  let newNo = 0;
  let dels: string[] = [];
  let adds: string[] = [];
  const flush = () => {
    const n = Math.min(dels.length, adds.length);
    const pairs = Array.from({ length: n }, (_, i) => wordSegments(dels[i] ?? '', adds[i] ?? ''));
    dels.forEach((l, i) => {
      rows.push({ kind: 'del', old: oldNo++, segs: i < n ? (pairs[i]?.del ?? []) : [{ text: l }] });
    });
    adds.forEach((l, i) => {
      rows.push({ kind: 'add', new: newNo++, segs: i < n ? (pairs[i]?.add ?? []) : [{ text: l }] });
    });
    dels = [];
    adds = [];
  };
  for (const line of diff.replace(/\n$/, '').split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('Index:') || line.startsWith('===='))
      continue;
    if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    const h = HUNK.exec(line);
    if (h) {
      flush();
      oldNo = Number(h[1]);
      newNo = Number(h[2]);
      rows.push({ kind: 'hunk', text: line });
    } else if (line.startsWith('-')) {
      if (adds.length) flush();
      dels.push(line.slice(1));
    } else if (line.startsWith('+')) adds.push(line.slice(1));
    else {
      flush();
      rows.push({ kind: 'context', old: oldNo++, new: newNo++, segs: [{ text: line.slice(1) }] });
    }
  }
  flush();
  return rows;
}

/** Side-by-side rows: removed lines on the left, added on the right, context on both. */
export type SplitRow =
  | { kind: 'hunk'; text: string }
  | {
      kind: 'pair';
      left?: Exclude<DiffRow, { kind: 'hunk' | 'add' }>;
      right?: Exclude<DiffRow, { kind: 'hunk' | 'del' }>;
    };

export function splitRows(rows: readonly DiffRow[]): SplitRow[] {
  const out: SplitRow[] = [];
  let dels: Extract<DiffRow, { kind: 'del' }>[] = [];
  let adds: Extract<DiffRow, { kind: 'add' }>[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) {
      const left = dels[i];
      const right = adds[i];
      out.push({ kind: 'pair', ...(left ? { left } : {}), ...(right ? { right } : {}) });
    }
    dels = [];
    adds = [];
  };
  for (const r of rows) {
    if (r.kind === 'del') {
      if (adds.length) flush();
      dels.push(r);
    } else if (r.kind === 'add') adds.push(r);
    else {
      flush();
      out.push(r.kind === 'hunk' ? r : { kind: 'pair', left: r, right: r });
    }
  }
  flush();
  return out;
}

/** `(+12 −3)` for a unified diff. */
export function diffStat(diff: string): string {
  let add = 0;
  let del = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++') || l.startsWith('---')) continue;
    if (l.startsWith('+')) add++;
    else if (l.startsWith('-')) del++;
  }
  return `(+${add} −${del})`;
}
