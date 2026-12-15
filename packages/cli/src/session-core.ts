/**
 * Builds the in-process core for one project ([S05] §8): config, trust, rules, tools, runner,
 * sessions and the `InProcessCoreClient`. Shared by `samcode run` (headless) and the TUI, so both
 * apply the same layers, permissions and checkpoints.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  AgentRegistry,
  AgentRunner,
  type AuthStore,
  assertModeAllowed,
  BudgetGuard,
  builtinRules,
  CheckpointStore,
  Compactor,
  type ConfigService,
  CostTracker,
  createSkillTool,
  defaultTools,
  EventBus,
  type HookEntry,
  type HookEventName,
  HookRunner,
  InProcessCoreClient,
  loadCustomAgents,
  loadCustomCommands,
  loadSkills,
  McpManager,
  type ModelCatalog,
  type ModelRef,
  PermissionBroker,
  type PermissionMode,
  type ProviderRegistry,
  projectDataDir,
  QuestionBroker,
  type RuleLayer,
  RulePermissionEngine,
  RulesLoader,
  resolvePermissionMode,
  type SamCodeConfig,
  type SamCodePaths,
  SessionManager,
  SkillRegistry,
  ToolRegistry,
  type TrustStore,
} from '@samcode-code/core';
import { type CliContext, loadCliCore } from './core.js';
import { versionString } from './version.js';

/** The git root above `cwd`, or `cwd` itself outside a repository (Task 4.2). */
export function findProjectRoot(cwd: string): string {
  for (let dir = cwd; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return cwd;
  }
}

export interface SessionCoreOptions {
  /** Project folder: config project layers, trust, sessions and tool cwd. */
  projectDir: string;
  /** Config layer 2 from flags (`-m` → `{ model }`). */
  flags?: SamCodeConfig;
  /** `--config <file>`. */
  extraConfig?: string;
  /** Stop on an invalid config (default true; the TUI keeps the last valid config). */
  strict?: boolean;
  /** Extra engine layers (`--allow`/`--deny`). */
  ruleLayers?: RuleLayer[];
  /** `--yolo` → `auto`, `--plan`… (flag beats env and config, [S08] §3.4). */
  modeFlag?: PermissionMode;
  /** Interactive: asks and questions wait for `answerPermission`/`answerQuestion`. */
  interactive: boolean;
  /** Headless: `--permission-default allow` answers every ask with "once". */
  permissionDefault?: 'allow' | 'deny';
  maxSteps?: number;
}

export interface SessionCore {
  client: InProcessCoreClient;
  auth: AuthStore;
  registry: ProviderRegistry;
  bus: EventBus;
  sessions: SessionManager;
  configService: ConfigService;
  config: SamCodeConfig;
  catalog: ModelCatalog;
  paths: SamCodePaths;
  trusted: boolean;
  trust: TrustStore;
  permissionMode: PermissionMode;
  /** Model from flags/env/config, if any. */
  model: ModelRef | undefined;
  tracker: CostTracker;
  checkpoints: CheckpointStore | undefined;
  rulesLoader: RulesLoader;
  runner: AgentRunner;
  agents: AgentRegistry;
  mcp: McpManager;
}

export function buildSessionCore(ctx: CliContext, o: SessionCoreOptions): SessionCore {
  const projectCtx = { ...ctx, cwd: o.projectDir };
  const { paths, config, configService, trust, registry, catalog, auth } = loadCliCore(projectCtx, {
    ...(o.flags ? { flags: o.flags } : {}),
    ...(o.extraConfig ? { extraConfig: o.extraConfig } : {}),
    ...(o.strict !== undefined ? { strict: o.strict } : {}),
  });
  const trusted = configService.trusted;
  // [S08] §3.4: flag, then SAMCODE_PERMISSION_MODE, then permission.mode of the merged config.
  const configMode = config.permission?.mode;
  if (o.modeFlag) assertModeAllowed(o.modeFlag, trusted, false);
  const permissionMode =
    o.modeFlag ?? resolvePermissionMode({ env: ctx.env, ...(configMode ? { config: configMode } : {}), trusted }).mode;

  const bus = new EventBus();
  const sessions = new SessionManager({
    dir: join(projectDataDir(paths, o.projectDir), 'sessions'),
    cwd: o.projectDir,
    samcodeVersion: versionString(),
    bus,
    onWarning: (m) => ctx.warn?.(`warning: ${m}\n`),
  });
  // New sessions start in the resolved permission mode ([S08] §3.4; runtime only, not stored).
  // The event fires before SessionManager registers the session, so set the mode a microtask later.
  bus.subscribe({ types: ['session.created'] }, (e) => {
    const id = e.sessionId;
    if (id) queueMicrotask(() => (sessions.load(id).permissionMode = permissionMode));
  });
  // [S08] §4: snapshots before changes (git is looked for at the first snapshot, not at startup).
  const ckpConfig = config.sessions?.checkpoints;
  const checkpoints =
    ckpConfig?.enabled === false
      ? undefined
      : new CheckpointStore({
          projectDir: o.projectDir,
          dir: join(projectDataDir(paths, o.projectDir), 'checkpoints'),
          ...(ckpConfig?.maxFileSizeMb ? { maxFileSizeMb: ckpConfig.maxFileSizeMb } : {}),
        });
  const tracker = new CostTracker({ stateDir: paths.state, price: (ref) => catalog.get(ref) });
  const permissionBroker = o.interactive ? new PermissionBroker() : undefined;
  const questionBroker = o.interactive ? new QuestionBroker() : undefined;
  const maxSteps = o.maxSteps ?? config.maxSteps;
  const rulesLoader = new RulesLoader({
    projectDir: o.projectDir,
    cwd: ctx.cwd,
    configDir: paths.config,
    ...(config.instructions ? { extraPaths: config.instructions } : {}),
    trusted,
  });
  const compactor = new Compactor({
    models: registry,
    modelInfo: (ref) => catalog.get(ref),
    bus,
    cost: tracker,
    config: {
      ...(config.compaction?.auto !== undefined ? { enabled: config.compaction.auto } : {}),
      ...(config.compaction?.threshold !== undefined ? { threshold: config.compaction.threshold } : {}),
      ...(config.compaction?.keepRecentTurns !== undefined
        ? { keepRecentTurns: config.compaction.keepRecentTurns }
        : {}),
      ...(config.smallModel ? { smallModel: config.smallModel as ModelRef } : {}),
    },
  });
  const customAgents = loadCustomAgents({
    projectDir: o.projectDir,
    configDir: paths.config,
    trusted,
  });
  for (const w of customAgents.warnings) ctx.warn?.(`warning: ${w}\n`);
  const agents = new AgentRegistry({
    custom: customAgents.agents,
    ...(config.agents ? { overrides: config.agents } : {}),
  });
  const skills = new SkillRegistry(
    loadSkills({
      projectDir: o.projectDir,
      configDir: paths.config,
      ...(config.skills?.paths ? { paths: config.skills.paths } : {}),
    }),
  );
  const tools = new ToolRegistry([
    ...defaultTools({
      ...(config.ignore ? { ignore: config.ignore } : {}),
      ...(config.shell ? { shell: config.shell } : {}),
      ripgrepDir: join(paths.cache, 'ripgrep'),
      fetch: ctx.fetch,
    }),
    createSkillTool(skills),
  ]);
  const projectMcpKeys = new Set(
    configService
      .layers()
      .filter((l) => l.name === 'project' || l.name === 'projectLocal')
      .flatMap((l) => Object.keys((l.config.mcp as Record<string, unknown> | undefined) ?? {})),
  );
  const mcp = new McpManager({
    servers: Object.entries(config.mcp ?? {}).map(([name, cfg]) => ({
      name,
      config: cfg,
      fromProject: projectMcpKeys.has(name),
    })),
    tools,
    bus,
    trusted,
    ...(ctx.fetch ? { fetch: ctx.fetch } : {}),
    onWarning: (m) => ctx.warn?.(`warning: ${m}\n`),
  });
  const projectHookCommands = new Set(
    configService
      .layers()
      .filter((l) => l.name === 'project' || l.name === 'projectLocal')
      .flatMap((l) =>
        Object.values((l.config.hooks as Record<string, { command: string }[]> | undefined) ?? {})
          .flat()
          .map((h) => h.command),
      ),
  );
  const hookMap: Partial<Record<HookEventName, HookEntry[]>> = {};
  for (const [ev, list] of Object.entries(config.hooks ?? {})) {
    if (!list) continue;
    hookMap[ev as HookEventName] = list.map((h) => ({
      command: h.command,
      ...(h.match ? { match: h.match } : {}),
      ...(h.timeoutMs ? { timeoutMs: h.timeoutMs } : {}),
      ...(h.blocking !== undefined ? { blocking: h.blocking } : {}),
      fromProject: projectHookCommands.has(h.command),
    }));
  }
  const hooks = new HookRunner({
    hooks: hookMap,
    trusted,
    onWarning: (m) => ctx.warn?.(`warning: ${m}\n`),
  });
  const runner = new AgentRunner({
    models: registry,
    // Rules: built-in defaults + config layers (untrusted project layers stricter-only) + flags.
    permissions: new RulePermissionEngine({
      projectDir: o.projectDir,
      configDir: paths.config,
      layers: [{ name: 'builtin', rules: builtinRules() }, ...configService.ruleLayers(), ...(o.ruleLayers ?? [])],
    }),
    ...(permissionBroker
      ? { askPermission: permissionBroker.ask, cancelAsk: (id: string) => permissionBroker.cancel(id) }
      : o.permissionDefault === 'allow'
        ? { askPermission: async () => ({ answer: 'once' as const }) }
        : {}),
    ...(questionBroker
      ? { askUser: questionBroker.ask, cancelQuestion: (id: string) => questionBroker.cancel(id) }
      : {}),
    cwd: o.projectDir,
    tools,
    // The environment block in the prompt names the same shell and hides the same paths.
    ...(config.ignore ? { ignore: config.ignore } : {}),
    ...(config.shell ? { shell: config.shell } : {}),
    bus,
    modelInfo: (ref) => catalog.get(ref),
    ...(maxSteps !== undefined ? { maxSteps } : {}),
    ...(config.fallbackModels ? { fallbackModels: config.fallbackModels } : {}),
    ...(config.reasoning ? { reasoning: config.reasoning.effort } : {}),
    cost: tracker,
    ...(config.budget ? { budget: new BudgetGuard(config.budget, { tracker }) } : {}),
    ...(checkpoints ? { checkpoints } : {}),
    rulesLoader,
    compactor,
    ...(config.smallModel ? { smallModel: config.smallModel as ModelRef } : {}),
    autoTitle: o.interactive,
    agents,
    hooks,
    skills,
  });
  const model = config.model as ModelRef | undefined;
  const customCommands = loadCustomCommands({ projectDir: o.projectDir, configDir: paths.config });
  for (const w of customCommands.warnings) ctx.warn?.(`warning: ${w}\n`);
  const client = new InProcessCoreClient({
    bus,
    sessions,
    runner,
    registry,
    catalog,
    trust,
    config: configService,
    ...(model ? { defaultModel: model } : {}),
    ...(permissionBroker ? { permissionBroker } : {}),
    ...(questionBroker ? { questionBroker } : {}),
    compactor,
    ...(checkpoints ? { checkpoints } : {}),
    agents,
    commands: customCommands.commands,
    mcp,
  });
  return {
    client,
    auth,
    registry,
    bus,
    sessions,
    configService,
    config,
    catalog,
    paths,
    trusted,
    trust,
    permissionMode,
    model,
    tracker,
    checkpoints,
    rulesLoader,
    runner,
    agents,
    mcp,
  };
}
