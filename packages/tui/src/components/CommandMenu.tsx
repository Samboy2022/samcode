/**
 * The list under the input box while typing `/…` ([S11] §4). Shows up to 8 rows around the
 * selection; placeholders are dimmed with the task that brings them. The fuzzy palette is Task 4.9.
 */
import { Box, Text } from 'ink';
import type { SlashCommand } from '../commands/registry.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

export const MENU_ROWS = 8;

export function CommandMenu(props: { items: readonly SlashCommand[]; selected: number; query: string; width: number }) {
  const { theme } = useTheme();
  const c = theme.color;
  const label = (cmd: SlashCommand) => `/${cmd.name}${cmd.args ? ` ${cmd.args}` : ''}`;
  const col = Math.min(Math.max(...props.items.map((cmd) => label(cmd).length), 8) + 3, 30);
  const top = Math.max(0, Math.min(props.selected - Math.floor(MENU_ROWS / 2), props.items.length - MENU_ROWS));
  const shown = props.items.slice(top, top + MENU_ROWS);
  const below = props.items.length - top - shown.length;
  return (
    <Box flexDirection="column" width={props.width} paddingX={1}>
      {props.items.length === 0 ? (
        <Text color={c('textMuted')}>{t('command.menu.none', { query: props.query })}</Text>
      ) : null}
      {top > 0 ? <Text color={c('textSubtle')}> ↑ {top} more</Text> : null}
      {shown.map((cmd, n) => {
        const on = top + n === props.selected;
        const dim = cmd.later !== undefined;
        const aliases = cmd.aliases?.length ? ` (${cmd.aliases.map((a) => `/${a}`).join(', ')})` : '';
        return (
          <Text key={cmd.name} wrap="truncate-end" {...(on ? { backgroundColor: c('bgSelected') } : {})}>
            <Text color={on ? c('primary') : dim ? c('textSubtle') : c('accent')} bold={on}>
              {on ? '› ' : '  '}
              {label(cmd).padEnd(col)}
            </Text>
            <Text color={on ? c('text') : dim ? c('textSubtle') : c('textMuted')}>
              {t(cmd.description)}
              {aliases}
            </Text>
            {dim ? <Text color={c('textSubtle')}> · {t('command.menu.later', { task: cmd.later ?? '' })}</Text> : null}
          </Text>
        );
      })}
      {below > 0 ? <Text color={c('textSubtle')}> ↓ {below} more</Text> : null}
      <Text color={c('textSubtle')}>{t('command.menu.keys')}</Text>
    </Box>
  );
}
