/**
 * Prompt input ([S03] §6 `InputBox`): rounded border, placeholder, cursor, bracketed paste, history
 * on ↑/↓ for this run. The full editor (persisted history, Ctrl+R, $EDITOR, @ / ! # prefixes) is Task 4.8.
 */
import { Box, type Key, Text } from 'ink';
import { useRef } from 'react';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';
import { split } from './text-buffer.js';
import { useTextInput } from './use-text-input.js';

export function InputBox(props: {
  isActive: boolean;
  busy: boolean;
  width: number;
  onSubmit: (text: string) => void;
  onKey?: (input: string, key: Key, empty: boolean) => boolean | undefined;
}) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  const history = useRef<string[]>([]);
  const pos = useRef(0);
  const { buffer, setText } = useTextInput({
    isActive: props.isActive,
    onSubmit: (text) => {
      if (text.trim() === '') return;
      history.current.push(text);
      pos.current = history.current.length;
      setText('');
      props.onSubmit(text);
    },
    onKey: (input, key) => {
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
  const [before, at, after] = split(buffer);
  const empty = buffer.text === '';
  return (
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
  );
}
