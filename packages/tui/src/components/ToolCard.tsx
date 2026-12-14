/**
 * One line per tool call: status glyph + tool + key argument + summary ([S03] §6 `ToolCard`), with
 * the diff of a finished edit and the output tail of a running command. Expandable cards, word-level
 * diffs and split view arrive with Task 4.5.
 */
import type { ToolCallPart } from '@samcode-code/core';
import { Box, Text } from 'ink';
import { useTheme } from '../theme/context.js';
import type { TokenName } from '../theme/tokens.js';

export const MAX_DIFF_LINES = 20;
const TAIL_LINES = 10;

/** Lines with stable keys for rendering (lines have no identity of their own). */
export function keyed(lines: readonly string[]): { key: string; line: string }[] {
  return lines.map((line, n) => ({ key: `l${n}`, line }));
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

/** The argument shown after the tool name. */
export function keyArg(part: ToolCallPart): string {
  const i = (part.input ?? {}) as Record<string, unknown>;
  const v =
    str(i.path) ??
    str(i.file_path) ??
    str(i.command) ??
    str(i.pattern) ??
    str(i.url) ??
    str(i.question) ??
    (Array.isArray(i.todos) ? `${i.todos.length} items` : undefined) ??
    '';
  const line = v.split('\n')[0] ?? '';
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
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

const TOOL_TOKEN: Record<string, TokenName> = {
  read: 'tool.read',
  list: 'tool.read',
  glob: 'tool.read',
  grep: 'tool.read',
  edit: 'tool.edit',
  multi_edit: 'tool.edit',
  write: 'tool.edit',
  bash: 'tool.bash',
  web_fetch: 'tool.web',
  web_search: 'tool.web',
};

export function ToolCard(props: { part: ToolCallPart; output?: string; frame?: string }) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const { part } = props;
  const done = part.state === 'completed';
  const failed = part.state === 'failed' || part.state === 'denied' || part.state === 'cancelled';
  const glyph = done
    ? glyphs.toolDone
    : failed
      ? glyphs.toolFailed
      : part.state === 'asking'
        ? glyphs.permission
        : (props.frame ?? glyphs.toolRunning);
  const color = done ? c('success') : failed ? c('danger') : c('warning');
  const diff = part.meta?.diff;
  const summary = diff
    ? diffStat(diff)
    : part.meta?.exitCode !== undefined
      ? `exit ${part.meta.exitCode}`
      : failed
        ? (part.error ?? part.state).split('\n')[0]
        : '';
  const diffLines = done && diff ? diff.split('\n').filter((l) => !l.startsWith('+++') && !l.startsWith('---')) : [];
  const tail =
    part.state === 'running' && props.output ? props.output.replace(/\n$/, '').split('\n').slice(-TAIL_LINES) : [];
  return (
    <Box flexDirection="column">
      <Text>
        <Text color={color}>{glyph} </Text>
        <Text color={c(TOOL_TOKEN[part.tool] ?? 'tool.mcp')} bold>
          {part.tool}
        </Text>
        <Text color={c('text')}> {keyArg(part)}</Text>
        {summary ? <Text color={failed ? c('danger') : c('textMuted')}> {summary}</Text> : null}
      </Text>
      {keyed(tail).map((row) => (
        <Text key={row.key} color={c('textMuted')}>
          {'   │ '}
          {row.line}
        </Text>
      ))}
      {keyed(diffLines.slice(0, MAX_DIFF_LINES)).map(({ key, line: l }) => {
        const add = l.startsWith('+');
        const del = l.startsWith('-');
        return (
          <Text
            key={key}
            {...(add
              ? { color: c('diffAdd'), backgroundColor: c('diffAddBg') }
              : del
                ? { color: c('diffDel'), backgroundColor: c('diffDelBg') }
                : { color: l.startsWith('@@') ? c('info') : c('diffContext') })}
          >
            {'   '}
            {l}
          </Text>
        );
      })}
      {diffLines.length > MAX_DIFF_LINES ? (
        <Text color={c('textSubtle')}> … {diffLines.length - MAX_DIFF_LINES} more lines</Text>
      ) : null}
    </Box>
  );
}
