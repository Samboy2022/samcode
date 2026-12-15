/**
 * Model picker ([S11] §3, [S09] §3, [S04] S6.5 AC2): fuzzy search; groups Favourites, Recent and
 * one per provider; columns context and $ in / out per 1M tokens; tags vision, reasoning, free and
 * "chat only" (models without tools, greyed). Tab toggles a favourite. `/model` and Ctrl+O open it.
 */
import type { ModelInfo, ModelRef } from '@samcode-code/core';
import { useEffect, useState } from 'react';
import { Picker, type PickerItem } from '../components/Picker.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

/** Favourite and recently used models (kept by the CLI in the state folder). */
export interface ModelPrefs {
  favourites: ModelRef[];
  recent: ModelRef[];
}

export interface ModelPrefsStore {
  load(): Promise<ModelPrefs>;
  save(prefs: ModelPrefs): Promise<void>;
}

export const RECENT_MAX = 5;

/** `ref` moved to the front of the recent list (deduplicated, capped). */
export function pushRecent(prefs: ModelPrefs, ref: ModelRef): ModelPrefs {
  return { ...prefs, recent: [ref, ...prefs.recent.filter((r) => r !== ref)].slice(0, RECENT_MAX) };
}

export function toggleFavourite(prefs: ModelPrefs, ref: ModelRef): ModelPrefs {
  const on = prefs.favourites.includes(ref);
  return { ...prefs, favourites: on ? prefs.favourites.filter((r) => r !== ref) : [...prefs.favourites, ref] };
}

/** No charge per token (OpenRouter `:free` models and local ones). */
export function isFree(m: ModelInfo): boolean {
  return m.free === true || (m.cost.input === 0 && m.cost.output === 0);
}

export function price(m: ModelInfo): string {
  if (isFree(m)) return t('model.free');
  const f = (v: number) => `$${v < 1 ? v.toFixed(2) : v.toFixed(2).replace(/\.00$/, '')}`;
  return `${f(m.cost.input)} / ${f(m.cost.output)}`;
}

/** `128k`, `1M`, `200k`. */
export function contextSize(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  return `${Math.round(n / 1000)}k`;
}

export function modelTags(m: ModelInfo): string[] {
  const tags: string[] = [];
  if (m.capabilities.vision) tags.push(t('model.tag.vision'));
  if (m.capabilities.reasoning) tags.push(t('model.tag.reasoning'));
  if (!m.capabilities.tools) tags.push(t('model.tag.chatOnly'));
  return tags;
}

/**
 * Picker rows: Favourites, Recent, Free (models with tools that cost nothing), then each provider. A model can be in several groups; ids are
 * `<group>|<ref>` and `value` is the ref (searching shows each model once).
 */
export function modelItems(
  models: readonly ModelInfo[],
  prefs: ModelPrefs,
  current: ModelRef | undefined,
  providerName: (id: string) => string = (id) => id,
): PickerItem[] {
  const byRef = new Map(models.map((m) => [m.ref, m]));
  const item = (group: string, m: ModelInfo): PickerItem => ({
    id: `${group}|${m.ref}`,
    value: m.ref,
    label: m.ref,
    search: isFree(m) ? `${m.name} free` : m.name,
    group,
    detail: `${contextSize(m.context)}  ${price(m)}`,
    tags: modelTags(m),
    dim: !m.capabilities.tools,
    marker: [prefs.favourites.includes(m.ref) ? '★' : '', m.ref === current ? `✓ ${t('model.current')}` : '']
      .filter(Boolean)
      .join(' '),
    ...(m.name !== m.id ? { description: m.name } : {}),
  });
  const pick = (refs: readonly ModelRef[]) => refs.map((r) => byRef.get(r)).filter((m): m is ModelInfo => !!m);
  const fav = pick(prefs.favourites).map((m) => item(t('model.group.favourites'), m));
  const recent = pick(prefs.recent).map((m) => item(t('model.group.recent'), m));
  const free = models
    .filter((m) => isFree(m) && m.capabilities.tools && !m.deprecated)
    .sort((a, b) => a.ref.localeCompare(b.ref))
    .map((m) => item(t('model.group.free'), m));
  const providers = [...new Set(models.map((m) => m.provider))];
  const rest = providers.flatMap((p) =>
    models
      .filter((m) => m.provider === p)
      .sort((a, b) => Number(b.ref === current) - Number(a.ref === current) || a.ref.localeCompare(b.ref))
      .map((m) => item(providerName(p), m)),
  );
  return [...fav, ...recent, ...free, ...rest];
}

export function ModelPicker(props: {
  load: () => Promise<ModelInfo[]>;
  current?: ModelRef;
  width: number;
  prefs?: ModelPrefsStore;
  onSelect: (ref: ModelRef) => void;
  onClose: () => void;
  title?: string;
  hint?: string;
}) {
  useTheme();
  const [models, setModels] = useState<ModelInfo[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [prefs, setPrefs] = useState<ModelPrefs>({ favourites: [], recent: [] });
  // biome-ignore lint/correctness/useExhaustiveDependencies: load once when the picker opens
  useEffect(() => {
    props.load().then(setModels, (e: Error) => setError(e.message));
    props.prefs
      ?.load()
      .then(setPrefs)
      .catch(() => undefined);
  }, []);
  const items = models ? modelItems(models, prefs, props.current) : undefined;
  return (
    <Picker
      title={props.title ?? t('model.title')}
      items={items}
      width={props.width}
      rows={12}
      {...(error ? { error } : {})}
      hint={props.hint ?? t('model.keys')}
      onClose={props.onClose}
      onSelect={(i) => props.onSelect((i.value ?? i.id) as ModelRef)}
      onKey={(_input, key, i) => {
        if (!key.tab || !i) return undefined;
        const next = toggleFavourite(prefs, (i.value ?? i.id) as ModelRef);
        setPrefs(next);
        void props.prefs?.save(next).catch(() => undefined);
        return true;
      }}
    />
  );
}
