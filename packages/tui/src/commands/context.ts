/** The `CommandContext` the App hands to slash commands: what each command may do to the shell. */
import type { CoreAPI, ModelRef } from '@samcode-code/core';
import type { Dispatch, MutableRefObject } from 'react';
import { type ModelPrefsStore, pushRecent } from '../dialogs/ModelPicker.js';
import { t } from '../i18n/en.js';
import type { NoteTone, UiAction } from '../state/reducer.js';
import type { CommandContext, CommandSnapshot, HostInfo, ReasoningEffort } from './registry.js';

export interface CommandDeps {
  client: CoreAPI;
  dispatch: Dispatch<UiAction>;
  note: (text: string, tone?: NoteTone) => void;
  sessionRef: MutableRefObject<string | undefined>;
  modelRef: MutableRefObject<ModelRef | undefined>;
  ensureSession: () => Promise<string | undefined>;
  setAgentName: (name: string) => void;
  setThemeName: (name: string) => void;
  setReasoning: (effort: ReasoningEffort) => void;
  openSetup: () => void;
  hasSettings: boolean;
  themeNames: () => readonly string[];
  snapshot: () => CommandSnapshot;
  exit: () => void;
  submitPrompt?: (text: string) => Promise<void>;
  hasAuth: boolean;
  saveModel?: (ref: ModelRef) => Promise<void>;
  saveTheme?: (name: string) => Promise<void>;
  modelPrefs?: ModelPrefsStore;
  host?: HostInfo;
}

/** `listAgents` may throw synchronously (not implemented until Task 6.1). */
const listAgents = (client: CoreAPI) => Promise.resolve().then(() => client.listAgents());

export function createCommandContext(d: CommandDeps): CommandContext {
  const { client, dispatch, note, sessionRef } = d;
  return {
    note: (text, tone) => note(text, tone),
    client,
    ...(d.host ? { host: d.host } : {}),
    snapshot: d.snapshot,
    setReasoning: d.setReasoning,
    openSetup: d.openSetup,
    openRewind: () => dispatch({ type: 'openDialog', dialog: { kind: 'rewind' } }),
    openSettings: () =>
      d.hasSettings
        ? dispatch({ type: 'openDialog', dialog: { kind: 'settings' } })
        : note(t('settings.unavailable'), 'warning'),
    showInfo: (title, body) => dispatch({ type: 'openDialog', dialog: { kind: 'info', title, body } }),
    openModelPicker: () => dispatch({ type: 'openDialog', dialog: { kind: 'model' } }),
    openPicker: async (kind) => {
      // Agents come from core (Task 6.1); until then say so instead of opening an empty picker.
      if (
        kind === 'agent' &&
        !(await listAgents(client).then(
          () => true,
          () => false,
        ))
      )
        return note(t('agent.later'), 'info');
      dispatch({ type: 'openDialog', dialog: { kind } });
    },
    setAgent: async (name) => {
      const agents = await listAgents(client).catch(() => undefined);
      if (!agents) return note(t('agent.later'), 'info');
      if (!agents.some((a) => a.name === name && a.mode !== 'subagent'))
        return note(t('agent.unknown', { agent: name }), 'error');
      if (sessionRef.current) await client.setAgent(sessionRef.current, name);
      d.setAgentName(name);
      note(t('agent.set', { agent: name }), 'success');
    },
    setTheme: async (name) => {
      if (!d.themeNames().includes(name)) return note(t('theme.unknown', { theme: name }), 'error');
      d.setThemeName(name);
      await (d.saveTheme ?? ((n: string) => client.updateConfig('user', { theme: n })))(name).catch((e: Error) =>
        note(e.message, 'warning'),
      );
      note(t('theme.set', { theme: name }), 'success');
    },
    openLogin: (mode, provider) => {
      if (!d.hasAuth) return note(t('login.unavailable'), 'warning');
      dispatch({ type: 'openDialog', dialog: { kind: 'login', mode, ...(provider ? { provider } : {}) } });
    },
    setModel: async (ref) => {
      if (sessionRef.current) await client.setModel(sessionRef.current, ref);
      dispatch({ type: 'model', model: ref });
      d.modelRef.current = ref;
      await d.saveModel?.(ref).catch((e: Error) => note(e.message, 'warning'));
      const prefs = d.modelPrefs;
      if (prefs)
        void prefs.load().then(
          (p) => prefs.save(pushRecent(p, ref)),
          () => undefined,
        );
      note(t('model.set', { model: ref }), 'success');
    },
    newSession: async () => {
      sessionRef.current = undefined;
      const id = await d.ensureSession();
      if (id) note(t('command.cleared', { id }), 'success');
    },
    ...(d.submitPrompt ? { submitPrompt: d.submitPrompt } : {}),
    exit: d.exit,
  };
}
