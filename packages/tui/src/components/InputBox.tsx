/**
 * Prompt input ([S03] §6 `InputBox`): rounded border, placeholder, cursor, bracketed paste, history
 * on ↑/↓ for this run, and the `/` command menu. The full editor (persisted history, Ctrl+R, $EDITOR,
 * @ ! # prefixes) is Task 4.8.
 */
import { Box, type Key, Text } from 'ink';
import { useEffect, useRef, useState } from 'react';
import { type SlashCommand, suggestCommands } from '../commands/builtin.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';
import { CommandMenu } from './CommandMenu.js';
import { split } from './text-buffer.js';
import { useTextInput } from './use-text-input.js';

export function InputBox(props: {
  isActive: boolean;
  busy: boolean;
  width: number;
  onSubmit: (text: string) => void;
  onKey?: (input: string, key: Key, empty: boolean) => boolean | undefined;
  /** Slash commands for the `/` menu; no menu without them. */
  commands?: readonly SlashCommand[];
  /** Told when the `/` menu opens or closes (Esc closes it instead of stopping the turn). */
  onMenuChange?: (open: boolean) => void;
}) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  const history = useRef<string[]>([]);
  const pos = useRef(0);
  const [selected, setSelected] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  // Assigned below once the buffer exists; read by the key handlers of the same render.
  let menu: SlashCommand[] | undefined;
  const { buffer, setText } = useTextInput({
    isActive: props.isActive,
    onSubmit: (raw) => {
      // ⏎ on the menu runs the highlighted command.
      const pick = menu?.[selected];
      const text = pick ? `/${pick.name}` : raw;
      if (text.trim() === '') return;
      history.current.push(text);
      pos.current = history.current.length;
      setText('');
      props.onSubmit(text);
    },
    onKey: (input, key) => {
      if (menu) {
        const n = menu.length;
        const pick = menu[selected];
        if (key.escape) {
          setDismissed(true);
          return true;
        }
        if (key.upArrow && n > 0) {
          setSelected((s) => (s + n - 1) % n);
          return true;
        }
        if (key.downArrow && n > 0) {
          setSelected((s) => (s + 1) % n);
          return true;
        }
        if (key.tab && pick) {
          setText(`/${pick.name}${pick.args ? ' ' : ''}`);
          return true;
        }
      }
      if (props.onKey?.(input, key, buffer.text === '')) return true;
      const h = history.current;
      if (key.upArrow && pos.current > 0) {
        pos.current--;
        setText(h[pos.current] ?? '');
        return true;
      }
      if (key.downArrow && pos.current < h.length) {
        pos.current++;
        setText(h[pos.current] ?? '');
        return true;
      }
      return undefined;
    },
  });
  menu = props.commands && !dismissed && props.isActive ? suggestCommands(buffer.text, props.commands) : undefined;
  const menuOpen = menu !== undefined;
  // A new query starts at the top and reopens a menu closed with Esc.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every text change
  useEffect(() => {
    setSelected(0);
    setDismissed(false);
  }, [buffer.text]);
  const onMenuChange = props.onMenuChange;
  useEffect(() => onMenuChange?.(menuOpen), [menuOpen, onMenuChange]);
  const [before, at, after] = split(buffer);
  const empty = buffer.text === '';
  return (
    <Box flexDirection="column">
      <Box
        borderStyle={plain ? undefined : 'round'}
        borderColor={props.isActive ? c('borderFocus') : c('border')}
        width={props.width}
        paddingX={1}
      >
        <Text color={c('accent')}>{glyphs.user} </Text>
        {empty ? (
          <Text>
            {props.isActive ? <Text inverse> </Text> : null}
            <Text color={c('textSubtle')}>{props.busy ? t('input.busy') : t('input.placeholder')}</Text>
          </Text>
        ) : (
          <Text color={c('text')}>
            {before}
            {props.isActive ? <Text inverse>{at === '\n' ? ' ' : at}</Text> : at}
            {at === '\n' ? '\n' : ''}
            {after}
          </Text>
        )}
      </Box>
      {menu ? <CommandMenu items={menu} selected={selected} query={buffer.text.slice(1)} width={props.width} /> : null}
    </Box>
  );
}
