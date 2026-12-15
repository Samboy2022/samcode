/**
 * The dialog shown above the input ([S11] §3, [S04] S6.5): the first of the reducer's queue (one at
 * a time, in request order). Returns null when there is none, and the App shows the input box.
 */
import type { CoreAPI, ModelRef, PermissionAnswer } from '@samcode-code/core';
import type { ReactNode } from 'react';
import type { AuthBridge } from './auth/bridge.js';
import type { CommandContext } from './commands/registry.js';
import { AgentPicker } from './dialogs/AgentPicker.js';
import { AskUser } from './dialogs/AskUser.js';
import { InfoDialog } from './dialogs/InfoDialog.js';
import { LoginDialog } from './dialogs/LoginDialog.js';
import { ModelPicker, type ModelPrefsStore } from './dialogs/ModelPicker.js';
import { PermissionDialog } from './dialogs/PermissionDialog.js';
import { type RewindChoice, RewindDialog } from './dialogs/Rewind.js';
import { SessionPicker } from './dialogs/SessionPicker.js';
import { ThemePicker } from './dialogs/ThemePicker.js';
import { t } from './i18n/en.js';
import { Settings, type SettingsHost } from './screens/Settings.js';
import type { Dialog, NoteTone } from './state/reducer.js';

export interface DialogHostProps {
  dialog: Dialog | undefined;
  width: number;
  client: CoreAPI;
  cwd: string;
  model?: ModelRef;
  agent: string;
  themeName?: string;
  auth?: AuthBridge;
  modelPrefs?: ModelPrefsStore;
  settings?: SettingsHost;
  commands: CommandContext;
  sessionId?: string;
  onResume?: (id: string) => void;
  onRewind?: (choice: RewindChoice) => void;
  close: (kind: Dialog['kind']) => void;
  note: (text: string, tone?: NoteTone) => void;
  answerPermission: (requestId: string, a: PermissionAnswer) => void;
  answerQuestion: (requestId: string, a: string | string[]) => void;
}

export function DialogHost(p: DialogHostProps): ReactNode {
  const { dialog, width, client, commands, note } = p;
  return dialog?.kind === 'permission' ? (
    <PermissionDialog
      key={dialog.requestId}
      request={dialog}
      width={width}
      onAnswer={(a) => p.answerPermission(dialog.requestId, a)}
    />
  ) : dialog?.kind === 'question' ? (
    <AskUser
      key={dialog.requestId}
      request={dialog}
      width={width}
      onAnswer={(a) => p.answerQuestion(dialog.requestId, a)}
      onSkip={() => p.answerQuestion(dialog.requestId, 'The user skipped this question.')}
    />
  ) : dialog?.kind === 'login' && p.auth ? (
    <LoginDialog
      bridge={p.auth}
      mode={dialog.mode}
      width={width}
      {...(dialog.provider ? { provider: dialog.provider } : {})}
      onClose={() => p.close('login')}
      onDone={(message) => {
        p.close('login');
        note(message, 'success');
      }}
    />
  ) : dialog?.kind === 'model' ? (
    <ModelPicker
      width={width}
      load={() => client.listModels()}
      {...(p.model ? { current: p.model } : {})}
      {...(p.modelPrefs ? { prefs: p.modelPrefs } : {})}
      onClose={() => p.close('model')}
      onSelect={(ref) => {
        p.close('model');
        void commands.setModel(ref);
      }}
    />
  ) : dialog?.kind === 'agent' ? (
    <AgentPicker
      width={width}
      current={p.agent}
      load={() => client.listAgents()}
      onClose={() => p.close('agent')}
      onSelect={(name) => {
        p.close('agent');
        void commands.setAgent(name);
      }}
    />
  ) : dialog?.kind === 'theme' ? (
    <ThemePicker
      width={width}
      {...(p.themeName ? { current: p.themeName } : {})}
      onClose={() => p.close('theme')}
      onSelect={(name) => {
        p.close('theme');
        void commands.setTheme(name);
      }}
    />
  ) : dialog?.kind === 'sessions' ? (
    <SessionPicker
      width={width}
      load={() => client.listSessions({ cwd: p.cwd })}
      onClose={() => p.close('sessions')}
      onSelect={(id) => {
        p.close('sessions');
        if (p.onResume) p.onResume(id);
        else note(t('session.resumeLater', { id }), 'info');
      }}
    />
  ) : dialog?.kind === 'rewind' ? (
    <RewindDialog
      width={width}
      loadMessages={async () => (p.sessionId ? (await client.getSession(p.sessionId)).messages : [])}
      onClose={() => p.close('rewind')}
      onConfirm={(choice) => {
        p.close('rewind');
        p.onRewind?.(choice);
      }}
    />
  ) : dialog?.kind === 'settings' && p.settings ? (
    <Settings client={client} host={p.settings} width={width} onClose={() => p.close('settings')} />
  ) : dialog?.kind === 'info' ? (
    <InfoDialog title={dialog.title} body={dialog.body} width={width} onClose={() => p.close('info')} />
  ) : null;
}
