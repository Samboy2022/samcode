/**
 * `⚠ Allow <tool>?` ([S03] §6, [S08] §3.2, [S04] S6.5 AC1): the preview (diff for edits, the full
 * command for bash, the domain for web fetches), then the five answers on keys 1–5 (or ↑/↓ ⏎); Esc
 * denies. Tab edits the rule pattern a "session"/"project" answer stores; option 5 asks for feedback.
 */
import type { PermissionAnswer } from '@samcode-code/core';
import { Box, Text, useInput } from 'ink';
import { useState } from 'react';
import { DiffView } from '../components/DiffView.js';
import { keyed } from '../components/keyed.js';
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

export type PreviewKind = 'diff' | 'domain' | 'text';

/** What the preview is: a unified diff, a URL (show its domain) or plain text (commands, paths). */
export function previewOf(r: Pick<PermissionRequest, 'preview' | 'subject' | 'tool'>): {
  kind: PreviewKind;
  text: string;
} {
  const text = (r.preview ?? r.subject?.value ?? '').replace(/\n$/, '');
  if (/^@@ /m.test(text)) return { kind: 'diff', text };
  if (/^https?:\/\//i.test(text.trim())) {
    try {
      return { kind: 'domain', text: new URL(text.trim()).host };
    } catch {
      return { kind: 'text', text };
    }
  }
  return { kind: 'text', text };
}

export function PermissionDialog(props: {
  request: PermissionRequest;
  width: number;
  onAnswer: (a: PermissionAnswer) => void;
}) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  const { request } = props;
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<'choose' | 'feedback' | 'pattern'>('choose');
  const [pattern, setPattern] = useState(request.suggestedPattern);
  const choose = (i: number): void => {
    const o = OPTIONS[i];
    if (!o) return;
    if (o.feedback) {
      setMode('feedback');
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
      if (key.tab && pattern !== undefined) return setMode('pattern');
      if (key.upArrow) return setSelected((s) => (s + OPTIONS.length - 1) % OPTIONS.length);
      if (key.downArrow) return setSelected((s) => (s + 1) % OPTIONS.length);
      if (key.return) return choose(selected);
      const n = Number(input);
      if (Number.isInteger(n) && n >= 1 && n <= OPTIONS.length) choose(n - 1);
    },
    { isActive: mode === 'choose' },
  );
  const feedback = useTextInput({
    isActive: mode === 'feedback',
    onSubmit: (text) => props.onAnswer({ answer: 'deny', ...(text.trim() ? { feedback: text.trim() } : {}) }),
    onKey: (_i, key) => {
      if (key.escape) {
        setMode('choose');
        return true;
      }
      return undefined;
    },
  });
  const patternInput = useTextInput({
    isActive: mode === 'pattern',
    initial: request.suggestedPattern ?? '',
    onSubmit: (text) => {
      if (text.trim()) setPattern(text.trim());
      setMode('choose');
    },
    onKey: (_i, key) => {
      if (key.escape) {
        setMode('choose');
        return true;
      }
      return undefined;
    },
  });
  const preview = previewOf(request);
  const lines = preview.text.split('\n');
  const field = mode === 'feedback' ? feedback.buffer : patternInput.buffer;
  const [fb, fbAt, fbAfter] = split(field);
  return (
    <Box
      flexDirection="column"
      borderStyle={plain ? undefined : 'round'}
      borderColor={c('warning')}
      width={props.width}
      paddingX={1}
    >
      <Text color={c('warning')} bold>
        {glyphs.permission} {t('permission.title', { tool: request.tool })}
      </Text>
      {request.risk === 'high' && request.reason ? <Text color={c('danger')}>{request.reason}</Text> : null}
      {preview.kind === 'diff' ? (
        <DiffView diff={preview.text} width={props.width - 4} maxRows={PREVIEW_LINES} />
      ) : preview.kind === 'domain' ? (
        <Text color={c('text')}>{t('permission.domain', { domain: preview.text })}</Text>
      ) : (
        keyed(lines.slice(0, PREVIEW_LINES)).map(({ key, line }) => (
          <Text key={key} color={c('text')}>
            {line || ' '}
          </Text>
        ))
      )}
      {preview.kind === 'text' && lines.length > PREVIEW_LINES ? (
        <Text color={c('textSubtle')}>… {lines.length - PREVIEW_LINES} more lines</Text>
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
      {mode === 'choose' && pattern ? (
        <Text color={c('textSubtle')}>{t('permission.pattern', { pattern })}</Text>
      ) : null}
      {mode === 'choose' ? (
        <Text color={c('textSubtle')}>{t(pattern ? 'permission.keysPattern' : 'permission.keys')}</Text>
      ) : (
        <Box flexDirection="column" marginTop={1}>
          <Text color={c('textMuted')}>
            {t(mode === 'feedback' ? 'permission.feedback' : 'permission.editPattern')}
          </Text>
          <Text color={c('text')}>
            {fb}
            <Text inverse>{fbAt}</Text>
            {fbAfter}
          </Text>
        </Box>
      )}
    </Box>
  );
}
