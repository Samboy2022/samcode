/** A read-only text dialog ([S11] §3): `/help`, `/keys`, `/cost`, `/status`, `/permissions`. */
import { Box, Text, useInput, useWindowSize } from 'ink';
import { useState } from 'react';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

/** Rows the dialog leaves for the status bar, the border and the title. */
const CHROME_ROWS = 8;

export function InfoDialog(props: { title: string; body: string; width: number; onClose: () => void }) {
  const { theme, plain } = useTheme();
  const c = theme.color;
  const { rows } = useWindowSize();
  const lines = props.body.split('\n');
  const visible = Math.max(5, (rows || 24) - CHROME_ROWS);
  const maxTop = Math.max(0, lines.length - visible);
  const [top, setTop] = useState(0);
  useInput((input, key) => {
    if (key.escape || key.return || input === 'q') return props.onClose();
    if (key.upArrow) setTop((n) => Math.max(0, n - 1));
    if (key.downArrow) setTop((n) => Math.min(maxTop, n + 1));
    if (key.pageUp) setTop((n) => Math.max(0, n - visible));
    if (key.pageDown || input === ' ') setTop((n) => Math.min(maxTop, n + visible));
  });
  return (
    <Box
      flexDirection="column"
      borderStyle={plain ? undefined : 'round'}
      borderColor={c('borderFocus')}
      width={props.width}
      paddingX={1}
    >
      <Text bold color={c('primary')}>
        {props.title}
      </Text>
      {lines.slice(top, top + visible).map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional
        <Text key={top + i} color={c('text')} wrap="truncate">
          {l || ' '}
        </Text>
      ))}
      <Text color={c('textSubtle')}>
        {t('info.close')}
        {maxTop > 0 ? `  ${top + 1}–${Math.min(lines.length, top + visible)} / ${lines.length}` : ''}
      </Text>
    </Box>
  );
}
