/**
 * First-run wizard ([S04] S6.7, [S11] §3): theme → provider (free options first: OpenRouter free
 * models, Ollama) → key or browser login → default model → small model → telemetry (off unless
 * chosen, with the exact event list, [S16] §5) → folder trust ([S16] §3). Each step saves its choice
 * to the user config as soon as it is made, so leaving early keeps what was chosen. Esc skips a step;
 * ctrl+x skips the rest. `/setup` runs it again; with `steps: ['trust']` it is the folder trust prompt.
 */
import type { CoreAPI, ModelRef } from '@samcode-code/core';
import { Box, Text, useInput } from 'ink';
import { useEffect, useState } from 'react';
import type { AuthBridge, AuthProviderRow } from '../auth/bridge.js';
import { Picker, type PickerItem } from '../components/Picker.js';
import { LoginDialog } from '../dialogs/LoginDialog.js';
import { ModelPicker } from '../dialogs/ModelPicker.js';
import { ThemePicker } from '../dialogs/ThemePicker.js';
import { t } from '../i18n/en.js';
import { useTheme } from '../theme/context.js';

export type WizardStep = 'theme' | 'provider' | 'login' | 'model' | 'smallModel' | 'telemetry' | 'trust';
export const WIZARD_STEPS: readonly WizardStep[] = [
  'theme',
  'provider',
  'login',
  'model',
  'smallModel',
  'telemetry',
  'trust',
];

/** Providers that cost nothing to start with ([S04] S6.7 AC1). */
export const FREE_PROVIDERS = ['openrouter', 'ollama'] as const;

/** [S16] §5, shown word for word before the telemetry choice. */
export const TELEMETRY_EVENTS = [
  'app_started { version, os, arch, runtime, installMethod }',
  'session_completed { turns, steps, toolsUsedCounts, providerId, modelFamily, durationBucket, costBucket, exitReason }',
  'error { code, component }',
  'feature_used { name }',
];

export interface WizardResult {
  /** Steps the user finished (not skipped). */
  done: WizardStep[];
  /** True when ctrl+x ended it early. */
  skipped: boolean;
  model?: ModelRef;
  theme?: string;
}

export interface WizardProps {
  client: CoreAPI;
  cwd: string;
  width: number;
  auth?: AuthBridge;
  theme?: string;
  steps?: readonly WizardStep[];
  /** Applies a theme or model to the running shell (the config write happens here). */
  onTheme?: (name: string) => void;
  onModel?: (ref: ModelRef) => void;
  onFinish: (result: WizardResult) => void;
}

/** Provider rows for the picker: free options first, then ready ones, then the rest. */
export function providerItems(rows: readonly AuthProviderRow[]): PickerItem[] {
  const free = (id: string) => (FREE_PROVIDERS as readonly string[]).includes(id);
  const order = [...rows].sort((a, b) => Number(free(b.id)) - Number(free(a.id)));
  return order.map((r) => ({
    id: r.id,
    label: r.name,
    group: free(r.id) ? t('wizard.group.free') : r.configured ? t('wizard.group.ready') : t('wizard.group.other'),
    ...(free(r.id) ? { tags: [t(r.id === 'ollama' ? 'wizard.tag.local' : 'wizard.tag.freeModels')] } : {}),
    ...(r.configured ? { marker: t('wizard.ready') } : {}),
    ...(r.note ? { description: r.note } : {}),
  }));
}

export function Wizard(props: WizardProps) {
  const { theme } = useTheme();
  const c = theme.color;
  const steps = props.steps ?? WIZARD_STEPS;
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<WizardResult>({ done: [], skipped: false });
  const [rows, setRows] = useState<AuthProviderRow[] | undefined>();
  const [provider, setProvider] = useState<AuthProviderRow | undefined>();
  const [error, setError] = useState<string | undefined>();
  const step = steps[index];

  const save = (patch: Record<string, unknown>) =>
    props.client.updateConfig('user', patch).catch((e: Error) => setError(e.message));
  const finish = (r: WizardResult) => props.onFinish(r);
  /** Go on; `chosen` marks the step done (not skipped) and may carry what was chosen. */
  const next = (chosen?: Partial<WizardResult>) => {
    const r: WizardResult = {
      ...result,
      ...chosen,
      done: chosen && step ? [...result.done, step] : result.done,
    };
    setResult(r);
    setError(undefined);
    if (index + 1 >= steps.length) finish(r);
    else setIndex(index + 1);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: load providers once
  useEffect(() => {
    if (!steps.includes('provider')) return;
    (props.auth ? props.auth.providers() : props.client.listProviders().then((p) => p.map(asRow))).then(
      setRows,
      (e: Error) => setError(e.message),
    );
  }, []);

  // Login is only needed for a provider that takes a key and has none yet.
  useEffect(() => {
    if (step === 'login' && (!provider || provider.configured || !provider.loginable || !props.auth)) next();
  });

  useInput((input, key) => {
    if (key.ctrl && input === 'x') finish({ ...result, skipped: true });
  });

  const header = (
    <Text>
      <Text bold color={c('primary')}>
        {t('wizard.title')}
      </Text>
      <Text color={c('textMuted')}>
        {'  '}
        {t('wizard.progress', { n: index + 1, total: steps.length })} · {t('wizard.keys')}
      </Text>
    </Text>
  );

  let body: React.ReactNode = null;
  if (step === 'theme') {
    body = (
      <ThemePicker
        {...(props.theme ? { current: props.theme } : {})}
        width={props.width}
        onClose={() => next()}
        onSelect={(name) => {
          void save({ theme: name });
          props.onTheme?.(name);
          next({ theme: name });
        }}
      />
    );
  } else if (step === 'provider') {
    body = (
      <Picker
        title={t('wizard.provider.title')}
        items={rows ? providerItems(rows) : undefined}
        width={props.width}
        hint={t('wizard.provider.hint')}
        onClose={() => next()}
        onSelect={(item) => {
          setProvider(rows?.find((r) => r.id === item.id));
          next({});
        }}
        {...(error ? { error } : {})}
      />
    );
  } else if (step === 'login' && provider && props.auth && !provider.configured && provider.loginable) {
    body = (
      <LoginDialog
        bridge={props.auth}
        mode="login"
        provider={provider.id}
        width={props.width}
        onClose={() => next()}
        onDone={() => {
          setProvider({ ...provider, configured: true });
          next({});
        }}
      />
    );
  } else if (step === 'model' || step === 'smallModel') {
    const small = step === 'smallModel';
    body = (
      <ModelPicker
        key={step}
        width={props.width}
        title={t(small ? 'wizard.small.title' : 'wizard.model.title')}
        hint={t(small ? 'wizard.small.hint' : 'wizard.model.hint')}
        load={() => props.client.listModels(provider?.id)}
        onClose={() => next()}
        onSelect={(ref) => {
          void save(small ? { smallModel: ref } : { model: ref });
          if (!small) props.onModel?.(ref);
          next(small ? {} : { model: ref });
        }}
      />
    );
  } else if (step === 'telemetry') {
    body = (
      <Picker
        title={t('wizard.telemetry.title')}
        width={props.width}
        items={[
          { id: 'off', label: t('wizard.telemetry.off') },
          { id: 'on', label: t('wizard.telemetry.on') },
        ]}
        initialId="off"
        rows={2}
        onClose={() => next()}
        onSelect={(item) => {
          void save({ telemetry: item.id === 'on' });
          next({});
        }}
        footer={
          <Box flexDirection="column" marginTop={1}>
            <Text color={c('textMuted')}>{t('wizard.telemetry.events')}</Text>
            {TELEMETRY_EVENTS.map((e) => (
              <Text key={e} color={c('textMuted')} wrap="wrap">
                {'  · '}
                {e}
              </Text>
            ))}
            <Text color={c('textMuted')} wrap="wrap">
              {t('wizard.telemetry.never')}
            </Text>
          </Box>
        }
      />
    );
  } else if (step === 'trust') {
    body = (
      <Picker
        title={t('wizard.trust.title', { folder: props.cwd })}
        width={props.width}
        items={[
          { id: 'trust', label: t('wizard.trust.yes') },
          { id: 'restrict', label: t('wizard.trust.no') },
        ]}
        initialId="trust"
        rows={2}
        onClose={() => next()}
        onSelect={(item) => {
          props.client.setTrust(props.cwd, item.id === 'trust').then(
            () => next({}),
            (e: Error) => setError(e.message),
          );
        }}
        footer={
          <Text color={c('textMuted')} wrap="wrap">
            {t('wizard.trust.explain')}
          </Text>
        }
        {...(error ? { error } : {})}
      />
    );
  }

  return (
    <Box flexDirection="column">
      {steps.length > 1 ? header : null}
      {body}
      {error && step !== 'provider' && step !== 'trust' ? <Text color={c('danger')}>{error}</Text> : null}
    </Box>
  );
}

function asRow(p: { id: string; name: string; configured: boolean }): AuthProviderRow {
  return { ...p, loginable: false, browser: false };
}
