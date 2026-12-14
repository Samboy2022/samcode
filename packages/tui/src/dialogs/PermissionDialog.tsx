/**
 * `⚠ Allow <tool>?` with the preview and the five answers ([S03] §6, [S08] §3.2). Keys 1–5, ↑/↓ + ⏎;
 * Esc denies. Option 5 asks for feedback for the agent. The editable session pattern is Task 4.7.
 */
import type { PermissionAnswer } from '@samcode-code/core';
import { Box, Text, useInput } from 'ink';
import { useState } from 'react';
import { keyed } from '../components/ToolCard.js';
import { split } from '../components/text-buffer.js';
import { useTextInput } from '../components/use-text-input.js';
import { type MessageKey, t } from '../i18n/en.js';
import type { Dialog } from '../state/reducer.js';
import { useTheme } from '../theme/context.js';

type PermissionRequest = Extract<Dialog, { kind: 'permission' }>;

const OPTIONS: { key: MessageKey; answer: PermissionAnswer['answer']; feedback?: boolean }[] = [
  { key: 'permission.once', answer: 'once' },
  { key: 'permission.session', answer: 'session' },
  { key: 'permission.project', answer: 'project' },
  { key: 'permission.deny', answer: 'deny' },
  { key: 'permission.denyFeedback', answer: 'deny', feedback: true },
];

const PREVIEW_LINES = 16;

export function PermissionDialog(props: {
  request: PermissionRequest;
  width: number;
  onAnswer: (a: PermissionAnswer) => void;
}) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const { request } = props;
  const [selected, setSelected] = useState(0);
  const [askingFeedback, setAskingFeedback] = useState(false);
  const pattern = request.suggestedPattern;
  const choose = (i: number): void => {
    const o = OPTIONS[i];
    if (!o) return;
    if (o.feedback) {
      setAskingFeedback(true);
      return;
    }
    props.onAnswer({
      answer: o.answer,
      ...(pattern && (o.answer === 'session' || o.answer === 'project') ? { pattern } : {}),
    });
  };
  useInput(
    (input, key) => {
      if (key.escape) return props.onAnswer({ answer: 'deny' });
      if (key.upArrow) return setSelected((s) => (s + OPTIONS.length - 1) % OPTIONS.length);
      if (key.downArrow) return setSelected((s) => (s + 1) % OPTIONS.length);
      if (key.return) return choose(selected);
      const n = Number(input);
      if (Number.isInteger(n) && n >= 1 && n <= OPTIONS.length) choose(n - 1);
    },
    { isActive: !askingFeedback },
  );
  const feedback = useTextInput({
    isActive: askingFeedback,
    onSubmit: (text) => props.onAnswer({ answer: 'deny', ...(text.trim() ? { feedback: text.trim() } : {}) }),
    onKey: (_i, key) => {
      if (key.escape) {
        setAskingFeedback(false);
        return true;
      }
      return undefined;
    },
  });
  const preview = (request.preview ?? request.subject?.value ?? '').replace(/\n$/, '').split('\n');
  const [fb, fbAt, fbAfter] = split(feedback.buffer);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={c('warning')} width={props.width} paddingX={1}>
      <Text color={c('warning')} bold>
        {glyphs.permission} {t('permission.title', { tool: request.tool })}
      </Text>
      {request.risk === 'high' && request.reason ? <Text color={c('danger')}>{request.reason}</Text> : null}
      {keyed(preview.slice(0, PREVIEW_LINES)).map(({ key, line: l }) => {
        const add = l.startsWith('+') && !l.startsWith('+++');
        const del = l.startsWith('-') && !l.startsWith('---');
        return (
          <Text
            key={key}
            {...(add
              ? { color: c('diffAdd'), backgroundColor: c('diffAddBg') }
              : del
                ? { color: c('diffDel'), backgroundColor: c('diffDelBg') }
                : { color: c('text') })}
          >
            {l || ' '}
          </Text>
        );
      })}
      {preview.length > PREVIEW_LINES ? (
        <Text color={c('textSubtle')}>… {preview.length - PREVIEW_LINES} more lines</Text>
      ) : null}
      <Box flexDirection="column" marginTop={1}>
        {OPTIONS.map((o, i) => (
          <Text
            key={o.key}
            {...(i === selected
              ? { color: c('text'), backgroundColor: c('bgSelected'), bold: true }
              : { color: c('textMuted') })}
          >
            {i === selected ? '› ' : '  '}
            {i + 1}. {t(o.key)}
          </Text>
        ))}
      </Box>
      {pattern ? <Text color={c('textSubtle')}>{t('permission.pattern', { pattern })}</Text> : null}
      {askingFeedback ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={c('textMuted')}>{t('permission.feedback')}</Text>
          <Text color={c('text')}>
            {fb}
            <Text inverse>{fbAt}</Text>
            {fbAfter}
          </Text>
        </Box>
      ) : (
        <Text color={c('textSubtle')}>{t('permission.keys')}</Text>
      )}
    </Box>
  );
}
