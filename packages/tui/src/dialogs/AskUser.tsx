/** `ask_user` questions ([S08] §2.4): pick an option (1–9, ↑↓ ⏎) or type an answer; Esc skips. Full version: Task 4.7. */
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
  onAnswer: (a: string) => void;
  onSkip: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.color;
  const options = props.request.options ?? [];
  const [selected, setSelected] = useState(0);
  const { buffer } = useTextInput({
    isActive: true,
    onSubmit: (text) => {
      if (text.trim()) return props.onAnswer(text.trim());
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
      const n = Number(input);
      if (buffer.text === '' && Number.isInteger(n) && n >= 1 && n <= options.length) {
        props.onAnswer(options[n - 1] as string);
        return true;
      }
      return undefined;
    },
  });
  const [b, at, a] = split(buffer);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={c('info')} width={props.width} paddingX={1}>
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
          {i + 1}. {o}
        </Text>
      ))}
      <Text color={c('text')}>
        › {b}
        <Text inverse>{at}</Text>
        {a}
      </Text>
      <Text color={c('textSubtle')}>{t('question.keys')}</Text>
    </Box>
  );
}
