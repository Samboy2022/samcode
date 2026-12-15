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
import { BUILTIN_COMMANDS } from './commands/builtin.js';
import { createCommandContext } from './commands/context.js';
import { type HostInfo, type ReasoningEffort, runSlashCommand } from './commands/registry.js';
import { InputBox } from './components/InputBox.js';
import { DoneItemView, LiveRegion } from './components/Messages.js';
import { type PermissionModeName, StatusBar } from './components/StatusBar.js';
import { DOCK_WIDTH, TodoPanel, todoDocked, todosOpen } from './components/TodoPanel.js';
import type { WelcomeInfo } from './components/Welcome.js';
import { DialogHost } from './DialogHost.js';
import type { ModelPrefsStore } from './dialogs/ModelPicker.js';
import { t } from './i18n/en.js';
import type { InputServices } from './input/services.js';
import { buildPrompt, shellNote, submitKind } from './input/submit.js';
import { createNotifier, type Notifier } from './notify.js';
import type { SettingsHost } from './screens/Settings.js';
import { WIZARD_STEPS, Wizard, type WizardResult, type WizardStep } from './screens/Wizard.js';
import { useModelInfo, useQueuedMessages, useThemeProblems, useTurnNotifications } from './state/app-hooks.js';
import { type DoneItem, initialState, type NoteTone, reducer } from './state/reducer.js';
import { useStaticGate } from './state/static-gate.js';
import { useTheme } from './theme/context.js';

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
  /** `samcode -c` / `samcode -r <id>`: resume this session on startup. */
  resumeSessionId?: string;
  /** `samcode -r`: open the session picker on startup. */
  openResumePicker?: boolean;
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
  /** History, `@` files, `!` shell and image files for the input box. */
  input?: InputServices;
  /** Version, config files and the cost ledger for `/status` and `/cost`. */
  host?: HostInfo;
  /** Files, managed keys and trust decisions for `/settings`. */
  settings?: SettingsHost;
  /** Start with the setup wizard (first run) or just its folder-trust step (new folder). */
  setup?: { steps: readonly WizardStep[]; onDone?: (r: WizardResult) => void };
}

export function App(props: AppProps) {
  const { client } = props;
  const { exit } = useApp();
  const { spinner, notifications, showCost, showTokens, themeNames, themeError } = useTheme();
  const { columns } = useWindowSize();
  const width = Math.max(20, (columns || 80) - 1);
  const [state, dispatch] = useReducer(reducer, props.model, (model) => initialState(model ? { model } : {}));
  const [frame, setFrame] = useState(0);
  const [quitArmed, setQuitArmed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [todoHidden, setTodoHidden] = useState(false);
  const shellAbort = useRef<AbortController | undefined>(undefined);
  const escEmptyAt = useRef(0);
  const submitRef = useRef<((text: string) => Promise<void>) | undefined>(undefined);
  const [rewindPrefill, setRewindPrefill] = useState<{ seq: number; text: string } | undefined>();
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

  const modelInfo = useModelInfo(client, state.model);
  const contextWindow = modelInfo
    ? modelInfo.context - modelInfo.maxOutput > 0
      ? modelInfo.context - modelInfo.maxOutput
      : modelInfo.context
    : undefined;
  useTurnNotifications(state, props.notify ?? createNotifier(notifications), props.project);
  const { queued, setQueued, restore } = useQueuedMessages(state);
  // Rewind and interrupted queued messages both refill the input: the newer one wins.
  const latestPrefill =
    rewindPrefill && restore
      ? rewindPrefill.seq >= restore.seq
        ? rewindPrefill
        : restore
      : (rewindPrefill ?? restore);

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

  const [reasoning, setReasoning] = useState<ReasoningEffort | undefined>(undefined);
  const [wizard, setWizard] = useState<readonly WizardStep[] | undefined>(props.setup?.steps);
  const commands = createCommandContext({
    client,
    dispatch,
    note,
    sessionRef,
    modelRef,
    ensureSession,
    setAgentName,
    setThemeName,
    setReasoning,
    openSetup: () => setWizard(WIZARD_STEPS),
    hasSettings: props.settings !== undefined,
    themeNames: () => themeNames,
    exit,
    hasAuth: props.auth !== undefined,
    snapshot: () => ({
      cwd: props.cwd,
      agent,
      mode: props.mode ?? 'default',
      busy: state.busy,
      ...(sessionRef.current ? { sessionId: sessionRef.current } : {}),
      ...(state.model ? { model: state.model } : {}),
      ...(reasoning ? { reasoning } : {}),
      ...(state.cost ? { cost: state.cost } : {}),
      ...(state.contextTokens !== undefined && contextWindow
        ? { context: { used: state.contextTokens, window: contextWindow } }
        : {}),
    }),
    ...(props.saveModel ? { saveModel: props.saveModel } : {}),
    ...(props.saveTheme ? { saveTheme: props.saveTheme } : {}),
    ...(props.modelPrefs ? { modelPrefs: props.modelPrefs } : {}),
    ...(props.host ? { host: props.host } : {}),
    submitPrompt: async (text) => {
      if (submitRef.current) await submitRef.current(text);
    },
  });

  const runShell = async (command: string): Promise<void> => {
    const run = props.input?.runShell;
    if (!run || !command) return note(t('shell.unavailable'), 'warning');
    const ac = new AbortController();
    shellAbort.current = ac;
    try {
      const r = shellNote(command, await run(command, ac.signal));
      note(r.text, r.tone);
    } finally {
      shellAbort.current = undefined;
    }
  };

  const submit = async (text: string): Promise<void> => {
    const kind = submitKind(text);
    if (kind === 'command') return runSlashCommand(text, commands, BUILTIN_COMMANDS);
    if (kind === 'shell') return runShell(text.trimStart().slice(1).trim());
    if (kind === 'memory') {
      const mem = text.trimStart().slice(1).trim();
      if (!mem) return note('Type `# <rule>` to save a memory line to AGENTS.md.', 'info');
      if (!props.host?.appendMemory) return note(t('memory.later'), 'info');
      try {
        const savedPath = await props.host.appendMemory(mem);
        note(`Saved memory to ${savedPath}`, 'success');
      } catch (err) {
        note((err as Error).message ?? String(err), 'error');
      }
      return;
    }
    try {
      const sessionId = await ensureSession();
      if (!sessionId) return;
      const built = await buildPrompt(text, {
        ...(props.input ? { services: props.input } : {}),
        ...(modelInfo ? { vision: modelInfo.capabilities.vision } : {}),
        ...(state.model ? { model: state.model } : {}),
      });
      for (const n of built.notes) note(n.text, n.tone);
      // Typed while the agent works: queued for the next step boundary (FR-2.9).
      if (state.busy) {
        setQueued((q) => [...q, text]);
        await client.prompt(sessionId, { parts: built.parts, queue: true, ...(reasoning ? { reasoning } : {}) });
        return;
      }
      dispatch({ type: 'submitted' });
      await client.prompt(sessionId, { parts: built.parts, ...(reasoning ? { reasoning } : {}) });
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

  submitRef.current = submit;

  useThemeProblems(themeError, note);

  const resumeSession = async (id: string): Promise<void> => {
    try {
      const detail = await client.getSession(id);
      sessionRef.current = detail.id;
      modelRef.current = detail.model;
      // Switch the view to the resumed session, or its events (text, permission asks) are dropped.
      dispatch({ type: 'session', sessionId: detail.id, model: detail.model });
      const available = await client.listModels().catch(() => []);
      if (available.length > 0 && !available.some((m) => m.ref === detail.model)) {
        note(`Model ${detail.model} from resumed session is unavailable. Please select a model.`, 'warning');
        dispatch({ type: 'openDialog', dialog: { kind: 'model' } });
      }
      note(`Resumed session "${detail.title || detail.id}" (${detail.messages.length} messages).`, 'success');
    } catch (err) {
      note((err as Error).message ?? String(err), 'error');
    }
  };

  // First prompt, resume, and startup notes, once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once at mount
  useEffect(() => {
    for (const n of props.startupNotes ?? []) note(n.text, n.tone, n.hint);
    // `-c "prompt"` / `-r <id> "prompt"`: the prompt goes to the resumed session, so wait for it.
    const resumed = props.resumeSessionId ? resumeSession(props.resumeSessionId) : Promise.resolve();
    if (!props.resumeSessionId && props.openResumePicker)
      dispatch({ type: 'openDialog', dialog: { kind: 'sessions' } });
    const first = props.firstPrompt;
    if (first) void resumed.then(() => submit(first));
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
    if (key.escape && shellAbort.current && !dialog && !menuOpen) return shellAbort.current.abort();
    if (key.escape && state.busy && !dialog && !menuOpen && sessionRef.current)
      void client.interrupt(sessionRef.current);
    // Tab / Shift+Tab cycles primary agents when no dialog or completion menu is open ([S03] §7, Task 6.1).
    if (key.tab && !dialog && !menuOpen && !state.busy) {
      const dir = key.shift ? -1 : 1;
      void client.listAgents().then(
        (list) => {
          const primary = list.filter((a) => a.mode !== 'subagent');
          if (primary.length === 0) return;
          const idx = primary.findIndex((a) => a.name === agent);
          const next = primary[idx === -1 ? 0 : (idx + dir + primary.length) % primary.length];
          if (next && next.name !== agent) void commands.setAgent(next.name);
        },
        () => undefined,
      );
    }
  });

  const answerPermission = (requestId: string, answer: PermissionAnswer): void => {
    dispatch({ type: 'answered', requestId, answer });
    client.answerPermission(requestId, answer).catch((e: Error) => note(e.message, 'error'));
  };
  const answerQuestion = (requestId: string, answer: string | string[]): void => {
    dispatch({ type: 'answered', requestId });
    client.answerQuestion(requestId, answer).catch((e: Error) => note(e.message, 'error'));
  };

  // Thresholds are in terminal columns; `width` leaves one column free.
  const docked = todoDocked(width + 1) && todosOpen(state.todos) && !todoHidden;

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
          {wizard && !dialog ? (
            <Wizard
              client={client}
              cwd={props.cwd}
              width={width}
              steps={wizard}
              {...(props.auth ? { auth: props.auth } : {})}
              {...(themeName ? { theme: themeName } : {})}
              onTheme={setThemeName}
              onModel={(ref) => {
                if (sessionRef.current) void client.setModel(sessionRef.current, ref);
                dispatch({ type: 'model', model: ref });
                modelRef.current = ref;
              }}
              onFinish={(r) => {
                setWizard(undefined);
                if (wizard.length > 1) note(t(r.skipped ? 'wizard.skipped' : 'wizard.done'), 'success');
                props.setup?.onDone?.(r);
              }}
            />
          ) : null}
          {wizard && !dialog
            ? null
            : (DialogHost({
                dialog,
                width,
                client,
                cwd: props.cwd,
                agent,
                commands,
                ...(sessionRef.current ? { sessionId: sessionRef.current } : {}),
                onResume: (id) => void resumeSession(id),
                onRewind: (choice) => {
                  const sid = sessionRef.current;
                  if (!sid) return;
                  void client
                    .rewind(sid, choice.messageId, { files: choice.files, conversation: choice.conversation })
                    .then(
                      () => {
                        if (choice.conversation) setRewindPrefill({ seq: Date.now(), text: choice.messageText });
                        note('Rewound session.', 'success');
                      },
                      (err: Error) => note(err.message ?? String(err), 'error'),
                    );
                },
                note,
                answerPermission,
                answerQuestion,
                close: (kind) => dispatch({ type: 'closeDialog', kind }),
                ...(state.model ? { model: state.model } : {}),
                ...(themeName ? { themeName } : {}),
                ...(props.auth ? { auth: props.auth } : {}),
                ...(props.modelPrefs ? { modelPrefs: props.modelPrefs } : {}),
                ...(props.settings ? { settings: props.settings } : {}),
              }) ?? (
                <InputBox
                  isActive={!dialog}
                  busy={state.busy}
                  width={width}
                  commands={BUILTIN_COMMANDS}
                  onMenuChange={setMenuOpen}
                  onSubmit={(text) => void submit(text)}
                  queued={queued}
                  {...(latestPrefill ? { restore: latestPrefill } : {})}
                  {...(props.input?.history ? { history: props.input.history } : {})}
                  {...(props.input?.listFiles ? { listFiles: props.input.listFiles } : {})}
                  onNote={(text, tone) => note(text, tone)}
                  onKey={(input, key, empty) => {
                    // Ctrl+D on an empty input quits ([S03] §7).
                    if (key.ctrl && input === 'd' && empty) {
                      exit();
                      return true;
                    }
                    // `?` on an empty input opens help ([S11] §4).
                    if (input === '?' && empty && !key.ctrl && !key.meta) {
                      void runSlashCommand('/help', commands, BUILTIN_COMMANDS);
                      return true;
                    }
                    // Esc Esc on empty input opens the Rewind dialog ([S11] §3, Task 5.8).
                    if (key.escape && empty && !state.busy && sessionRef.current) {
                      const now = Date.now();
                      if (now - escEmptyAt.current < 600) {
                        escEmptyAt.current = 0;
                        dispatch({ type: 'openDialog', dialog: { kind: 'rewind' } });
                        return true;
                      }
                      escEmptyAt.current = now;
                    }
                    return undefined;
                  }}
                />
              ))}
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
