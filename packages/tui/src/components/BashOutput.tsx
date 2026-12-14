/**
 * Command output under a bash card ([S03] §6 `BashOutput`, [S04] S6.3 AC3): a live tail of the last
 * 10 lines while running; the whole output (up to the tail the reducer keeps) when expanded.
 */
import { Box, Text } from 'ink';
import { useTheme } from '../theme/context.js';
import { keyed } from './keyed.js';

export const TAIL_LINES = 10;
/** CSI escapes (colours, cursor moves) in command output. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g');

/** Lines to show: the last `TAIL_LINES` unless expanded. */
export function outputLines(output: string, expanded: boolean): { lines: string[]; hidden: number } {
  const all = output.replace(ANSI, '').replace(/\r/g, '').replace(/\n$/, '').split('\n');
  if (all.length === 1 && all[0] === '') return { lines: [], hidden: 0 };
  if (expanded || all.length <= TAIL_LINES) return { lines: all, hidden: 0 };
  return { lines: all.slice(-TAIL_LINES), hidden: all.length - TAIL_LINES };
}

export function BashOutput(props: { output: string; expanded?: boolean }) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const { lines, hidden } = outputLines(props.output, props.expanded ?? false);
  if (lines.length === 0) return null;
  const bar = glyphs.separator === '-' ? '|' : '│';
  return (
    <Box flexDirection="column">
      {hidden > 0 ? (
        <Text color={c('textSubtle')}>
          {'   '}
          {bar} … {hidden} earlier lines
        </Text>
      ) : null}
      {keyed(lines).map((row) => (
        <Text key={row.key} color={c('textMuted')} wrap="truncate">
          {'   '}
          {bar} {row.line}
        </Text>
      ))}
    </Box>
  );
}

/** `3.1s`, `1m 05s`. */
export function elapsed(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}
