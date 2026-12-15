/** Small helpers of `AgentRunner`, split from runner.ts to keep files small. */
import type { Usage } from '../api/types.js';
import {
  type PermissionCheck,
  type PermissionDecision,
  type PermissionEngine,
  RulePermissionEngine,
} from '../permission/engine.js';
import { layerRules } from '../permission/rules.js';
import type { Session } from '../session/session.js';
import type { ToolRegistry } from '../tool/registry.js';
import type { AgentDef } from './registry.js';
import type { ObservedCall } from './repetition.js';

export const zeroUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd: 0 });

/**
 * Enforce an agent's `permissionMode` and stricter `permission` rules without ever weakening the
 * session's base `PermissionEngine` ([S07] §2, [S12] §2).
 */
export function wrapAgentPermissions(
  base: PermissionEngine,
  agentDef: AgentDef | undefined,
  cwd: string,
): PermissionEngine {
  if (!agentDef || (!agentDef.permissionMode && !agentDef.permission)) return base;
  const agentEngine = agentDef.permission
    ? new RulePermissionEngine({
        projectDir: cwd,
        layers: [{ name: 'agent', rules: layerRules({ permission: agentDef.permission }) }],
      })
    : undefined;
  return {
    async check(req: PermissionCheck): Promise<PermissionDecision> {
      if (agentEngine) {
        const d = await agentEngine.check(req);
        if (d.decision === 'deny') return d;
      }
      return base.check({ ...req, ...(agentDef.permissionMode ? { mode: agentDef.permissionMode } : {}) });
    },
    ...(base.remember ? { remember: base.remember.bind(base) } : {}),
  };
}

/** The step's tool calls as the repetition detector sees them. */
export function observedCalls(session: Session, messageId: string, tools: ToolRegistry): ObservedCall[] {
  return (session.message(messageId)?.parts ?? []).flatMap((p) => {
    if (p.type !== 'tool_call') return [];
    const tool = tools.get(p.tool);
    let keyArg: string | undefined;
    try {
      keyArg = tool?.render?.(p.input as never).keyArg;
    } catch {
      keyArg = undefined; // invalid input: the tool name alone
    }
    const changes = tool !== undefined && (tool.category === 'edit' || tool.name === 'bash');
    return [
      {
        tool: p.tool,
        input: p.input,
        state: p.state,
        action: keyArg ? `${p.tool}: ${keyArg}` : p.tool,
        changedFiles: changes,
      },
    ];
  });
}
