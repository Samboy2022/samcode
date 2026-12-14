/**
 * `/model` picker ([S09] §3, prototype `ModelPicker`): type to filter, ↑/↓ move, ⏎ select, Esc close;
 * price column ($ in / out per 1M tokens) and ✓ on the current model. Favourites, groups and
 * fuzzy search arrive with the shared `Picker` (Task 4.7).
 */
import type { ModelInfo, ModelRef } from '@samcode-code/core';
import { Box, Text } from 'ink';
import { useEffect, useMemo, useState } from 'react';
import { split } from '../components/text-buffer.js';
import { useTextInput } from '../components/use-text-input.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

const ROWS = 10;

export function price(m: ModelInfo): string {
  if (m.free || (m.cost.input === 0 && m.cost.output === 0)) return t('model.free');
  const f = (v: number) => `$${v < 1 ? v.toFixed(2) : v.toFixed(2).replace(/\.00$/, '')}`;
  return `${f(m.cost.input)} / ${f(m.cost.output)}`;
}

/** Models matching every word of `filter` (in ref or name), current model first. */
export function filterModels(models: readonly ModelInfo[], filter: string, current?: ModelRef): ModelInfo[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = models.filter((m) => {
    const hay = `${m.ref} ${m.name}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return [...hits.filter((m) => m.ref === current), ...hits.filter((m) => m.ref !== current)];
}

export function ModelPicker(props: {
  load: () => Promise<ModelInfo[]>;
  current?: ModelRef;
  width: number;
  onSelect: (ref: ModelRef) => void;
  onClose: () => void;
}) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const [models, setModels] = useState<ModelInfo[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [selected, setSelected] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once when the picker opens
  useEffect(() => {
    props.load().then(setModels, (e: Error) => setError(e.message));
  }, []);
  const { buffer } = useTextInput({
    isActive: true,
    onSubmit: () => {
      const m = list[selected];
      if (m) props.onSelect(m.ref);
    },
    onKey: (_i, key) => {
      if (key.escape) {
        props.onClose();
        return true;
      }
      if (key.upArrow) {
        setSelected((s) => Math.max(0, s - 1));
        return true;
      }
      if (key.downArrow) {
        setSelected((s) => Math.min(Math.max(0, list.length - 1), s + 1));
        return true;
      }
      if (key.pageDown) {
        setSelected((s) => Math.min(Math.max(0, list.length - 1), s + ROWS));
        return true;
      }
      if (key.pageUp) {
        setSelected((s) => Math.max(0, s - ROWS));
        return true;
      }
      return undefined;
    },
  });
  const list = useMemo(
    () => filterModels(models ?? [], buffer.text, props.current),
    [models, buffer.text, props.current],
  );
  // Typing changes the list: keep the cursor on it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every filter change
  useEffect(() => setSelected(0), [buffer.text]);
  const top = Math.max(0, Math.min(selected - Math.floor(ROWS / 2), list.length - ROWS));
  const visible = list.slice(top, top + ROWS);
  const nameWidth = Math.max(20, props.width - 30);
  const [b, at, a] = split(buffer);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={c('borderFocus')} width={props.width} paddingX={1}>
      <Text color={c('primary')} bold>
        {t('model.title')}
      </Text>
      <Text color={c('text')}>
        {glyphs.user} {b}
        <Text inverse>{at}</Text>
        {a}
      </Text>
      {error ? <Text color={c('danger')}>{error}</Text> : null}
      {!models && !error ? <Text color={c('textMuted')}>{t('model.loading')}</Text> : null}
      {models && list.length === 0 ? (
        <Text color={c('textMuted')}>{t('model.empty', { filter: buffer.text })}</Text>
      ) : null}
      {visible.map((m, i) => {
        const on = top + i === selected;
        const ref = m.ref.length > nameWidth ? `${m.ref.slice(0, nameWidth - 1)}…` : m.ref.padEnd(nameWidth);
        return (
          <Text
            key={m.ref}
            {...(on ? { backgroundColor: c('bgSelected'), color: c('text'), bold: true } : { color: c('textMuted') })}
          >
            {on ? '› ' : '  '}
            {ref} <Text color={m.free ? c('success') : c('textMuted')}>{price(m).padEnd(16)}</Text>
            {m.ref === props.current ? (
              <Text color={c('success')}>
                {glyphs.toolDone} {t('model.current')}
              </Text>
            ) : null}
          </Text>
        );
      })}
      {list[selected] ? <Text color={c('textSubtle')}>ID: {list[selected]?.ref}</Text> : null}
      <Text color={c('textSubtle')}>{t('model.filter')}</Text>
    </Box>
  );
}
