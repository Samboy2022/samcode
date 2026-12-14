import {
  defaultTools,
  flagRules,
  isModelRef,
  type Message,
  type ModelRef,
  NO_USER_ANSWER,
  SamCodeError,
  type TurnResult,
  type Usage,
} from '@samcode-code/core';
import type { CliContext } from '../core.js';
import { buildSessionCore } from '../session-core.js';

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

  // -m is config layer 2 ([S10] §1). Folder trust ([S08] §3.5): headless runs never prompt; a folder
  // nobody decided counts as untrusted, so project rules can only be stricter and auto mode is refused.
  const core = buildSessionCore(ctx, {
    projectDir: ctx.cwd,
    interactive: false,
    ...(opts.model ? { flags: { model: opts.model as ModelRef } } : {}),
    ...(Object.keys(flags).length
      ? { ruleLayers: [{ name: 'flags' as const, rules: flags, source: '--allow/--deny' }] }
      : {}),
    ...(opts.permissionDefault ? { permissionDefault: opts.permissionDefault } : {}),
    ...(maxSteps !== undefined ? { maxSteps } : {}),
  });
  const { config, sessions, client, checkpoints, catalog, permissionMode } = core;
  const model = core.model;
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
  const ckpConfig = config.sessions?.checkpoints;

  let prompt = words.join(' ');
  const piped = await ctx.readStdin?.();
  if (piped !== undefined && piped.trim() !== '') prompt += `\n\n\`\`\`\n${piped.replace(/\n$/, '')}\n\`\`\``;

  await catalog.load();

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
