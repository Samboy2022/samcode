/**
 * Shared fuzzy list dialog ([S03] §6 `Picker`, [S04] S6.5 AC2): models, agents, sessions, themes.
 * Type to search (`fuzzysort`, fzf-style scoring), ↑/↓ PgUp/PgDn move, ⏎ selects, Esc closes;
 * keyboard only. Without a query the items keep their groups (headers); with one they are ranked by
 * score. A secondary column (price, context, date…) is right-aligned; tags follow it.
 */
import fuzzysort from 'fuzzysort';
import { Box, type Key, Text } from 'ink';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';
import type { TokenName } from '../theme/tokens.js';
import { split } from './text-buffer.js';
import { useTextInput } from './use-text-input.js';

export interface PickerItem {
  id: string;
  /** What the item stands for when several rows share it (a model in Favourites and its provider). */
  value?: string;
  label: string;
  /** Extra text searched along with the label (e.g. the model id). */
  search?: string;
  /** Group header (no query): items of a group are shown together, groups in first-seen order. */
  group?: string;
  /** Right-aligned secondary column. */
  detail?: string;
  /** Short tags after the detail (`vision`, `free`…). */
  tags?: string[];
  /** Colour of the label (agent colours). */
  color?: TokenName;
  /** Greyed (e.g. chat-only models). */
  dim?: boolean;
  /** Marker after the label (`✓ current`, `★`). */
  marker?: string;
  /** A second line under the label when selected (descriptions). */
  description?: string;
}

/** Items matching `query`, best first; all items in their order when the query is empty. */
export function rankItems(items: readonly PickerItem[], query: string): PickerItem[] {
  const q = query.trim();
  if (!q) return [...items];
  const seen = new Set<string>();
  return fuzzysort
    .go(q, items, { keys: ['label', (i: PickerItem) => i.search ?? ''], threshold: 0.2 })
    .map((r) => r.obj)
    .filter((i) => {
      const v = i.value ?? i.id;
      if (seen.has(v)) return false;
      seen.add(v);
      return true;
    });
}

/** Rows to draw: group headers (only without a query) and items. */
type Row = { kind: 'header'; text: string } | { kind: 'item'; item: PickerItem; index: number };

function layout(items: readonly PickerItem[], grouped: boolean): Row[] {
  const rows: Row[] = [];
  let last: string | undefined;
  items.forEach((item, index) => {
    if (grouped && item.group && item.group !== last) rows.push({ kind: 'header', text: item.group });
    last = item.group;
    rows.push({ kind: 'item', item, index });
  });
  return rows;
}

export interface PickerProps {
  title: string;
  items: readonly PickerItem[] | undefined;
  width: number;
  onSelect: (item: PickerItem) => void;
  onClose: () => void;
  /** Called when the highlighted item changes (live preview). */
  onMove?: (item: PickerItem | undefined) => void;
  /** Extra keys (Tab for favourites…); return true when handled. */
  onKey?: (input: string, key: Key, item: PickerItem | undefined) => boolean | undefined;
  /** Id to highlight first. */
  initialId?: string;
  error?: string;
  /** Hint line at the bottom. */
  hint?: string;
  rows?: number;
  footer?: ReactNode;
}

export function Picker(props: PickerProps) {
  const { theme, glyphs, plain } = useTheme();
  const c = theme.color;
  const rowsShown = props.rows ?? 10;
  const [selected, setSelected] = useState(0);
  const list = useRef<PickerItem[]>([]);
  const { buffer } = useTextInput({
    isActive: true,
    onSubmit: () => {
      const item = list.current[selected];
      if (item) props.onSelect(item);
    },
    onKey: (input, key) => {
      if (key.escape) {
        props.onClose();
        return true;
      }
      const n = list.current.length;
      const step = key.upArrow ? -1 : key.downArrow ? 1 : key.pageUp ? -rowsShown : key.pageDown ? rowsShown : 0;
      if (step !== 0) {
        setSelected((s) => Math.max(0, Math.min(Math.max(0, n - 1), s + step)));
        return true;
      }
      return props.onKey?.(input, key, list.current[selected]);
    },
  });
  const ranked = useMemo(() => rankItems(props.items ?? [], buffer.text), [props.items, buffer.text]);
  list.current = ranked;
  // Start on `initialId` once the items arrive; reset to the top when the query changes.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !props.items) return;
    started.current = true;
    const i = props.initialId ? props.items.findIndex((x) => x.id === props.initialId) : -1;
    if (i > 0) setSelected(i);
  }, [props.items, props.initialId]);
  const firstQuery = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every query change
  useEffect(() => {
    if (firstQuery.current) {
      firstQuery.current = false;
      return;
    }
    setSelected(0);
  }, [buffer.text]);
  const current = ranked[Math.min(selected, Math.max(0, ranked.length - 1))];
  const onMove = props.onMove;
  // biome-ignore lint/correctness/useExhaustiveDependencies: notify when the highlighted id changes
  useEffect(() => onMove?.(current), [current?.id]);

  const rows = layout(ranked, !buffer.text.trim());
  const selRow = rows.findIndex((r) => r.kind === 'item' && r.index === selected);
  const top = Math.max(0, Math.min(selRow - Math.floor(rowsShown / 2), rows.length - rowsShown));
  const visible = rows.slice(top, top + rowsShown);
  const inner = props.width - 4;
  const detailWidth = Math.min(28, Math.max(0, ...ranked.map((i) => i.detail?.length ?? 0)));
  const tagsWidth = Math.min(30, Math.max(0, ...ranked.map((i) => tagText(i).length)));
  const longest = Math.max(0, ...ranked.map((i) => i.label.length + (i.marker ? i.marker.length + 1 : 0)));
  const room = inner - 2 - (detailWidth ? detailWidth + 1 : 0) - tagsWidth;
  const labelWidth = Math.max(10, Math.min(longest + 1, room));
  const [b, at, a] = split(buffer);
  return (
    <Box
      flexDirection="column"
      borderStyle={plain ? undefined : 'round'}
      borderColor={c('borderFocus')}
      width={props.width}
      paddingX={1}
    >
      <Text color={c('primary')} bold>
        {props.title}
      </Text>
      <Text color={c('text')}>
        {glyphs.user} {b}
        <Text inverse>{at}</Text>
        {a}
      </Text>
      {props.error ? <Text color={c('danger')}>{props.error}</Text> : null}
      {!props.items && !props.error ? <Text color={c('textMuted')}>{t('picker.loading')}</Text> : null}
      {props.items && ranked.length === 0 ? (
        <Text color={c('textMuted')}>{t('picker.empty', { query: buffer.text })}</Text>
      ) : null}
      {visible.map((r) =>
        r.kind === 'header' ? (
          <Text key={`h:${r.text}`} color={c('textSubtle')} bold>
            {r.text}
          </Text>
        ) : (
          <PickerRow
            key={r.item.id}
            item={r.item}
            on={r.index === selected}
            labelWidth={labelWidth}
            detailWidth={detailWidth}
          />
        ),
      )}
      {current?.description ? (
        <Text color={c('textMuted')} wrap="truncate">
          {current.description}
        </Text>
      ) : null}
      {props.footer}
      <Text color={c('textSubtle')}>{props.hint ?? t('picker.keys')}</Text>
    </Box>
  );
}

function tagText(i: PickerItem): string {
  return i.tags?.length ? `  ${i.tags.join(' · ')}` : '';
}

function fit(s: string, w: number): string {
  return s.length > w ? `${s.slice(0, Math.max(0, w - 1))}…` : s.padEnd(w);
}

function PickerRow(props: { item: PickerItem; on: boolean; labelWidth: number; detailWidth: number }) {
  const { theme } = useTheme();
  const c = theme.color;
  const { item, on } = props;
  const marker = item.marker ? ` ${item.marker}` : '';
  const tags = tagText(item);
  const base = item.dim ? c('textSubtle') : on ? c('text') : c('textMuted');
  return (
    <Text wrap="truncate" {...(on ? { backgroundColor: c('bgSelected'), bold: true } : {})}>
      <Text color={on ? c('primary') : base}>{on ? '› ' : '  '}</Text>
      <Text color={item.color && !item.dim ? c(item.color) : base}>{fit(item.label + marker, props.labelWidth)}</Text>
      {props.detailWidth ? <Text color={base}> {(item.detail ?? '').padStart(props.detailWidth)}</Text> : null}
      {tags ? <Text color={c('textSubtle')}>{tags}</Text> : null}
    </Text>
  );
}
