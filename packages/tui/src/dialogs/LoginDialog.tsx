/**
 * `/login [provider]` and `/logout [provider]` ([S11] §4): pick a provider, then (login) browser login
 * or a pasted key, verified before it is saved. The key is shown masked and only handed to the bridge.
 * Esc goes back a step, or closes; while verifying it cancels.
 */
import { Box, Text, useInput } from 'ink';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AuthBridge, AuthProviderRow } from '../auth/bridge.js';
import { useTextInput } from '../components/use-text-input.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

export type LoginMode = 'login' | 'logout';

type Step =
  | { name: 'provider' }
  | { name: 'method'; row: AuthProviderRow }
  | { name: 'key'; row: AuthProviderRow }
  | { name: 'working'; row: AuthProviderRow; url?: string; browser: boolean };

const ROWS = 10;

/** Providers offered by the picker: logout lists only stored keys. */
export function loginChoices(rows: readonly AuthProviderRow[], mode: LoginMode, filter: string): AuthProviderRow[] {
  const f = filter.toLowerCase();
  const pool = mode === 'logout' ? rows.filter((r) => r.source === 'keychain' || r.source === 'file') : rows;
  const hits = pool.filter((r) => r.id.includes(f) || r.name.toLowerCase().includes(f));
  // Loginable first, keeping catalogue order.
  return [
    ...hits.filter((r) => r.loginable || mode === 'logout'),
    ...hits.filter((r) => !r.loginable && mode === 'login'),
  ];
}

export function LoginDialog(props: {
  bridge: AuthBridge;
  mode: LoginMode;
  provider?: string;
  width: number;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const { theme, glyphs } = useTheme();
  const c = theme.color;
  const [rows, setRows] = useState<AuthProviderRow[] | undefined>();
  const [step, setStep] = useState<Step>({ name: 'provider' });
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<{ message: string; hint?: string } | undefined>();
  const abort = useRef<AbortController | undefined>(undefined);

  const fail = (e: unknown): void => {
    const err = e as Error & { hint?: string };
    setError({ message: err.message, ...(err.hint ? { hint: err.hint } : {}) });
  };

  const choose = (row: AuthProviderRow): void => {
    setError(undefined);
    if (props.mode === 'logout') {
      setStep({ name: 'working', row, browser: false });
      props.bridge.logout(row.id).then(props.onDone, (e) => {
        fail(e);
        setStep({ name: 'provider' });
      });
      return;
    }
    if (!row.loginable) {
      setError({ message: row.note ?? t('login.notLoginable', { provider: row.id }) });
      return;
    }
    setSelected(0);
    setStep(row.browser ? { name: 'method', row } : { name: 'key', row });
  };

  const run = (row: AuthProviderRow, browser: boolean, key?: string): void => {
    setError(undefined);
    const ctl = new AbortController();
    abort.current = ctl;
    setStep({ name: 'working', row, browser });
    const job = browser
      ? props.bridge.loginWithBrowser(row.id, (url) => setStep({ name: 'working', row, browser, url }), ctl.signal)
      : props.bridge.loginWithKey(row.id, key ?? '', ctl.signal);
    job.then(
      (msg) => {
        if (!ctl.signal.aborted) props.onDone(msg);
      },
      (e) => {
        if (ctl.signal.aborted) return;
        fail(e);
        setStep(browser ? { name: 'method', row } : { name: 'key', row });
      },
    );
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: load once when the dialog opens
  useEffect(() => {
    props.bridge.providers().then((r) => {
      setRows(r);
      const direct = props.provider ? r.find((x) => x.id === props.provider) : undefined;
      if (props.provider && !direct) setError({ message: t('login.unknown', { provider: props.provider }) });
      if (direct) choose(direct);
    }, fail);
    return () => abort.current?.abort();
  }, []);

  const filterInput = useTextInput({
    isActive: step.name === 'provider',
    onSubmit: () => {
      const row = list[selected];
      if (row) choose(row);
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
      return undefined;
    },
  });
  const list = useMemo(
    () => loginChoices(rows ?? [], props.mode, filterInput.buffer.text),
    [rows, props.mode, filterInput.buffer.text],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every filter change
  useEffect(() => setSelected(0), [filterInput.buffer.text]);

  const keyInput = useTextInput({
    isActive: step.name === 'key',
    onSubmit: (text) => {
      if (step.name !== 'key') return;
      if (text.trim() === '') return setError({ message: t('login.emptyKey') });
      keyInput.setText('');
      run(step.row, false, text);
    },
    onKey: (_i, key) => {
      if (key.escape && step.name === 'key') {
        setError(undefined);
        keyInput.setText('');
        setStep(step.row.browser && !props.provider ? { name: 'method', row: step.row } : { name: 'provider' });
        if (props.provider) props.onClose();
        return true;
      }
      return undefined;
    },
  });

  // Method choice (OpenRouter) and the waiting step.
  useInput(
    (input, key) => {
      if (step.name === 'method') {
        if (key.escape) return props.provider ? props.onClose() : setStep({ name: 'provider' });
        if (key.upArrow || key.downArrow) return setSelected((s) => 1 - s);
        const pick = input === '1' ? 0 : input === '2' ? 1 : key.return ? selected : undefined;
        if (pick === 0) run(step.row, true);
        else if (pick === 1) {
          setError(undefined);
          setStep({ name: 'key', row: step.row });
        }
      } else if (step.name === 'working' && key.escape) {
        abort.current?.abort();
        setStep(step.browser ? { name: 'method', row: step.row } : { name: 'key', row: step.row });
        setError({ message: t('login.cancelled') });
      }
    },
    { isActive: step.name === 'method' || step.name === 'working' },
  );

  const title = props.mode === 'login' ? t('login.title') : t('logout.title');
  const top = Math.max(0, Math.min(selected - Math.floor(ROWS / 2), list.length - ROWS));
  const masked = '•'.repeat(Math.min([...keyInput.buffer.text].length, 48));
  const row = step.name === 'provider' ? undefined : step.row;
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={c('borderFocus')} width={props.width} paddingX={1}>
      <Text color={c('primary')} bold>
        {title}
        {row ? ` · ${row.name}` : ''}
      </Text>
      {step.name === 'provider' ? (
        <>
          <Text color={c('text')}>
            {glyphs.user} {filterInput.buffer.text}
            <Text inverse> </Text>
          </Text>
          {!rows && !error ? <Text color={c('textMuted')}>{t('model.loading')}</Text> : null}
          {rows && list.length === 0 ? (
            <Text color={c('textMuted')}>
              {props.mode === 'logout' ? t('logout.none') : t('model.empty', { filter: filterInput.buffer.text })}
            </Text>
          ) : null}
          {list.slice(top, top + ROWS).map((r, i) => {
            const on = top + i === selected;
            const status =
              !r.loginable && props.mode === 'login'
                ? (r.note ?? '')
                : r.configured
                  ? `${glyphs.toolDone} ${r.source ?? t('login.ready')}`
                  : t('login.notSet');
            return (
              <Text
                key={r.id}
                {...(on
                  ? { backgroundColor: c('bgSelected'), color: c('text'), bold: true }
                  : { color: r.loginable || props.mode === 'logout' ? c('text') : c('textSubtle') })}
              >
                {on ? '› ' : '  '}
                {r.id.padEnd(16)}
                <Text color={r.configured ? c('success') : c('textMuted')}>{status}</Text>
              </Text>
            );
          })}
          <Text color={c('textSubtle')}>{t('login.pickKeys')}</Text>
        </>
      ) : null}
      {step.name === 'method' ? (
        <>
          {[t('login.browser'), t('login.paste')].map((label, i) => (
            <Text
              key={label}
              {...(i === selected
                ? { backgroundColor: c('bgSelected'), color: c('text'), bold: true }
                : { color: c('textMuted') })}
            >
              {i === selected ? '› ' : '  '}
              {i + 1}. {label}
            </Text>
          ))}
          <Text color={c('textSubtle')}>{t('login.methodKeys')}</Text>
        </>
      ) : null}
      {step.name === 'key' ? (
        <>
          <Text color={c('textMuted')}>{t('login.pasteKey', { provider: step.row.id })}</Text>
          <Text color={c('text')}>
            {glyphs.user} {masked}
            <Text inverse> </Text>
          </Text>
          <Text color={c('textSubtle')}>{t('login.keyKeys')}</Text>
        </>
      ) : null}
      {step.name === 'working' ? (
        <>
          <Text color={c('warning')}>
            {props.mode === 'logout'
              ? t('logout.working')
              : step.browser
                ? t('login.waitingBrowser')
                : t('login.verifying')}
          </Text>
          {step.url ? <Text color={c('textMuted')}>{t('login.url', { url: step.url })}</Text> : null}
          {props.mode === 'login' ? <Text color={c('textSubtle')}>{t('login.cancelKeys')}</Text> : null}
        </>
      ) : null}
      {error ? (
        <Box flexDirection="column">
          <Text color={c('danger')}>
            {glyphs.toolFailed} {error.message}
          </Text>
          {error.hint ? <Text color={c('textMuted')}>{error.hint}</Text> : null}
        </Box>
      ) : null}
    </Box>
  );
}
