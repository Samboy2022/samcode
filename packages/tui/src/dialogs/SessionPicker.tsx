/**
 * Session picker shell ([S11] §3; data and resume in Phase 5, Task 5.7): this project's sessions
 * with title, relative date, model and cost.
 */
import type { SessionInfo } from '@samcode-code/core';
import { useEffect, useState } from 'react';
import { Picker, type PickerItem } from '../components/Picker.js';
import { formatUsd } from '../components/StatusBar.js';
import { t } from '../i18n/en.js';

/** `just now`, `5m ago`, `3h ago`, `2d ago`, or the date. */
export function relativeDate(iso: string, now = Date.now()): string {
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const m = Math.floor(ms / 60_000);
  if (m < 1) return t('time.now');
  if (m < 60) return t('time.minutes', { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t('time.hours', { n: h });
  const d = Math.floor(h / 24);
  if (d < 30) return t('time.days', { n: d });
  return iso.slice(0, 10);
}

export function sessionItems(sessions: readonly SessionInfo[], now = Date.now()): PickerItem[] {
  return [...sessions]
    .filter((s) => s.parentId === undefined)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((s) => ({
      id: s.id,
      label: s.title || t('session.untitled'),
      search: `${s.model} ${s.id}`,
      detail: relativeDate(s.updatedAt, now),
      tags: [s.model, `$${formatUsd(s.cost.costUsd)}`],
      description: `${s.id} · ${s.agent}`,
    }));
}

export function SessionPicker(props: {
  load: () => Promise<SessionInfo[]>;
  width: number;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<PickerItem[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once when the picker opens
  useEffect(() => {
    props.load().then(
      (s) => setItems(sessionItems(s)),
      (e: Error) => setError(e.message),
    );
  }, []);
  return (
    <Picker
      title={t('session.title')}
      items={items}
      width={props.width}
      {...(error ? { error } : {})}
      onClose={props.onClose}
      onSelect={(i) => props.onSelect(i.id)}
    />
  );
}
