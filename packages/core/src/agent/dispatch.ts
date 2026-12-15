/**
 * Tool dispatch ([S07] §1.1): validate → `PermissionEngine.check()` → execute → truncate. Every call
 * goes through the permission engine (golden rule 1). Consecutive read-only calls of a step run in
 * parallel (max 8); every other call runs alone, in the order the model asked.
 */

import type { PermissionAnswer, ToolCallPart } from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import type { CheckpointStore } from '../checkpoint/store.js';
import type { HookRunner } from '../hooks/runner.js';
import type { PermissionEngine } from '../permission/engine.js';
import type { Session } from '../session/session.js';
import { NO_USER_ANSWER } from '../tool/ask_user/index.js';
import { shellCwd } from '../tool/bash/background.js';
import type { ToolRegistry } from '../tool/registry.js';
import { resolvePath } from '../tool/shared/paths.js';
import { truncateOutput } from '../tool/truncate.js';
import type { PermissionSubject, Question, ToolDef } from '../tool/types.js';
import { ERROR_CODES } from '../util/errors.js';
import { newId } from '../util/id.js';
import type { QuestionRequest } from './question-broker.js';

export const MAX_PARALLEL = 8;

export const NO_USER_DENIAL = 'Denied: no user is available to approve this (--permission-default deny).';

export interface DispatchCall {
  callId: string;
  tool: string;
  input: unknown;
  index: number;
  invalid?: string;
}

export interface DispatchContext {
  session: Session;
  messageId: string;
  turnId?: string;
  /** The turn's agent; whole-tree snapshots before bash only in `build` ([S08] §4). */
  agent?: string;
  checkpoints?: CheckpointStore;
  /** Shell hooks (`pre_tool` / `post_tool`, [S12] §4, Task 6.5). */
  hooks?: HookRunner;
  cwd: string;
  tools: ToolRegistry;
  permissions: PermissionEngine;
  signal: AbortSignal;
  bus?: EventBus;
  /** Answers a permission ask; without it an ask is a denial (headless). */
  askPermission?: (req: {
    requestId: string;
    callId: string;
    tool: string;
    input: unknown;
    suggestedPattern?: string;
  }) => Promise<PermissionAnswer>;
  /** Drop a pending ask whose turn was interrupted (the broker's `cancel`). */
  cancelAsk?: (requestId: string) => void;
  /** Answers an `ask_user` question; without it the tool gets NO_USER_ANSWER (headless). */
  askUser?: (q: QuestionRequest) => Promise<string | string[]>;
  /** Drop a pending question whose turn was interrupted (the broker's `cancel`). */
  cancelQuestion?: (requestId: string) => void;
  truncateDir?: string;
  now?: () => Date;
  /** Called once when the first permission ask of the step starts (turn → tool_pending_permission). */
  onAsk?: () => void;
}

type Prepared = { call: DispatchCall; part: ToolCallPart; tool?: ToolDef; input?: unknown };

function finish(ctx: DispatchContext, p: Prepared, patch: Partial<ToolCallPart>): void {
  Object.assign(p.part, patch, { endedAt: (ctx.now?.() ?? new Date()).toISOString() });
  ctx.session.setPart(ctx.messageId, p.call.index, structuredClone(p.part), { persist: true });
  ctx.bus?.emit(
    'tool.completed',
    { messageId: ctx.messageId, part: structuredClone(p.part) },
    { sessionId: ctx.session.id },
  );
}

/** One permission check, with the ask flow. false ⇒ the call was finished as denied. */
/** Asks of one session are shown one at a time, in order ([S04] S5.2 AC3). */
const askQueues = new WeakMap<Session, Promise<unknown>>();

function inAskQueue<T>(session: Session, fn: () => Promise<T>): Promise<T> {
  const previous = askQueues.get(session) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  askQueues.set(
    session,
    run.catch(() => undefined),
  );
  return run;
}

/** One permission check, with the ask flow. false ⇒ the call was finished (denied or cancelled). */
async function authorize(
  ctx: DispatchContext,
  p: Prepared,
  tool: ToolDef,
  subject: PermissionSubject,
  input: unknown,
): Promise<boolean> {
  const check = () =>
    ctx.permissions.check({
      tool: tool.name,
      subject,
      input,
      sessionId: ctx.session.id,
      cwd: shellCwd(ctx.session, ctx.cwd),
      mode: ctx.session.permissionMode,
    });
  const first = await check();
  if (first.decision === 'deny') {
    finish(ctx, p, { state: 'denied', output: first.reason });
    return false;
  }
  if (first.decision === 'allow') return true;

  return inAskQueue(ctx.session, async () => {
    if (ctx.signal.aborted) {
      finish(ctx, p, { state: 'cancelled', output: 'Cancelled by the user.' });
      return false;
    }
    // An answer to an earlier ask ("allow for session") may cover this call now.
    const decision = await check();
    if (decision.decision === 'allow') return true;
    if (decision.decision === 'deny') {
      finish(ctx, p, { state: 'denied', output: decision.reason });
      return false;
    }
    const requestId = newId('req');
    const preview =
      (await tool.preview?.(input, { cwd: ctx.cwd, session: ctx.session }).catch(() => undefined)) ?? subject.value;
    const asked = {
      requestId,
      callId: p.call.callId,
      tool: tool.name,
      input,
      subject,
      ...(decision.ruleKey ? { ruleKey: decision.ruleKey } : {}),
      ...(decision.suggestedPattern ? { suggestedPattern: decision.suggestedPattern } : {}),
      ...(decision.risk ? { risk: decision.risk } : {}),
      ...(decision.reason ? { reason: decision.reason } : {}),
      ...(preview ? { preview } : {}),
    };
    ctx.onAsk?.();
    p.part.state = 'asking';
    ctx.session.setPart(ctx.messageId, p.call.index, structuredClone(p.part), { persist: false });
    ctx.bus?.emit('permission.asked', asked, { sessionId: ctx.session.id });
    const answered = (answer: PermissionAnswer) =>
      ctx.bus?.emit('permission.answered', { requestId, callId: p.call.callId, answer }, { sessionId: ctx.session.id });
    if (ctx.askPermission === undefined) {
      // Headless with --permission-default deny ([S08] §3.2): nobody can answer.
      answered({ answer: 'deny' });
      finish(ctx, p, { state: 'denied', output: NO_USER_DENIAL });
      return false;
    }
    const aborted = new Promise<undefined>((resolve) => {
      if (ctx.signal.aborted) resolve(undefined);
      ctx.signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
    const answer = await Promise.race([ctx.askPermission(asked), aborted]);
    if (answer === undefined) {
      ctx.cancelAsk?.(requestId);
      finish(ctx, p, { state: 'cancelled', output: 'Cancelled by the user.' });
      return false;
    }
    answered(answer);
    if (answer.answer === 'deny') {
      const why = answer.feedback ? `Denied by user: ${answer.feedback}` : 'Denied by user.';
      finish(ctx, p, { state: 'denied', output: why });
      return false;
    }
    if (answer.answer === 'session' || answer.answer === 'project') {
      const pattern = answer.pattern ?? decision.suggestedPattern ?? subject.value;
      ctx.permissions.remember?.(ctx.session.id, answer, { ruleKey: decision.ruleKey ?? subject.tool, pattern });
    }
    return true;
  });
}

/** Validate input and resolve permission. Returns the calls allowed to run. */
async function prepare(ctx: DispatchContext, call: DispatchCall): Promise<Prepared | undefined> {
  const part: ToolCallPart = {
    type: 'tool_call',
    callId: call.callId,
    tool: call.tool,
    input: call.input,
    state: 'requested',
  };
  const p: Prepared = { call, part };
  const tool = ctx.tools.get(call.tool);
  if (tool === undefined) {
    const names = ctx.tools
      .list()
      .map((t) => t.name)
      .join(', ');
    finish(ctx, p, { state: 'failed', output: `Error: unknown tool "${call.tool}". Available tools: ${names}.` });
    return undefined;
  }
  if (call.invalid !== undefined) {
    finish(ctx, p, { state: 'failed', output: `Invalid input: the arguments were not valid JSON (${call.invalid}).` });
    return undefined;
  }
  const parsed = tool.input.safeParse(call.input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i: { path: PropertyKey[]; message: string }) => `${i.path.join('.') || '(input)'}: ${i.message}`)
      .join('; ');
    finish(ctx, p, { state: 'failed', output: `Invalid input: ${issues}` });
    return undefined;
  }
  // The engine expands the subject (bash splitting, paths outside the project, [S08] §2.1 step 1).
  if (!(await authorize(ctx, p, tool, tool.permissionKey(parsed.data), parsed.data))) return undefined;
  p.part.state = 'allowed';
  return { ...p, tool, input: parsed.data };
}

/** Snapshot what the call may change, before it runs ([S08] §4). Never blocks the tool on failure. */
async function checkpoint(ctx: DispatchContext, p: Prepared, tool: ToolDef): Promise<void> {
  const store = ctx.checkpoints;
  if (store === undefined || tool.readOnly) return;
  const who = { sessionId: ctx.session.id, callId: p.call.callId, ...(ctx.turnId ? { turnId: ctx.turnId } : {}) };
  try {
    if (tool.category === 'edit') {
      const paths = (tool.affectedPaths?.(p.input) ?? []).map((f) => resolvePath(ctx.cwd, f));
      if (paths.length === 0) return;
      const c = await store.snapshot({ ...who, paths });
      p.part.checkpointId = c.id;
      ctx.bus?.emit(
        'checkpoint.created',
        { checkpointId: c.id, callId: p.call.callId, paths: [...c.present, ...c.absent] },
        { sessionId: ctx.session.id },
      );
    } else if (
      tool.name === 'bash' &&
      (ctx.agent ?? ctx.session.agent) === 'build' &&
      ctx.session.permissionMode !== 'plan'
    ) {
      const { checkpoint: c, reused } = await store.snapshotTree({ ...who, signal: ctx.signal });
      p.part.checkpointId = c.id;
      if (!reused)
        ctx.bus?.emit(
          'checkpoint.created',
          { checkpointId: c.id, callId: p.call.callId, paths: ['.'] },
          { sessionId: ctx.session.id },
        );
    }
  } catch (err) {
    ctx.bus?.emit(
      'error',
      {
        code: 'CHECKPOINT_FAILED',
        message: `No checkpoint before ${tool.name}: ${(err as Error).message}`,
        hint: ERROR_CODES.CHECKPOINT_FAILED.hint,
      },
      { sessionId: ctx.session.id },
    );
  }
}

/** `ask_user` ([S08] §2): `question.asked`, then wait for `answerQuestion`, one dialog at a time. */
function askQuestion(ctx: DispatchContext, q: Question): Promise<string | string[]> {
  const askUser = ctx.askUser;
  if (askUser === undefined) return Promise.resolve(NO_USER_ANSWER);
  return inAskQueue(ctx.session, async () => {
    if (ctx.signal.aborted) throw ctx.signal.reason ?? new DOMException('Interrupted', 'AbortError');
    const requestId = newId('req');
    // The turn stays tool_running ([S05] §7.1 has no question state); the dialog comes from the event.
    ctx.bus?.emit('question.asked', { requestId, ...q }, { sessionId: ctx.session.id });
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => {
        ctx.cancelQuestion?.(requestId);
        reject(ctx.signal.reason ?? new DOMException('Interrupted', 'AbortError'));
      };
      ctx.signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([askUser({ requestId, ...q }), aborted]);
    } finally {
      if (onAbort) ctx.signal.removeEventListener('abort', onAbort);
    }
  });
}

async function execute(ctx: DispatchContext, p: Prepared): Promise<void> {
  const tool = p.tool as ToolDef;
  Object.assign(p.part, { state: 'running', startedAt: (ctx.now?.() ?? new Date()).toISOString() });
  ctx.session.setPart(ctx.messageId, p.call.index, structuredClone(p.part), { persist: false });
  ctx.bus?.emit('tool.started', { messageId: ctx.messageId, callId: p.call.callId }, { sessionId: ctx.session.id });
  try {
    await checkpoint(ctx, p, tool);
    const filePaths = (tool.affectedPaths?.(p.input) ?? []).map((f) => resolvePath(ctx.cwd, f));
    if (ctx.hooks) {
      const pre = await ctx.hooks.run(
        'pre_tool',
        { sessionId: ctx.session.id, cwd: ctx.cwd, tool: tool.name, input: p.input, filePaths },
        ctx.signal,
      );
      if (pre.blocked) {
        return finish(ctx, p, {
          state: 'denied',
          output: `Blocked by hook: ${pre.reason ?? 'pre_tool hook blocked'}`,
        });
      }
    }
    const result = await tool.execute(p.input, {
      session: ctx.session,
      cwd: ctx.cwd,
      signal: ctx.signal,
      onOutput: (text) =>
        ctx.bus?.emit('tool.output', { callId: p.call.callId, stream: 'stdout', text }, { sessionId: ctx.session.id }),
      ask: (q) => askQuestion(ctx, q),
    });
    if (ctx.signal.aborted) return finish(ctx, p, { state: 'cancelled', output: result.output });
    const { output, truncatedPath } = truncateOutput(result.output, p.call.callId, ctx.truncateDir);
    const meta: ToolCallPart['meta'] = {};
    if (truncatedPath) meta.truncatedPath = truncatedPath;
    if (typeof result.meta?.exitCode === 'number') meta.exitCode = result.meta.exitCode;
    if (typeof result.meta?.diff === 'string') meta.diff = result.meta.diff;
    finish(ctx, p, {
      state: result.isError ? 'failed' : 'completed',
      output,
      ...(Object.keys(meta).length ? { meta } : {}),
      ...(result.attachments?.length ? { attachments: result.attachments } : {}),
    });
    if (ctx.hooks) {
      await ctx.hooks
        .run(
          'post_tool',
          { sessionId: ctx.session.id, cwd: ctx.cwd, tool: tool.name, input: p.input, output, filePaths },
          ctx.signal,
        )
        .catch(() => undefined);
    }
  } catch (err) {
    if (ctx.signal.aborted) return finish(ctx, p, { state: 'cancelled', output: 'Cancelled by the user.' });
    finish(ctx, p, { state: 'failed', output: `Error: ${(err as Error).message}`, error: (err as Error).message });
  }
}

async function runParallel(ctx: DispatchContext, group: Prepared[]): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < group.length && !ctx.signal.aborted) await execute(ctx, group[next++] as Prepared);
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, group.length) }, worker));
}

/** Run a step's tool calls; each part ends completed, failed, denied or cancelled. */
export async function dispatchTools(
  ctx: DispatchContext,
  calls: readonly DispatchCall[],
  onRunning?: () => void,
): Promise<void> {
  const ready: Prepared[] = [];
  for (const call of calls) {
    if (ctx.signal.aborted) break;
    const p = await prepare(ctx, call);
    if (p) ready.push(p);
  }
  onRunning?.();
  let i = 0;
  while (i < ready.length && !ctx.signal.aborted) {
    const p = ready[i] as Prepared;
    if (!p.tool?.readOnly) {
      await execute(ctx, p);
      i++;
      continue;
    }
    const group: Prepared[] = [];
    while (i < ready.length && (ready[i] as Prepared).tool?.readOnly) group.push(ready[i++] as Prepared);
    await runParallel(ctx, group);
  }
  // Anything not run because of an interrupt is cancelled.
  for (const p of ready) {
    if (p.part.state === 'allowed' || p.part.state === 'running')
      finish(ctx, p, { state: 'cancelled', output: 'Cancelled by the user.' });
  }
}
