/**
 * The agent's todo list ([S03] §6 `TodoPanel`, [S11] §2, [S04] S6.6 AC2): a box titled "Todo",
 * docked right of the live region at ≥ 120 columns, inline above the input otherwise. Ctrl+T hides
 * it (a one-line count stays). Shown while any item is open.
 */
import type { TodoItem } from '@samcode-code/core';
import { Box, Text } from 'ink';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

export const DOCK_MIN_COLUMNS = 120;
export const DOCK_WIDTH = 36;

export function todoDocked(columns: number): boolean {
  return columns >= DOCK_MIN_COLUMNS;
}

/** Whether there is anything to show (some item still open). */
export function todosOpen(todos: readonly TodoItem[]): boolean {
  return todos.length > 0 && todos.some((x) => x.status !== 'completed');
}

export function TodoPanel(props: { todos: readonly TodoItem[]; hidden?: boolean; width?: number }) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  if (!todosOpen(props.todos)) return null;
  const done = props.todos.filter((x) => x.status === 'completed').length;
  const count = `${done}/${props.todos.length}`;
  if (props.hidden) {
    return (
      <Box paddingLeft={2}>
        <Text color={c('textSubtle')}>{t('todo.hidden', { count })}</Text>
      </Box>
    );
  }
  return (
    <Box
      flexDirection="column"
      borderStyle={plain ? undefined : 'single'}
      borderColor={c('border')}
      paddingX={1}
      marginLeft={props.width ? 0 : 2}
      {...(props.width ? { width: props.width } : {})}
    >
      <Text color={c('textMuted')} bold>
        {t('todo.title', { count })}
      </Text>
      {props.todos.map((x) => (
        <Text
          key={x.id}
          wrap="truncate"
          color={x.status === 'completed' ? c('textSubtle') : x.status === 'in_progress' ? c('warning') : c('text')}
          strikethrough={x.status === 'completed'}
        >
          {x.status === 'completed'
            ? glyphs.todoDone
            : x.status === 'in_progress'
              ? glyphs.todoInProgress
              : glyphs.todoPending}{' '}
          {x.content}
        </Text>
      ))}
    </Box>
  );
}
