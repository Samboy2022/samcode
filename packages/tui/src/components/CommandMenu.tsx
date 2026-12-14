/** The list under the input box while typing `/…` ([S11] §4). The fuzzy palette (Ctrl+K) is Task 4.9. */
import { Box, Text } from 'ink';
import type { SlashCommand } from '../commands/builtin.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

export function CommandMenu(props: { items: readonly SlashCommand[]; selected: number; query: string; width: number }) {
  const { theme } = useTheme();
  const c = theme.color;
  const label = (cmd: SlashCommand) => `/${cmd.name}${cmd.args ? ` ${cmd.args}` : ''}`;
  const col = Math.max(...props.items.map((cmd) => label(cmd).length), 8) + 3;
  return (
    <Box flexDirection="column" width={props.width} paddingX={1}>
      {props.items.length === 0 ? (
        <Text color={c('textMuted')}>{t('command.menu.none', { query: props.query })}</Text>
      ) : (
        props.items.map((cmd, i) => {
          const on = i === props.selected;
          const aliases = cmd.aliases?.length ? ` (${cmd.aliases.map((a) => `/${a}`).join(', ')})` : '';
          return (
            <Text key={cmd.name} {...(on ? { backgroundColor: c('bgSelected') } : {})}>
              <Text color={on ? c('primary') : c('accent')} bold={on}>
                {on ? '› ' : '  '}
                {label(cmd).padEnd(col)}
              </Text>
              <Text color={on ? c('text') : c('textMuted')}>
                {t(cmd.description)}
                {aliases}
              </Text>
            </Text>
          );
        })
      )}
      <Text color={c('textSubtle')}>{t('command.menu.keys')}</Text>
    </Box>
  );
}
