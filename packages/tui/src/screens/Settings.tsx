/**
 * `/settings` ([S04] S7.4, [S10] §5, [S11] §6): groups on the left, fields on the right, the target
 * file at the bottom (`tab` cycles User / Project / Project local). A change is saved when made, through
 * `updateConfig` (core keeps JSONC comments and checks the value; an invalid one is shown inline and not
 * saved). Changes that let SamCode do more without asking are confirmed first; managed keys show 🔒.
 * Permissions also lists decided folders (⏎ revokes); Theme previews as you move.
 */
import type { ConfigScope, CoreAPI, ProviderInfo } from '@samcode-code/core';
import { Box, Text, useInput, useWindowSize } from 'ink';
import { useCallback, useEffect, useState } from 'react';
import { KEYS } from '../commands/info.js';
import { useTextInput } from '../components/use-text-input.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';
import {
  display,
  type GroupId,
  getPath,
  parseInput,
  relaxes,
  type SettingField,
  settingGroups,
} from './settings-fields.js';

/** What the screen reads from the host (the CLI): files per scope, managed keys, trust decisions. */
export interface SettingsHost {
  scopes: readonly { scope: ConfigScope; file: string }[];
  /** The keys set in one scope's file (not merged). */
  read: (scope: ConfigScope) => Record<string, unknown>;
  /** Dotted keys set by managed settings ([S10] §6). */
  locked: () => readonly string[];
  trustedFolders: () => readonly { path: string; trusted: boolean; decidedAt: string }[];
  revokeTrust: (folder: string) => Promise<void> | void;
}

type Row =
  | { kind: 'field'; field: SettingField }
  | { kind: 'info'; label: string; value?: string }
  | { kind: 'trust'; path: string; trusted: boolean };

type Mode =
  | { name: 'browse' }
  | { name: 'select'; field: SettingField; choice: number }
  | { name: 'text'; field: SettingField }
  | { name: 'confirm'; field: SettingField; value: unknown; from: unknown };

const GROUP_WIDTH = 15;
const LABEL_WIDTH = 30;
const SCOPE_LABEL: Record<ConfigScope, string> = { user: 'User', project: 'Project', local: 'Project local' };

function rowsFor(
  id: GroupId,
  fields: SettingField[],
  o: { config: Record<string, unknown>; providers: readonly ProviderInfo[]; host: SettingsHost },
): Row[] {
  const rows: Row[] = fields.map((field) => ({ kind: 'field', field }));
  if (id === 'permissions') {
    const folders = o.host.trustedFolders();
    rows.push({
      kind: 'info',
      label: t('settings.trust.title'),
      ...(folders.length ? {} : { value: t('settings.none') }),
    });
    for (const f of folders) rows.push({ kind: 'trust', path: f.path, trusted: f.trusted });
  }
  if (id === 'providers') {
    for (const p of o.providers)
      rows.unshift({ kind: 'info', label: p.name, value: p.configured ? t('settings.provider.ready') : '—' });
    rows.push({ kind: 'info', label: t('settings.provider.hint') });
  }
  if (id === 'keybindings') {
    for (const [keys, what] of KEYS) rows.push({ kind: 'info', label: keys, value: what });
    rows.push({ kind: 'info', label: t('settings.keys.later') });
  }
  if (id === 'mcp') {
    const servers = Object.keys((o.config.mcp ?? {}) as Record<string, unknown>);
    for (const name of servers)
      rows.push({ kind: 'field', field: { key: `mcp.${name}.enabled`, label: name, kind: { type: 'toggle' } } });
    rows.push({ kind: 'info', label: t(servers.length ? 'settings.mcp.later' : 'settings.mcp.none') });
  }
  return rows;
}

export function Settings(props: { client: CoreAPI; host: SettingsHost; width: number; onClose: () => void }) {
  const { theme, preview, themeNames, themeError } = useTheme();
  const c = theme.color;
  const { rows: termRows } = useWindowSize();
  const groups = settingGroups(themeNames);
  const [groupIdx, setGroupIdx] = useState(0);
  const [rowIdx, setRowIdx] = useState(0);
  const [focus, setFocus] = useState<'groups' | 'fields'>('groups');
  const [scopeIdx, setScopeIdx] = useState(0);
  const [mode, setMode] = useState<Mode>({ name: 'browse' });
  const [message, setMessage] = useState<{ text: string; tone: 'success' | 'danger' } | undefined>();
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [providers, setProviders] = useState<readonly ProviderInfo[]>([]);
  const [version, setVersion] = useState(0);

  const target = props.host.scopes[scopeIdx] ?? props.host.scopes[0];
  const scopeValues = target ? props.host.read(target.scope) : {};
  const locked = props.host.locked();
  const isLocked = (key: string) => locked.some((k) => k === key || k.startsWith(`${key}.`) || key.startsWith(`${k}.`));
  const group = groups[groupIdx] ?? groups[0];
  const rows = group ? rowsFor(group.id, group.fields, { config, providers, host: props.host }) : [];
  // Problems with custom theme files show under Appearance ([S03] §3.1).
  if (group?.id === 'appearance' && themeError)
    for (const line of themeError.split('\n')) rows.push({ kind: 'info', label: `⚠ ${line}` });
  const row = focus === 'fields' ? rows[rowIdx] : undefined;

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload after each save (version)
  useEffect(() => {
    props.client.getConfig().then(setConfig, () => undefined);
    props.client.listProviders().then(setProviders, () => undefined);
  }, [version]);

  const write = useCallback(
    async (field: SettingField, value: unknown) => {
      if (!target) return;
      try {
        await props.client.updateConfig(target.scope, { [field.key]: value });
        setMessage({ text: t('settings.saved', { label: field.label, file: target.file }), tone: 'success' });
      } catch (err) {
        setMessage({ text: (err as Error).message, tone: 'danger' });
      }
      setVersion((v) => v + 1);
    },
    [props.client, target],
  );

  const save = (field: SettingField, value: unknown) => {
    setMode({ name: 'browse' });
    if (isLocked(field.key)) return setMessage({ text: t('settings.locked', { key: field.key }), tone: 'danger' });
    const from = getPath(config, field.key);
    if (relaxes(field.key, from, value)) return setMode({ name: 'confirm', field, value, from });
    void write(field, value);
  };

  const { buffer, setText } = useTextInput({
    isActive: mode.name === 'text',
    onSubmit: (raw) => {
      if (mode.name === 'text') save(mode.field, parseInput(mode.field.kind, raw));
    },
    onKey: (_input, key) => {
      if (key.escape) {
        setMode({ name: 'browse' });
        return true;
      }
      return undefined;
    },
  });

  const open = (r: Row) => {
    setMessage(undefined);
    if (r.kind === 'trust') {
      void Promise.resolve(props.host.revokeTrust(r.path)).then(() => {
        setMessage({ text: t('settings.trust.revoked', { folder: r.path }), tone: 'success' });
        setVersion((v) => v + 1);
      });
      return;
    }
    if (r.kind !== 'field') return;
    const f = r.field;
    if (isLocked(f.key)) return setMessage({ text: t('settings.locked', { key: f.key }), tone: 'danger' });
    const current = getPath(config, f.key);
    if (f.kind.type === 'toggle') return save(f, !current);
    if (f.kind.type === 'select') {
      const at = f.kind.options.indexOf(String(current ?? f.kind.options[0]));
      return setMode({ name: 'select', field: f, choice: Math.max(0, at) });
    }
    setText(display(f.kind, getPath(scopeValues, f.key) ?? current));
    setMode({ name: 'text', field: f });
  };

  useInput(
    (input, key) => {
      if (mode.name === 'confirm') {
        if (input === 'y' || key.return) void write(mode.field, mode.value);
        setMode({ name: 'browse' });
        return;
      }
      if (mode.name === 'select') {
        const options = mode.field.kind.type === 'select' ? mode.field.kind.options : [];
        const move = (d: number) => {
          const choice = (mode.choice + d + options.length) % options.length;
          setMode({ ...mode, choice });
          if (mode.field.key === 'theme') preview?.(options[choice]);
        };
        if (key.upArrow) move(-1);
        else if (key.downArrow) move(1);
        else if (key.return) {
          if (mode.field.key === 'theme') preview?.(undefined);
          save(mode.field, options[mode.choice]);
        } else if (key.escape) {
          if (mode.field.key === 'theme') preview?.(undefined);
          setMode({ name: 'browse' });
        }
        return;
      }
      if (key.escape) return props.onClose();
      if (key.tab) return setScopeIdx((i) => (i + 1) % Math.max(1, props.host.scopes.length));
      if (focus === 'groups') {
        if (key.upArrow) setGroupIdx((i) => (i + groups.length - 1) % groups.length);
        if (key.downArrow) setGroupIdx((i) => (i + 1) % groups.length);
        if (key.upArrow || key.downArrow) setRowIdx(0);
        if ((key.rightArrow || key.return) && rows.length) setFocus('fields');
        return;
      }
      if (key.leftArrow) return setFocus('groups');
      if (key.upArrow) setRowIdx((i) => (i + rows.length - 1) % rows.length);
      if (key.downArrow) setRowIdx((i) => (i + 1) % rows.length);
      if ((key.return || input === ' ') && row) open(row);
      // ⌫ removes the key from the target file (the value from other files or the default applies).
      if ((key.backspace || key.delete) && row?.kind === 'field') save(row.field, undefined);
    },
    { isActive: mode.name !== 'text' },
  );

  const visible = Math.max(6, (termRows || 30) - 9);
  const top = Math.max(0, Math.min(rowIdx - Math.floor(visible / 2), rows.length - visible));
  const rightWidth = Math.max(20, props.width - GROUP_WIDTH - 5);

  const shownValue = (f: SettingField) => {
    const own = getPath(scopeValues, f.key);
    if (own !== undefined) return { text: display(f.kind, own), muted: false };
    const effective = getPath(config, f.key);
    return {
      text:
        effective === undefined ? t('settings.default') : `${display(f.kind, effective)} ${t('settings.inherited')}`,
      muted: true,
    };
  };

  const help =
    mode.name === 'confirm'
      ? t('settings.confirm', {
          label: mode.field.label,
          from: display(mode.field.kind, mode.from) || t('settings.default'),
          to: display(mode.field.kind, mode.value) || t('settings.default'),
        })
      : row?.kind === 'field'
        ? (row.field.help ?? row.field.key)
        : row?.kind === 'trust'
          ? t('settings.trust.help')
          : undefined;

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={c('borderFocus')} width={props.width} paddingX={1}>
      <Text bold color={c('primary')}>
        {t('settings.title')}
      </Text>
      <Box flexDirection="row">
        <Box flexDirection="column" width={GROUP_WIDTH}>
          {groups.map((g, i) => (
            <Text
              key={g.id}
              color={i === groupIdx ? c('primary') : c('textMuted')}
              bold={i === groupIdx}
              {...(i === groupIdx && focus === 'groups' ? { backgroundColor: c('bgSelected') } : {})}
            >
              {i === groupIdx ? '› ' : '  '}
              {g.label}
            </Text>
          ))}
        </Box>
        <Box flexDirection="column" width={rightWidth} marginLeft={2}>
          {rows.slice(top, top + visible).map((r, n) => {
            const i = top + n;
            const on = focus === 'fields' && i === rowIdx;
            const bg = on ? { backgroundColor: c('bgSelected') } : {};
            if (r.kind === 'info')
              return (
                <Text key={`i${i}`} color={c('textMuted')} wrap="truncate" {...bg}>
                  {r.value === undefined ? r.label : `${r.label.padEnd(LABEL_WIDTH)}${r.value}`}
                </Text>
              );
            if (r.kind === 'trust')
              return (
                <Text key={r.path} wrap="truncate-start" {...bg}>
                  <Text color={r.trusted ? c('success') : c('warning')}>
                    {r.trusted ? t('settings.trust.trusted') : t('settings.trust.untrusted')}
                  </Text>{' '}
                  {r.path}
                </Text>
              );
            const f = r.field;
            const v = shownValue(f);
            const editing = (mode.name === 'select' || mode.name === 'text') && mode.field.key === f.key;
            return (
              <Box key={f.key} flexDirection="column">
                <Text wrap="truncate" {...bg}>
                  <Text color={on ? c('primary') : c('text')}>
                    {`${isLocked(f.key) ? '🔒 ' : ''}${f.label}`.padEnd(LABEL_WIDTH)}
                  </Text>
                  {editing && mode.name === 'text' ? (
                    <Text color={c('text')}>
                      {buffer.text}
                      <Text inverse> </Text>
                    </Text>
                  ) : (
                    <Text color={v.muted ? c('textSubtle') : c('accent')}>
                      {v.text}
                      {f.kind.type === 'select' ? ' ▾' : ''}
                    </Text>
                  )}
                </Text>
                {editing && mode.name === 'select' && f.kind.type === 'select'
                  ? f.kind.options.map((o, k) => (
                      <Text key={o} color={k === mode.choice ? c('primary') : c('textMuted')}>
                        {' '.repeat(LABEL_WIDTH)}
                        {k === mode.choice ? '› ' : '  '}
                        {o}
                      </Text>
                    ))
                  : null}
              </Box>
            );
          })}
        </Box>
      </Box>
      <Text color={mode.name === 'confirm' ? c('warning') : c('textMuted')} wrap="wrap">
        {help ?? ' '}
      </Text>
      {message ? (
        <Text color={c(message.tone)} wrap="wrap">
          {message.text}
        </Text>
      ) : null}
      <Text color={c('textSubtle')} wrap="truncate">
        {t('settings.target')} <Text color={c('accent')}>[{target ? SCOPE_LABEL[target.scope] : '—'} ▾]</Text>{' '}
        {target?.file} · {t(mode.name === 'confirm' ? 'settings.keys.confirm' : 'settings.keys')}
      </Text>
    </Box>
  );
}
