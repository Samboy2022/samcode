/**
 * One model step of `AgentRunner` ([S07] §1, §3): reasoning options, the system prompt and history
 * from `ContextBuilder`, the token estimate used for calibration, then `runStep`. Split from
 * runner.ts to keep files small.
 */
import type { ModelMessage, SystemModelMessage } from 'ai';
import type { ModelRef } from '../api/types.js';
import { type ContextBuilder, messagesAfterCompaction } from '../context/builder.js';
import { estimateActiveTokens } from '../context/compactor.js';
import type { TokenEstimator } from '../context/tokens.js';
import { parseModelRef } from '../provider/model-ref.js';
import { applyQuirks } from '../provider/quirks.js';
import { reasoningOptions } from '../provider/reasoning.js';
import type { Session } from '../session/session.js';
import type { ToolRegistry } from '../tool/registry.js';
import { newId } from '../util/id.js';
import type { AgentDef } from './registry.js';
import type { AgentRunnerOptions } from './runner-options.js';
import { runStep, type StepResult } from './step.js';

export interface StepDeps {
  options: AgentRunnerOptions;
  context: ContextBuilder;
  tokens: TokenEstimator;
  /** Sessions already told that their model ignores /think. */
  noticed: Set<string>;
  /** The step's raw prompt estimate, for calibrating against the provider's reported input. */
  setRawEstimate: (n: number) => void;
}

export async function runAgentStep(
  d: StepDeps,
  session: Session,
  messageId: string,
  ref: ModelRef,
  signal: AbortSignal,
  ensureMessage: () => void,
  turnId: string,
  agent: string,
  agentDef: AgentDef | undefined,
  tools: ToolRegistry,
): Promise<StepResult> {
  const o = d.options;
  const provider = parseModelRef(ref)?.provider ?? ref;
  const effort = session.reasoning ?? o.reasoning ?? 'off';
  const reasoning = reasoningOptions(provider, effort, o.modelInfo?.(ref));
  if (reasoning.unsupported && !d.noticed.has(`${session.id}:${ref}`)) {
    d.noticed.add(`${session.id}:${ref}`);
    session.note(
      `${ref} does not support reasoning controls; /think ${effort} is ignored for it.`,
      newId('msg'),
      session.agent,
    );
  }
  const info = o.modelInfo?.(ref);
  const { providerOptions } = applyQuirks(ref, { providerOptions: reasoning.providerOptions });
  const history = session.messages.filter((m) => m.id !== messageId);
  let instructions: string | SystemModelMessage[];
  let messages: ModelMessage[] | undefined;
  if (o.instructions !== undefined) {
    instructions = o.instructions;
  } else {
    const baseRules = o.rulesText ?? o.rulesLoader?.load().text ?? '';
    const combinedRules = [baseRules, ...session.nestedRules].filter(Boolean).join('\n\n');
    const built = await d.context.build({
      agent,
      modelRef: ref,
      ...(info ? { modelInfo: info } : {}),
      messages: history,
      ...(combinedRules ? { rulesText: combinedRules } : {}),
      ...(o.skills ? { skills: o.skills.index() } : {}),
      ...(agentDef && !agentDef.builtIn ? { customIdentity: agentDef.prompt } : {}),
      prunedCallIds: session.prunedCallIds,
      turnId,
      signal,
    });
    instructions = built.instructions;
    messages = built.messages;
  }
  const systemText = typeof instructions === 'string' ? instructions : instructions.map((s) => s.content).join('\n');
  // Calibrate against what is actually sent: the compacted, pruned history, not every message.
  d.setRawEstimate(
    d.tokens.estimatePrompt(ref, { systemText, messages: [], ...(info ? { family: info.family } : {}) }).raw +
      estimateActiveTokens(messagesAfterCompaction(history), session.prunedCallIds, info?.family),
  );
  return runStep({
    session,
    messageId,
    model: await o.models.getModel(ref),
    modelRef: ref,
    instructions,
    ...(messages ? { messages } : {}),
    tools,
    providerOptions,
    signal,
    vision: info?.capabilities.vision ?? false,
    ensureMessage,
    ...(o.bus ? { bus: o.bus } : {}),
  });
}
