/** The agent's todo list in the live region while any item is open ([S11] §1; full panel: Task 4.5). */
import type { TodoItem } from '@samcode-code/core';
import { Box, Text } from 'ink';
import { useTheme } from '../theme/context.js';

export function TodoPanel(props: { todos: readonly TodoItem[] }) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  if (props.todos.length === 0 || props.todos.every((t) => t.status === 'completed')) return null;
  return (
    <Box flexDirection="column" marginTop={1} paddingLeft={2}>
      {props.todos.map((t) => (
        <Text
          key={t.id}
          color={t.status === 'completed' ? c('textSubtle') : t.status === 'in_progress' ? c('warning') : c('text')}
          strikethrough={t.status === 'completed'}
        >
          {t.status === 'completed' ? glyphs.toolDone : t.status === 'in_progress' ? glyphs.toolRunning : '○'}{' '}
          {t.content}
        </Text>
      ))}
    </Box>
  );
}
