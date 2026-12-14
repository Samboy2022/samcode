/** `✦ samcode · <project> · <branch>` + agent badge ([S03] §6 `Header`, [S11] §2). Full version: Task 4.6. */
import { Box, Text } from 'ink';
import { useTheme } from '../theme/context.js';

export function Header(props: { project: string; branch?: string; agent: string; width: number }) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const badge = ` ${props.agent.toUpperCase()} `;
  return (
    <Box flexDirection="column" width={props.width}>
      <Box justifyContent="space-between">
        <Text>
          <Text color={c('primary')} bold>
            {glyphs.brand} samcode
          </Text>
          <Text color={c('textMuted')}>
            {' · '}
            {props.project}
            {props.branch ? ` · ${props.branch}` : ''}
          </Text>
        </Text>
        <Text color={c('agent.build')} bold inverse>
          {badge}
        </Text>
      </Box>
      <Text color={c('border')}>{glyphs.separator.repeat(Math.max(0, props.width))}</Text>
    </Box>
  );
}
