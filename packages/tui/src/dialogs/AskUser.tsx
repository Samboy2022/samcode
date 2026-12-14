/**
 * `ask_user` questions ([S08] §2.4, [S04] S6.5 AC3): pick an option (1–9, ↑↓ ⏎) or type an answer;
 * with `multiple`, Space ticks options and ⏎ sends the ticked ones. Esc cancels (skips).
 */
import { Box, Text } from 'ink';
import { useState } from 'react';
import { split } from '../components/text-buffer.js';
import { useTextInput } from '../components/use-text-input.js';
import { t } from '../i18n/en.js';
import type { Dialog } from '../state/reducer.js';
import { useTheme } from '../theme/context.js';

type Question = Extract<Dialog, { kind: 'question' }>;

export function AskUser(props: {
  request: Question;
  width: number;
  onAnswer: (a: string | string[]) => void;
  onSkip: () => void;
}) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  const options = props.request.options ?? [];
  const multiple = props.request.multiple === true && options.length > 0;
  const [selected, setSelected] = useState(0);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const toggle = (i: number) =>
    setTicked((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const { buffer } = useTextInput({
    isActive: true,
    onSubmit: (text) => {
      if (text.trim()) return props.onAnswer(text.trim());
      if (multiple) {
        const picked = options.filter((_, i) => ticked.has(i));
        return props.onAnswer(picked.length ? picked : [options[selected] as string]);
      }
      const o = options[selected];
      if (o !== undefined) props.onAnswer(o);
    },
    onKey: (input, key) => {
      if (key.escape) {
        props.onSkip();
        return true;
      }
      if (options.length > 0 && key.upArrow) {
        setSelected((s) => Math.max(0, s - 1));
        return true;
      }
      if (options.length > 0 && key.downArrow) {
        setSelected((s) => Math.min(options.length - 1, s + 1));
        return true;
      }
      if (multiple && buffer.text === '' && input === ' ') {
        toggle(selected);
        return true;
      }
      const n = Number(input);
      if (buffer.text === '' && Number.isInteger(n) && n >= 1 && n <= options.length) {
        if (multiple) toggle(n - 1);
        else props.onAnswer(options[n - 1] as string);
        return true;
      }
      return undefined;
    },
  });
  const [b, at, a] = split(buffer);
  return (
    <Box
      flexDirection="column"
      borderStyle={plain ? undefined : 'round'}
      borderColor={c('info')}
      width={props.width}
      paddingX={1}
    >
      <Text color={c('info')} bold>
        {t('question.title')}
      </Text>
      <Text color={c('text')}>{props.request.question}</Text>
      {options.map((o, i) => (
        <Text
          key={o}
          {...(i === selected ? { color: c('text'), backgroundColor: c('bgSelected') } : { color: c('textMuted') })}
        >
          {i === selected ? '› ' : '  '}
          {multiple ? `${ticked.has(i) ? glyphs.todoDone : glyphs.todoPending} ` : ''}
          {i + 1}. {o}
        </Text>
      ))}
      <Text color={c('text')}>
        › {b}
        <Text inverse>{at}</Text>
        {a}
      </Text>
      <Text color={c('textSubtle')}>{t(multiple ? 'question.keysMultiple' : 'question.keys')}</Text>
    </Box>
  );
}
