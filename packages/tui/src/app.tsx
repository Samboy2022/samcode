/**
 * The interactive shell ([S04] S6.1, [S11] §1–§2): finished items go to `<Static>` (written once,
 * native scrollback); the live region holds the streaming message, running tool cards, the current
 * dialog, the input box and the status bar. State comes only from core events via `CoreClient`.
 */
import type { CoreAPI, ModelRef, PermissionAnswer } from '@samcode-code/core';
import { Box, Static, useApp, useInput, useWindowSize } from 'ink';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { AuthBridge } from './auth/bridge.js';
import { subscribeBatched } from './client/in-process.js';
import { BUILTIN_COMMANDS, type CommandContext, runSlashCommand } from './commands/builtin.js';
import { InputBox } from './components/InputBox.js';
import { DoneItemView, LiveRegion } from './components/Messages.js';
import { type PermissionModeName, StatusBar } from './components/StatusBar.js';
import { DOCK_WIDTH, TodoPanel, todoDocked, todosOpen } from './components/TodoPanel.js';
import type { WelcomeInfo } from './components/Welcome.js';
import { DialogHost } from './DialogHost.js';
import { type ModelPrefsStore, pushRecent } from './dialogs/ModelPicker.js';
import { t } from './i18n/en.js';
import { createNotifier, NOTIFY_AFTER_MS, type Notifier } from './notify.js';
import { type DoneItem, initialState, type NoteTone, reducer } from './state/reducer.js';
import { useStaticGate } from './state/static-gate.js';
import { useTheme } from './theme/context.js';
import { themeNames } from './theme/engine.js';

export interface AppProps {
  client: CoreAPI;
  /** Project root (git root or cwd). */
  cwd: string;
  project: string;
  branch?: string;
  model?: ModelRef;
  agent?: string;
  /** `samcode "<prompt>"`: submitted once at start. */
  firstPrompt?: string;
  /** Permission mode of the session, for the status-bar badge (S5.3 AC3). */
  mode?: PermissionModeName;
  /** Uncommitted changes in the project (`●` after the branch). */
  dirty?: boolean;
  /** Turn notifications; defaults to `ui.notifications` (bell / OS notification). */
  notify?: Notifier;
  /** Notes shown at start (untrusted folder, config errors…). */
  startupNotes?: { text: string; tone?: NoteTone; hint?: string }[];
  /** Batch interval for streaming renders (ms); tests use 0. */
  frameMs?: number;
  /** Persist a model chosen with /model (user config). */
  saveModel?: (ref: ModelRef) => Promise<void>;
  /** Summary for the welcome box (version, model and provider names, effort). */
  welcome?: WelcomeInfo;
  /** `/login` and `/logout`; without it they explain how to log in from a terminal. */
  auth?: AuthBridge;
  /** Favourite and recent models for the model picker. */
  modelPrefs?: ModelPrefsStore;
  /** Configured theme name (for the theme picker). */
  theme?: string;
  /** Persist a theme chosen with /theme (user config). */
  saveTheme?: (name: string) => Promise<void>;
}

export function App(props: AppProps) {
  const { client } = props;
  const { exit } = useApp();
  const { spinner, notifications, showCost, showTokens } = useTheme();
  const { columns } = useWindowSize();
  const width = Math.max(20, (columns || 80) - 1);
  const [state, dispatch] = useReducer(reducer, props.model, (model) => initialState(model ? { model } : {}));
  const [frame, setFrame] = useState(0);
  const [quitArmed, setQuitArmed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [todoHidden, setTodoHidden] = useState(false);
  const [contextWindow, setContextWindow] = useState<number | undefined>(undefined);
  const turnStart = useRef<number | undefined>(undefined);
  const [agent, setAgentName] = useState(props.agent ?? 'build');
  const agentRef = useRef(agent);
  agentRef.current = agent;
  const [themeName, setThemeName] = useState(props.theme);
  const sessionRef = useRef<string | undefined>(undefined);
  const modelRef = useRef<ModelRef | undefined>(props.model);
  modelRef.current = state.model;

  useEffect(
    () =>
      subscribeBatched(
        client,
        (events) => dispatch({ type: 'events', events }),
        props.frameMs !== undefined ? { intervalMs: props.frameMs } : {},
      ),
    [client, props.frameMs],
  );

  // Spinner frames while a turn runs (static under reduced motion).
  useEffect(() => {
    if (!state.busy || spinner.length < 2) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % spinner.length), 80);
    return () => clearInterval(id);
  }, [state.busy, spinner.length]);

  // The model's context window for the meter (catalogue on disk; no network).
  useEffect(() => {
    let live = true;
    const ref = state.model;
    if (!ref) return;
    client
      .listModels()
      .then((models) => live && setContextWindow(models.find((m) => m.ref === ref)?.context))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, state.model]);

  // Bell / OS notification when a turn that ran > 30 s ends or stops for permission (S6.6 AC3).
  const notifier = props.notify ?? createNotifier(notifications);
  const notifyRef = useRef(notifier);
  notifyRef.current = notifier;
  const waitingFor = state.dialogs.find((d) => d.kind === 'permission');
  useEffect(() => {
    if (state.busy) {
      turnStart.current ??= Date.now();
      return;
    }
    const start = turnStart.current;
    turnStart.current = undefined;
    if (start !== undefined && Date.now() - start > NOTIFY_AFTER_MS)
      notifyRef.current('samcode', t('notify.done', { what: props.project }));
  }, [state.busy, props.project]);
  const askedId = waitingFor && 'requestId' in waitingFor ? waitingFor.requestId : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per permission request
  useEffect(() => {
    if (waitingFor?.kind !== 'permission') return;
    const start = turnStart.current;
    if (start !== undefined && Date.now() - start > NOTIFY_AFTER_MS)
      notifyRef.current('samcode', t('notify.permission', { tool: waitingFor.tool }));
  }, [askedId]);

  const note = useCallback((text: string, tone: NoteTone = 'info', hint?: string) => {
    dispatch({ type: 'note', text, tone, ...(hint ? { hint } : {}) });
  }, []);

  const ensureSession = useCallback(async (): Promise<string | undefined> => {
    if (sessionRef.current) return sessionRef.current;
    const model = modelRef.current;
    if (!model) {
      note(t('model.none'), 'warning');
      return undefined;
    }
    const s = await client.createSession({ cwd: props.cwd, model, agent: agentRef.current });
    sessionRef.current = s.id;
    dispatch({ type: 'session', sessionId: s.id, model });
    return s.id;
  }, [client, props.cwd, note]);

  const commands: CommandContext = {
    note: (text, tone) => note(text, tone),
    openModelPicker: () => dispatch({ type: 'openDialog', dialog: { kind: 'model' } }),
    openPicker: async (kind) => {
      // Agents come from core (Task 6.1); until then say so instead of opening an empty picker.
      if (
        kind === 'agent' &&
        !(await Promise.resolve()
          .then(() => client.listAgents())
          .then(
            () => true,
            () => false,
          ))
      )
        return note(t('agent.later'), 'info');
      dispatch({ type: 'openDialog', dialog: { kind } });
    },
    setAgent: async (name) => {
      const agents = await Promise.resolve()
        .then(() => client.listAgents())
        .catch(() => undefined);
      if (!agents) return note(t('agent.later'), 'info');
      if (!agents.some((a) => a.name === name && a.mode !== 'subagent'))
        return note(t('agent.unknown', { agent: name }), 'error');
      if (sessionRef.current) await client.setAgent(sessionRef.current, name);
      setAgentName(name);
      note(t('agent.set', { agent: name }), 'success');
    },
    setTheme: async (name) => {
      if (!themeNames().includes(name)) return note(t('theme.unknown', { theme: name }), 'error');
      setThemeName(name);
      await (props.saveTheme ?? ((n: string) => client.updateConfig('user', { theme: n })))(name).catch((e: Error) =>
        note(e.message, 'warning'),
      );
      note(t('theme.set', { theme: name }), 'success');
    },
    openLogin: (mode, provider) => {
      if (!props.auth) return note(t('login.unavailable'), 'warning');
      dispatch({ type: 'openDialog', dialog: { kind: 'login', mode, ...(provider ? { provider } : {}) } });
    },
    setModel: async (ref) => {
      if (sessionRef.current) await client.setModel(sessionRef.current, ref);
      dispatch({ type: 'model', model: ref });
      modelRef.current = ref;
      await props.saveModel?.(ref).catch((e: Error) => note(e.message, 'warning'));
      const prefs = props.modelPrefs;
      if (prefs)
        void prefs.load().then(
          (p) => prefs.save(pushRecent(p, ref)),
          () => undefined,
        );
      note(t('model.set', { model: ref }), 'success');
    },
    newSession: async () => {
      sessionRef.current = undefined;
      const id = await ensureSession();
      if (id) note(t('command.cleared', { id }), 'success');
    },
    exit: () => exit(),
  };

  const submit = async (text: string): Promise<void> => {
    if (text.trim().startsWith('/')) return runSlashCommand(text, commands);
    try {
      const sessionId = await ensureSession();
      if (!sessionId) return;
      dispatch({ type: 'submitted' });
      await client.prompt(sessionId, { parts: [{ type: 'text', text }] });
    } catch (err) {
      const e = err as Error & { hint?: string };
      dispatch({
        type: 'event',
        event: {
          type: 'turn.failed',
          at: new Date().toISOString(),
          data: { turnId: '', error: { code: 'INTERNAL', message: e.message, hint: e.hint ?? '' } },
        },
      });
    }
  };

  // First prompt and startup notes, once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once at mount
  useEffect(() => {
    for (const n of props.startupNotes ?? []) note(n.text, n.tone, n.hint);
    if (props.firstPrompt) void submit(props.firstPrompt);
  }, []);

  const dialog = state.dialogs[0];

  // Esc interrupts a running turn; Ctrl+E expands the last tool card; Ctrl+C twice quits ([S03] §7).
  useInput((input, key) => {
    if (key.ctrl && input === 'c') {
      if (quitArmed) return exit();
      setQuitArmed(true);
      setTimeout(() => setQuitArmed(false), 2000);
      return;
    }
    if (key.ctrl && input === 'e' && !dialog) return dispatch({ type: 'expandLastTool' });
    if (key.ctrl && input === 't') return setTodoHidden((h) => !h);
    // Ctrl+M is Enter in most terminals, so the model picker is on Ctrl+O ([S03] §7 alternative).
    if (key.ctrl && input === 'o' && !dialog) return dispatch({ type: 'openDialog', dialog: { kind: 'model' } });
    if (key.escape && state.busy && !dialog && !menuOpen && sessionRef.current)
      void client.interrupt(sessionRef.current);
  });

  const answerPermission = (requestId: string, answer: PermissionAnswer): void => {
    dispatch({ type: 'answered', requestId, answer });
    client.answerPermission(requestId, answer).catch((e: Error) => note(e.message, 'error'));
  };
  const answerQuestion = (requestId: string, answer: string | string[]): void => {
    dispatch({ type: 'answered', requestId });
    client.answerQuestion(requestId, answer).catch((e: Error) => note(e.message, 'error'));
  };

  const docked = todoDocked(width) && todosOpen(state.todos) && !todoHidden;

  // Finished items wait here (live) until their code is highlighted, then go to <Static>.
  const ready = useStaticGate(state.done);
  const renderDone = (item: DoneItem) => (
    <Box key={item.id} width={width}>
      <DoneItemView
        item={item}
        cwd={props.cwd}
        header={{
          project: props.project,
          agent,
          width,
          ...(props.branch ? { branch: props.dirty ? `${props.branch} ●` : props.branch } : {}),
          ...(props.welcome ? { welcome: props.welcome } : {}),
        }}
        {...(state.model ? { model: state.model } : {})}
      />
    </Box>
  );

  return (
    <>
      <Static items={state.done.slice(0, ready)}>{(item) => renderDone(item)}</Static>
      <Box flexDirection="column" width={width}>
        {state.done.slice(ready).map((item) => renderDone(item))}
        {docked ? (
          <Box flexDirection="row">
            <Box flexDirection="column" width={width - DOCK_WIDTH - 1}>
              <LiveRegion
                {...(state.live ? { live: state.live } : {})}
                busy={state.busy}
                frame={spinner[frame] ?? ''}
                width={width - DOCK_WIDTH - 1}
                afterTool={state.done.at(-1)?.kind === 'tool'}
              />
            </Box>
            <Box marginLeft={1} marginTop={1}>
              <TodoPanel todos={state.todos} hidden={todoHidden} width={DOCK_WIDTH} />
            </Box>
          </Box>
        ) : (
          <>
            <LiveRegion
              {...(state.live ? { live: state.live } : {})}
              busy={state.busy}
              frame={spinner[frame] ?? ''}
              width={width}
              afterTool={state.done.at(-1)?.kind === 'tool'}
            />
            <TodoPanel todos={state.todos} hidden={todoHidden} />
          </>
        )}
        <Box marginTop={1} flexDirection="column">
          {DialogHost({
            dialog,
            width,
            client,
            cwd: props.cwd,
            agent,
            commands,
            note,
            answerPermission,
            answerQuestion,
            close: (kind) => dispatch({ type: 'closeDialog', kind }),
            ...(state.model ? { model: state.model } : {}),
            ...(themeName ? { themeName } : {}),
            ...(props.auth ? { auth: props.auth } : {}),
            ...(props.modelPrefs ? { modelPrefs: props.modelPrefs } : {}),
          }) ?? (
            <InputBox
              isActive={!dialog}
              busy={state.busy}
              width={width}
              commands={BUILTIN_COMMANDS}
              onMenuChange={setMenuOpen}
              onSubmit={(text) => void submit(text)}
            />
          )}
        </Box>
        <StatusBar
          agent={agent}
          width={width}
          {...(state.model ? { model: state.model } : {})}
          {...(state.cost ? { cost: state.cost } : {})}
          {...(props.mode ? { mode: props.mode } : {})}
          {...(state.contextTokens !== undefined && contextWindow
            ? { context: { used: state.contextTokens, window: contextWindow } }
            : {})}
          showCost={showCost}
          showTokens={showTokens}
          {...(quitArmed ? { note: t('quit.again') } : {})}
        />
      </Box>
    </>
  );
}
