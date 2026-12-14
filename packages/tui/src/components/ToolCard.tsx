/**
 * One line per tool call ([S03] §6 `ToolCard`, [S04] S6.3 AC1): status glyph + tool + key argument
 * + summary (`edit src/App.tsx (+12 −3)`, `bash npm test  exit 0 · 3.1s`). The body is a short diff
 * preview for edits and a live 10-line tail for running commands; `expanded` (Ctrl+E) shows the full
 * diff, output or error.
 */
import type { ToolCallPart } from '@samcode-code/core';
import { Box, Text } from 'ink';
import { useTheme } from '../theme/context.js';
import type { TokenName } from '../theme/tokens.js';
import { BashOutput, elapsed } from './BashOutput.js';
import { type DiffMode, DiffView } from './DiffView.js';
import { diffStat } from './diff-model.js';

export { diffStat } from './diff-model.js';
export { keyed } from './keyed.js';

/** Diff rows shown in a collapsed card. */
export const MAX_DIFF_LINES = 20;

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
    str(i.query) ??
    str(i.question) ??
    (Array.isArray(i.todos) ? `${i.todos.length} items` : undefined) ??
    '';
  const line = v.split('\n')[0] ?? '';
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
}

const TOOL_TOKEN: Record<string, TokenName> = {
  read: 'tool.read',
  list: 'tool.read',
  glob: 'tool.read',
  grep: 'tool.read',
  edit: 'tool.edit',
  multi_edit: 'tool.edit',
  write: 'tool.edit',
  apply_patch: 'tool.edit',
  bash: 'tool.bash',
  web_fetch: 'tool.web',
  web_search: 'tool.web',
};

/** Elapsed time of a call: live while running, final once ended; undefined if unknown. */
export function callDuration(part: ToolCallPart, now = Date.now()): number | undefined {
  if (!part.startedAt) return undefined;
  const start = Date.parse(part.startedAt);
  const end = part.endedAt ? Date.parse(part.endedAt) : now;
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : undefined;
}

export interface ToolCardProps {
  part: ToolCallPart;
  output?: string;
  frame?: string;
  expanded?: boolean;
  /** Width for diffs (unified below 140 columns, split from there). */
  width?: number;
  diffMode?: DiffMode;
}

export function ToolCard(props: ToolCardProps) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const { part } = props;
  const expanded = props.expanded ?? false;
  const done = part.state === 'completed';
  const failed = part.state === 'failed' || part.state === 'denied' || part.state === 'cancelled';
  const running = part.state === 'running';
  const glyph = done
    ? glyphs.toolDone
    : failed
      ? glyphs.toolFailed
      : part.state === 'asking'
        ? glyphs.permission
        : (props.frame ?? glyphs.toolRunning);
  const color = done ? c('success') : failed ? c('danger') : c('warning');
  const diff = part.meta?.diff;
  const exitCode = part.meta?.exitCode;
  const ms = callDuration(part);
  const isCommand = part.tool === 'bash' || exitCode !== undefined;
  // Tool errors come back as the call's output ("Error: …"); `error` is set only for thrown ones.
  // A command that ran and exited non-zero: the exit badge and its output say it all.
  const error =
    failed && exitCode === undefined
      ? (part.error ??
        (part.output?.replace(/^Error:\s*/, '').trim() || (part.state === 'failed' ? 'failed' : part.state)))
      : undefined;
  const output = props.output || (expanded ? (part.output ?? '') : '');
  return (
    <Box flexDirection="column">
      <Text>
        <Text color={color}>{glyph} </Text>
        <Text color={c(TOOL_TOKEN[part.tool] ?? 'tool.mcp')} bold>
          {part.tool}
        </Text>
        <Text color={c('text')}> {keyArg(part)}</Text>
        {diff ? <Text color={c('textMuted')}> {diffStat(diff)}</Text> : null}
        {exitCode !== undefined ? (
          <Text color={exitCode === 0 ? c('success') : c('danger')}> exit {exitCode}</Text>
        ) : null}
        {isCommand && ms !== undefined ? (
          <Text color={c('textSubtle')}>
            {running ? '  running · ' : ' · '}
            {elapsed(ms)}
          </Text>
        ) : null}
        {error ? <Text color={c('danger')}> {expanded ? '' : error.split('\n')[0]}</Text> : null}
      </Text>
      {error && expanded ? (
        <Box paddingLeft={3}>
          <Text color={c('danger')}>{error}</Text>
        </Box>
      ) : null}
      {(running || expanded) && output ? <BashOutput output={output} expanded={expanded} /> : null}
      {done && diff ? (
        <Box paddingLeft={3}>
          <DiffView
            diff={diff}
            width={Math.max(40, (props.width ?? 80) - 3)}
            mode={props.diffMode ?? 'unified'}
            {...(expanded ? {} : { maxRows: MAX_DIFF_LINES })}
          />
        </Box>
      ) : null}
    </Box>
  );
}
