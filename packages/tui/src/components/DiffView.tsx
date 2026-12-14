/**
 * Diff rendering ([S03] §6 `DiffView`, [S04] S6.3 AC2): unified by default, split side by side at
 * ≥ 140 columns; line numbers in `diffLineNo`, `+`/`-` markers kept, changed words inside a changed
 * line highlighted (inverse on the line colours, so it works at every colour depth).
 */
import { Box, Text } from 'ink';
import { useTheme } from '../theme/context.js';
import { type DiffRow, parseDiff, type Seg, splitRows } from './diff-model.js';

export const SPLIT_MIN_COLUMNS = 140;

export type DiffMode = 'unified' | 'split';

/** Layout for a width and `ui.diffStyle` (auto: split from 140 columns). */
export function diffModeFor(columns: number, style: 'auto' | 'unified' | 'split' = 'auto'): DiffMode {
  if (style !== 'auto') return style;
  return columns >= SPLIT_MIN_COLUMNS ? 'split' : 'unified';
}

function Segs(props: { segs: readonly Seg[]; width?: number }) {
  let left = props.width ?? Number.POSITIVE_INFINITY;
  const out: Seg[] = [];
  for (const s of props.segs) {
    if (left <= 0) break;
    const text = s.text.replace(/\t/g, '  ');
    out.push({ ...s, text: text.length > left ? `${text.slice(0, Math.max(0, left - 1))}…` : text });
    left -= text.length;
  }
  return (
    <>
      {out.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: segments have no identity
        <Text key={i} inverse={s.changed === true}>
          {s.text}
        </Text>
      ))}
    </>
  );
}

function pad(n: number | undefined, w: number): string {
  return n === undefined ? ' '.repeat(w) : String(n).padStart(w);
}

export function DiffView(props: { diff: string; width: number; mode?: DiffMode; maxRows?: number }) {
  const { theme } = useTheme();
  const c = theme.color;
  const rows = parseDiff(props.diff);
  const maxNo = rows.reduce((m, r) => Math.max(m, 'old' in r ? r.old : 0, 'new' in r ? r.new : 0), 0);
  const nw = String(maxNo).length;
  const mode = props.mode ?? 'unified';
  const style = (r: DiffRow) =>
    r.kind === 'add'
      ? { color: c('diffAdd'), backgroundColor: c('diffAddBg') }
      : r.kind === 'del'
        ? { color: c('diffDel'), backgroundColor: c('diffDelBg') }
        : { color: c('diffContext') };
  const marker = (r: DiffRow) => (r.kind === 'add' ? '+' : r.kind === 'del' ? '-' : ' ');

  if (mode === 'split') {
    const split = splitRows(rows);
    const shown = props.maxRows ? split.slice(0, props.maxRows) : split;
    const half = Math.floor((props.width - 1) / 2);
    const text = Math.max(4, half - nw - 3);
    const side = (r: DiffRow | undefined, which: 'old' | 'new') => {
      if (!r || r.kind === 'hunk') return <Text>{' '.repeat(half)}</Text>;
      const no = which === 'old' ? ('old' in r ? r.old : undefined) : 'new' in r ? r.new : undefined;
      const len = r.segs.reduce((n, s) => n + s.text.replace(/\t/g, '  ').length, 0);
      return (
        <Text>
          <Text color={c('diffLineNo')}>{pad(no, nw)} </Text>
          <Text {...style(r)}>
            {marker(r)} <Segs segs={r.segs} width={text} />
            {' '.repeat(Math.max(0, text - len))}
          </Text>
        </Text>
      );
    };
    return (
      <Box flexDirection="column">
        {shown.map((r, i) =>
          r.kind === 'hunk' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity
            <Text key={i} color={c('info')}>
              {r.text}
            </Text>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity
            <Text key={i} wrap="truncate">
              {side(r.left, 'old')}
              <Text color={c('border')}>│</Text>
              {side(r.right, 'new')}
            </Text>
          ),
        )}
        {props.maxRows && split.length > props.maxRows ? <More n={split.length - props.maxRows} /> : null}
      </Box>
    );
  }

  const shown = props.maxRows ? rows.slice(0, props.maxRows) : rows;
  return (
    <Box flexDirection="column">
      {shown.map((r, i) =>
        r.kind === 'hunk' ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity
          <Text key={i} color={c('info')}>
            {r.text}
          </Text>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity
          <Text key={i} wrap="truncate">
            <Text color={c('diffLineNo')}>
              {pad('old' in r ? r.old : undefined, nw)} {pad('new' in r ? r.new : undefined, nw)}{' '}
            </Text>
            <Text {...style(r)}>
              {marker(r)} <Segs segs={r.segs} />
            </Text>
          </Text>
        ),
      )}
      {props.maxRows && rows.length > props.maxRows ? <More n={rows.length - props.maxRows} /> : null}
    </Box>
  );
}

function More(props: { n: number }) {
  const { theme } = useTheme();
  return <Text color={theme.color('textSubtle')}>… {props.n} more lines · ctrl+e to expand</Text>;
}
