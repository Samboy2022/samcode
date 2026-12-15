/**
 * Rewind dialog ([S11] §3, [S13] §5, Task 5.8 / S9.2):
 * Lets the user pick an earlier user message and choose one of three rewind modes:
 *   1. Files + conversation (restore files, truncate conversation, prefill input)
 *   2. Conversation only (truncate conversation, prefill input)
 *   3. Files only (restore files, keep conversation + add system note)
 * Displays the mandatory limitations notice from [S13] §5.
 */
import type { Message } from '@samcode-code/core';
import { Box, Text, useInput } from 'ink';
import { useEffect, useState } from 'react';
import { useTheme } from '../theme/context.js';

export const REWIND_LIMITATIONS_TEXT =
  'Changes made by external programs or by bash in untracked/ignored paths may not be restorable; databases and network side effects are never undone.';

export interface RewindChoice {
  messageId: string;
  messageText: string;
  files: boolean;
  conversation: boolean;
}

const MODES: readonly { label: string; files: boolean; conversation: boolean; hint: string }[] = [
  {
    label: '1. Files + conversation',
    files: true,
    conversation: true,
    hint: 'Restore files, truncate & prefill input',
  },
  { label: '2. Conversation only', files: false, conversation: true, hint: 'Keep files, truncate & prefill input' },
  { label: '3. Files only', files: true, conversation: false, hint: 'Restore files, keep conversation' },
];

function userMessagePreview(m: Message): string {
  const txt = m.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && !p.mention)
    .map((p) => p.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return txt || '(empty message)';
}

export function RewindDialog(props: {
  loadMessages: () => Promise<Message[]>;
  width: number;
  onConfirm: (choice: RewindChoice) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const [messages, setMessages] = useState<Message[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [msgIndex, setMsgIndex] = useState(0);
  const [selected, setSelected] = useState<Message | undefined>();
  const [modeIndex, setModeIndex] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: load once when opened
  useEffect(() => {
    props.loadMessages().then(
      (all) => setMessages(all.filter((m) => m.role === 'user').reverse()),
      (e: Error) => setError(e.message),
    );
  }, []);

  useInput((input, key) => {
    if (key.escape) {
      if (selected) {
        setSelected(undefined);
        return;
      }
      props.onClose();
      return;
    }
    if (!selected) {
      if (!messages || messages.length === 0) return;
      if (key.upArrow) setMsgIndex((i) => Math.max(0, i - 1));
      else if (key.downArrow) setMsgIndex((i) => Math.min(messages.length - 1, i + 1));
      else if (key.return) {
        const picked = messages[msgIndex];
        if (picked) setSelected(picked);
      }
      return;
    }
    if (key.upArrow) setModeIndex((i) => Math.max(0, i - 1));
    else if (key.downArrow) setModeIndex((i) => Math.min(MODES.length - 1, i + 1));
    else if (input === '1' || input === '2' || input === '3') {
      const m = MODES[Number(input) - 1];
      if (m) {
        props.onConfirm({
          messageId: selected.id,
          messageText: userMessagePreview(selected),
          files: m.files,
          conversation: m.conversation,
        });
      }
    } else if (key.return) {
      const m = MODES[modeIndex];
      if (m) {
        props.onConfirm({
          messageId: selected.id,
          messageText: userMessagePreview(selected),
          files: m.files,
          conversation: m.conversation,
        });
      }
    }
  });

  const inner = Math.max(40, props.width - 6);
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.tokens.borderFocus}
      paddingX={1}
      width={Math.min(props.width, 96)}
    >
      <Text bold color={theme.tokens.primary}>
        Rewind session
      </Text>
      {error ? (
        <Text color={theme.tokens.danger}>{error}</Text>
      ) : !messages ? (
        <Text color={theme.tokens.textMuted}>Loading messages…</Text>
      ) : messages.length === 0 ? (
        <Text color={theme.tokens.textMuted}>No user messages to rewind to. Press Esc to close.</Text>
      ) : !selected ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.tokens.textMuted}>Choose a user message (↑/↓, Enter, Esc):</Text>
          {messages.slice(0, 10).map((m, i) => {
            const active = i === msgIndex;
            const preview = userMessagePreview(m).slice(0, inner - 6);
            return (
              <Text
                key={m.id}
                color={active ? theme.tokens.text : theme.tokens.textMuted}
                backgroundColor={active ? theme.tokens.bgSelected : undefined}
              >
                {active ? '▸ ' : '  '}
                {preview}
              </Text>
            );
          })}
        </Box>
      ) : (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.tokens.textMuted}>Rewind to: {userMessagePreview(selected).slice(0, inner - 12)}</Text>
          {MODES.map((m, i) => {
            const active = i === modeIndex;
            return (
              <Text
                key={m.label}
                color={active ? theme.tokens.text : theme.tokens.textMuted}
                backgroundColor={active ? theme.tokens.bgSelected : undefined}
              >
                {active ? '▸ ' : '  '}
                {m.label} — {m.hint}
              </Text>
            );
          })}
        </Box>
      )}
      <Box marginTop={1}>
        <Text color={theme.tokens.warning}>Note: {REWIND_LIMITATIONS_TEXT}</Text>
      </Box>
    </Box>
  );
}
