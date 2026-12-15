/** Effects of the shell that only read UI state: model info, turn notifications, queued messages. */
import type { CoreAPI, ModelInfo, ModelRef } from '@samcode-code/core';
import { useStdout } from 'ink';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/en.js';
import { NOTIFY_AFTER_MS, type Notifier } from '../notify.js';
import type { UiState } from './reducer.js';

/** The current model's catalogue entry (context window, vision): disk only, no network. */
export function useModelInfo(client: CoreAPI, model: ModelRef | undefined): ModelInfo | undefined {
  const [info, setInfo] = useState<ModelInfo | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (!model) return;
    client
      .listModels()
      .then((models) => live && setInfo(models.find((m) => m.ref === model)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, model]);
  return info;
}

/** Bell / OS notification when a turn that ran > 30 s ends or stops for permission (S6.6 AC3). */
export function useTurnNotifications(state: UiState, notifier: Notifier, project: string): void {
  const turnStart = useRef<number | undefined>(undefined);
  const notify = useRef(notifier);
  notify.current = notifier;
  useEffect(() => {
    if (state.busy) {
      turnStart.current ??= Date.now();
      return;
    }
    const start = turnStart.current;
    turnStart.current = undefined;
    if (start !== undefined && Date.now() - start > NOTIFY_AFTER_MS)
      notify.current('samcode', t('notify.done', { what: project }));
  }, [state.busy, project]);
  const waitingFor = state.dialogs.find((d) => d.kind === 'permission');
  const askedId = waitingFor?.kind === 'permission' ? waitingFor.requestId : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per permission request
  useEffect(() => {
    if (waitingFor?.kind !== 'permission') return;
    const start = turnStart.current;
    if (start !== undefined && Date.now() - start > NOTIFY_AFTER_MS)
      notify.current('samcode', t('notify.permission', { tool: waitingFor.tool }));
  }, [askedId]);
}

/**
 * Messages typed while the agent works (FR-2.9): they leave the list when the turn takes them (they
 * arrive as user messages); what is left when the turn ends goes back into the input (`restore`).
 */
export function useQueuedMessages(state: UiState) {
  const [queued, setQueued] = useState<string[]>([]);
  const [restore, setRestore] = useState<{ text: string; seq: number } | undefined>();
  const lastUser = state.done.findLast((d) => d.kind === 'user');
  // biome-ignore lint/correctness/useExhaustiveDependencies: when a new user message arrives
  useEffect(() => {
    if (lastUser?.kind !== 'user') return;
    setQueued((q) => (q[0] !== undefined && lastUser.text.startsWith(q[0]) ? q.slice(1) : q));
  }, [lastUser?.id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: when the turn ends
  useEffect(() => {
    if (state.busy || queued.length === 0) return;
    setRestore({ text: queued.join('\n'), seq: Date.now() });
    setQueued([]);
  }, [state.busy]);
  return { queued, setQueued, restore };
}

/** Custom theme problems, at start and whenever a theme file changes ([S04] S7.2 AC2). */
export function useThemeProblems(error: string | undefined, note: (text: string, tone: 'warning') => void): void {
  useEffect(() => {
    if (error) note(t('theme.problem', { error }), 'warning');
  }, [error, note]);
}

/**
 * Repaint everything after the terminal width changes ([S03] §6). When a window narrows, the
 * terminal re-wraps Ink's last frame onto more rows than Ink knows about, so its erase leaves
 * copies of the input box and live text behind. Clear the screen and scrollback once the resize
 * settles, then remount `<Static>` (returned key) so the conversation is reprinted at the new width.
 */
export function useResizeRepaint(columns: number, delayMs = 120): number {
  const { write } = useStdout();
  const [key, setKey] = useState(0);
  const last = useRef(columns);
  useEffect(() => {
    if (columns === last.current) return;
    const id = setTimeout(() => {
      last.current = columns;
      write('\x1b[2J\x1b[3J\x1b[H');
      setKey((k) => k + 1);
    }, delayMs);
    return () => clearTimeout(id);
  }, [columns, delayMs, write]);
  return key;
}
