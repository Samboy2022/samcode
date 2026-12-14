/** The list under the input box while typing `@…` ([S04] S6.4 AC2): fuzzy-matched project files. */
import { Box, Text } from 'ink';
import { t } from '../i18n/en.js';
import { FILE_MENU_ROWS } from '../input/mentions.js';
import { useTheme } from '../theme/context.js';

export function FileMenu(props: {
  files: readonly string[] | undefined;
  selected: number;
  query: string;
  width: number;
}) {
  const { theme } = useTheme();
  const c = theme.color;
  const files = props.files ?? [];
  const top = Math.max(0, Math.min(props.selected - Math.floor(FILE_MENU_ROWS / 2), files.length - FILE_MENU_ROWS));
  const shown = files.slice(top, top + FILE_MENU_ROWS);
  return (
    <Box flexDirection="column" width={props.width} paddingX={1}>
      {!props.files ? <Text color={c('textMuted')}>{t('files.loading')}</Text> : null}
      {props.files && files.length === 0 ? (
        <Text color={c('textMuted')}>{t('files.none', { query: props.query })}</Text>
      ) : null}
      {shown.map((f, n) => {
        const on = top + n === props.selected;
        return (
          <Text key={f} wrap="truncate-start" {...(on ? { backgroundColor: c('bgSelected') } : {})}>
            <Text color={on ? c('primary') : c('textMuted')} bold={on}>
              {on ? '› ' : '  '}@{f}
            </Text>
          </Text>
        );
      })}
      <Text color={c('textSubtle')}>{t('files.keys')}</Text>
    </Box>
  );
}
