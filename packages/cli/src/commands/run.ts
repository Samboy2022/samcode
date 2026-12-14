/**
 * `samcode run "<prompt>"` ([S14] §1, [S04] S3.5 part A, Task 2.10): one headless turn.
 * Output: final text (default), `--json` (one object at the end) or `--stream-json` (every event as
 * a JSON line). Exit codes: 0 done · 1 error · 2 a denial blocked it or it needed input · 3 step,
 * cost or budget limit · 130 interrupted.
 */
import { join } from 'node:path';
import {
  AgentRunner,
  BudgetGuard,
  builtinRules,
  CheckpointStore,
  CostTracker,
  defaultTools,
  EventBus,
  flagRules,
  InProcessCoreClient,
  isModelRef,
  loadProjectPermissionLayers,
  type Message,
  type ModelRef,
  NO_USER_ANSWER,
  projectDataDir,
  RulePermissionEngine,
  resolvePermissionMode,
  SamCodeError,
  SessionManager,
  ToolRegistry,
  TrustStore,
  type TurnResult,
  type Usage,
} from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';
import { versionString } from '../version.js';

export interface RunOptions {
  json?: boolean;
  streamJson?: boolean;
  model?: string;
  agent?: string;
  maxSteps?: string;
  maxCost?: string;
  permissionDefault?: 'allow' | 'deny';
  allow?: string[];
  deny?: string[];
  continue?: boolean;
  session?: string;
  quiet?: boolean;
}

export type ExitReason =
  | 'done'
  | 'error'
  | 'interrupted'
  | 'max_steps'
  | 'max_cost'
  | 'budget'
  | 'permission_denied'
  | 'needs_input';

export const EXIT_CODES: Record<ExitReason, number> = {
  done: 0,
  error: 1,
  max_steps: 3,
  max_cost: 3,
  budget: 3,
  permission_denied: 2,
  needs_input: 2,
  interrupted: 130,
};

function positiveNumber(flag: string, value: string | undefined, integer: boolean): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isInteger(n))) {
    throw new SamCodeError(
      'CONFIG_INVALID',
      `${flag} must be a positive ${integer ? 'whole number' : 'number'}, got "${value}".`,
      {
        hint: `Example: ${flag} ${integer ? '40' : '0.50'}`,
      },
    );
  }
  return n;
}

function finalText(messages: readonly Message[]): string {
  const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.parts.some((p) => p.type === 'text'));
  return (last?.parts ?? [])
    .flatMap((p) => (p.type === 'text' ? [p.text] : []))
    .join('')
    .trim();
}

/** Paths changed by completed file-changing tool calls of this run. */
/**
 * Exit 2 ([S14] §1): the run needed a person — it got stuck (repetition), `ask_user` had nobody to
 * answer — or a permission denial got in the way. Any denied call counts: CI cannot tell whether the
 * model worked around it.
 */
function blocked(messages: readonly Message[], limit: TurnResult['limit']): ExitReason {
  const calls = messages.flatMap((m) => m.parts).flatMap((p) => (p.type === 'tool_call' ? [p] : []));
  if (limit === 'repetition' || calls.some((p) => p.tool === 'ask_user' && p.output === NO_USER_ANSWER)) {
    return 'needs_input';
  }
  return calls.some((p) => p.state === 'denied') ? 'permission_denied' : 'done';
}

function filesChanged(messages: readonly Message[]): string[] {
  const tools = new Map(defaultTools().map((t) => [t.name, t]));
  const out = new Set<string>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type !== 'tool_call' || p.state !== 'completed') continue;
      const tool = tools.get(p.tool);
      if (tool?.affectedPaths) for (const f of tool.affectedPaths(p.input as never)) out.add(f);
    }
  }
  return [...out];
}

export async function runCommand(
  words: string[],
  opts: RunOptions,
  ctx: CliContext,
  io: { out: (t: string) => void; err: (t: string) => void },
): Promise<number> {
  // --allow / --deny: the flags layer ([S10] §1 layer 2), for this run only.
  const flags = flagRules(opts.allow, opts.deny);
  const maxSteps = positiveNumber('--max-steps', opts.maxSteps, true);
  const maxCost = positiveNumber('--max-cost', opts.maxCost, false);

  const { paths, config, registry, catalog } = loadCliCore(ctx);
  const model = (opts.model ?? config.model) as ModelRef | undefined;
  if (model === undefined) {
    throw new SamCodeError('CONFIG_INVALID', 'No model is set.', {
      hint: 'Pass -m provider/model-id (e.g. -m anthropic/claude-sonnet-5-5) or set "model" in your config.',
    });
  }
  if (!isModelRef(model)) {
    throw new SamCodeError('PROVIDER_UNKNOWN', `"${model}" is not a model ref.`, {
      hint: 'Use provider/model-id, e.g. openai/gpt-5.',
    });
  }

  // Folder trust ([S08] §3.5): headless runs never prompt; a folder nobody decided counts as untrusted,
  // so project permission rules can only be stricter and auto mode is refused.
  const trust = new TrustStore(paths);
  const trusted = trust.isTrusted(ctx.cwd);
  const project = loadProjectPermissionLayers(ctx.cwd, { restricted: !trusted });
  // [S08] §3.4: SAMCODE_PERMISSION_MODE, then permission.mode (project local > project > user).
  const configMode = project.mode ?? config.permission?.mode;
  const { mode: permissionMode } = resolvePermissionMode({
    env: ctx.env,
    ...(configMode ? { config: configMode } : {}),
    trusted,
  });

  let prompt = words.join(' ');
  const piped = await ctx.readStdin?.();
  if (piped !== undefined && piped.trim() !== '') prompt += `\n\n\`\`\`\n${piped.replace(/\n$/, '')}\n\`\`\``;

  await catalog.load();
  const bus = new EventBus();
  const sessions = new SessionManager({
    dir: join(projectDataDir(paths, ctx.cwd), 'sessions'),
    cwd: ctx.cwd,
    samcodeVersion: versionString(),
    bus,
    onWarning: (m) => ctx.warn?.(`warning: ${m}\n`),
  });
  // [S08] §4: snapshots before changes (git is looked for at the first snapshot, not at startup).
  const ckpConfig = config.sessions?.checkpoints;
  const checkpoints =
    ckpConfig?.enabled === false
      ? undefined
      : new CheckpointStore({
          projectDir: ctx.cwd,
          dir: join(projectDataDir(paths, ctx.cwd), 'checkpoints'),
          ...(ckpConfig?.maxFileSizeMb ? { maxFileSizeMb: ckpConfig.maxFileSizeMb } : {}),
        });
  const tracker = new CostTracker({ stateDir: paths.state, price: (ref) => catalog.get(ref) });
  const runner = new AgentRunner({
    models: registry,
    // Rules: built-in defaults + user config + project files (restricted when the folder is untrusted).
    permissions: new RulePermissionEngine({
      projectDir: ctx.cwd,
      configDir: paths.config,
      layers: [
        { name: 'builtin', rules: builtinRules() },
        ...(config.permission ? [{ name: 'user' as const, rules: config.permission }] : []),
        ...project.layers,
        ...(Object.keys(flags).length ? [{ name: 'flags' as const, rules: flags, source: '--allow/--deny' }] : []),
      ],
    }),
    // Headless: asks are answered by --permission-default ([S08] §3.2); deny = no answerer.
    ...(opts.permissionDefault === 'allow' ? { askPermission: async () => ({ answer: 'once' as const }) } : {}),
    cwd: ctx.cwd,
    tools: new ToolRegistry(
      defaultTools({
        ...(config.ignore ? { ignore: config.ignore } : {}),
        ...(config.shell ? { shell: config.shell } : {}),
        ripgrepDir: join(paths.cache, 'ripgrep'),
        fetch: ctx.fetch,
      }),
    ),
    bus,
    modelInfo: (ref) => catalog.get(ref),
    ...(maxSteps !== undefined || config.maxSteps !== undefined ? { maxSteps: maxSteps ?? config.maxSteps } : {}),
    ...(config.fallbackModels ? { fallbackModels: config.fallbackModels } : {}),
    ...(config.reasoning ? { reasoning: config.reasoning.effort } : {}),
    cost: tracker,
    ...(config.budget ? { budget: new BudgetGuard(config.budget, { tracker }) } : {}),
    ...(checkpoints ? { checkpoints } : {}),
  });
  const client = new InProcessCoreClient({ bus, sessions, runner, registry, catalog, defaultModel: model, trust });

  let sessionId: string;
  if (opts.session !== undefined) sessionId = (await client.getSession(opts.session)).id;
  else if (opts.continue) {
    const last = (await client.listSessions({ cwd: ctx.cwd, limit: 1 }))[0];
    if (last === undefined)
      throw new SamCodeError('SESSION_NOT_FOUND', 'There is no earlier session in this project to continue.');
    sessionId = last.id;
  } else {
    sessionId = (await client.createSession({ cwd: ctx.cwd, model, ...(opts.agent ? { agent: opts.agent } : {}) })).id;
  }

  sessions.load(sessionId).permissionMode = permissionMode;
  if (opts.streamJson) client.subscribe({ sessionId }, (e) => io.out(`${JSON.stringify(e)}\n`));
  if (!opts.quiet && !opts.json && !opts.streamJson) {
    client.subscribe({ sessionId, types: ['message.created'] }, (e) => {
      const m = (e.data as { message: Message }).message;
      if (m.role === 'system_note') io.err(`${m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}\n`);
    });
  }

  let costStop = false;
  if (maxCost !== undefined) {
    // `cost.updated` carries session totals; with --continue/--session the run starts from there.
    const start = (await client.getSession(sessionId)).cost.costUsd;
    client.subscribe({ sessionId, types: ['cost.updated'] }, (e) => {
      const total = (e.data as { totals: Usage }).totals.costUsd - start;
      if (!costStop && total >= maxCost) {
        costStop = true;
        void client.interrupt(sessionId);
      }
    });
  }

  const offSigint = ctx.onInterrupt?.(() => void client.interrupt(sessionId));
  let result: TurnResult | undefined;
  try {
    await client.prompt(sessionId, {
      parts: [{ type: 'text', text: prompt }],
      ...(opts.agent ? { agent: opts.agent } : {}),
      model,
    });
    result = await client.waitForTurn(sessionId);
  } finally {
    offSigint?.();
    sessions.close();
    await checkpoints?.prune(ckpConfig?.maxTurns ? { maxTurns: ckpConfig.maxTurns } : {}).catch(() => undefined);
  }
  if (result === undefined) throw new SamCodeError('INTERNAL', 'The turn ended without a result.');

  const detail = await client.getSession(sessionId);
  const turnMessages = detail.messages.slice(detail.messages.findLastIndex((m) => m.role === 'user'));
  const exitReason: ExitReason =
    result.state === 'error'
      ? 'error'
      : costStop
        ? 'max_cost'
        : result.state === 'interrupted'
          ? 'interrupted'
          : result.state === 'budget_exceeded'
            ? 'budget'
            : result.limit === 'max_steps'
              ? 'max_steps'
              : blocked(turnMessages, result.limit);
  const text = finalText(turnMessages);

  if (opts.json) {
    const report = {
      sessionId,
      result: text,
      usage: result.usage,
      cost: result.usage.costUsd,
      filesChanged: filesChanged(turnMessages),
      exitReason,
      ...(result.error
        ? { error: { code: result.error.code, message: result.error.message, hint: result.error.hint } }
        : {}),
    };
    io.out(`${JSON.stringify(report, null, 2)}\n`);
  } else if (!opts.streamJson) {
    if (text !== '') io.out(`${text}\n`);
    if (result.error) io.err(`error: ${result.error.message}\n${result.error.hint}\n`);
    else if (exitReason === 'max_cost') io.err(`Stopped: the run reached --max-cost ${maxCost} USD.\n`);
    else if (exitReason === 'interrupted') io.err('Interrupted.\n');
    else if (exitReason === 'budget') io.err('Stopped: a budget limit (budget.session or budget.daily) was reached.\n');
    else if (exitReason === 'permission_denied')
      io.err(
        'Note: an action was denied (exit 2). Allow it with --allow "tool(pattern)" or --permission-default allow.\n',
      );
    else if (exitReason === 'needs_input')
      io.err('Note: the agent needed your input (exit 2). Continue with --continue and an answer.\n');
  }
  return EXIT_CODES[exitReason];
}
