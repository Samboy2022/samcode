/**
 * `AgentRegistry` ([S05] §4, [S07] §2, [S04] S10.1):
 * Built-in primary agents (`build`, `plan`, `ask`, `debug`, `review`) and sub-agents (`general`, `explore`),
 * plus custom Markdown agents (Task 6.2) and config `agents.<name>` overrides.
 */
import type { AgentInfo, ModelInfo, ModelRef } from '../api/types.js';
import type { AgentConfig } from '../config/schema.js';
import type { PermissionConfig, PermissionMode } from '../permission/rules.js';
import { SamCodeError } from '../util/errors.js';
import { AGENT_PROMPTS } from './prompts/index.js';

export type AgentMode = 'primary' | 'subagent' | 'all';

export interface AgentDef {
  name: string;
  description: string;
  mode: AgentMode;
  prompt: string;
  builtIn: boolean;
  source?: 'builtin' | 'user' | 'project';
  /** Allow-list of tool names (`'*'` = all tools; `excludeTools` removes specific ones). */
  tools: '*' | readonly string[];
  /** Tools explicitly excluded (e.g. `task` for `general`, or `{ web_fetch: false }` in custom agents). */
  excludeTools?: readonly string[];
  /** Forced permission mode when this agent is active (e.g. `plan` agent → `plan`). */
  permissionMode?: PermissionMode;
  /** Per-agent permission rules (e.g. `review` restricts bash to `git diff/log/show`). */
  permission?: PermissionConfig;
  model?: ModelRef;
  temperature?: number;
  color?: string;
}

const READ_ONLY_TOOLS = ['read', 'list', 'glob', 'grep'] as const;

export const BUILTIN_AGENT_DEFS: readonly AgentDef[] = [
  {
    name: 'build',
    description: 'Default coding agent: implements changes, runs tests, and verifies.',
    mode: 'primary',
    prompt: AGENT_PROMPTS.build,
    builtIn: true,
    source: 'builtin',
    tools: '*',
  },
  {
    name: 'plan',
    description: 'Read-only planner: analyses the codebase and produces a numbered plan.',
    mode: 'primary',
    prompt: AGENT_PROMPTS.plan,
    builtIn: true,
    source: 'builtin',
    tools: [...READ_ONLY_TOOLS, 'web_fetch', 'todo_write', 'todo_read', 'ask_user', 'task'],
    permissionMode: 'plan',
    permission: { edit: 'deny', bash: 'deny' },
  },
  {
    name: 'ask',
    description: 'Read-only assistant: answers questions about the codebase without making changes.',
    mode: 'primary',
    prompt: AGENT_PROMPTS.ask,
    builtIn: true,
    source: 'builtin',
    tools: [...READ_ONLY_TOOLS, 'todo_read', 'ask_user'],
    permissionMode: 'plan',
    permission: { edit: 'deny', bash: 'deny' },
  },
  {
    name: 'debug',
    description: 'Root-cause debugger: hypothesis → instrument → reproduce → fix → verify.',
    mode: 'primary',
    prompt: AGENT_PROMPTS.debug,
    builtIn: true,
    source: 'builtin',
    tools: '*',
  },
  {
    name: 'review',
    description: 'Code reviewer: inspects diffs and git history and reports findings by severity.',
    mode: 'primary',
    prompt: AGENT_PROMPTS.review,
    builtIn: true,
    source: 'builtin',
    tools: [...READ_ONLY_TOOLS, 'bash', 'todo_write', 'todo_read', 'ask_user'],
    permission: {
      edit: 'deny',
      bash: {
        'git diff*': 'allow',
        'git log*': 'allow',
        'git show*': 'allow',
        'git status*': 'allow',
        '*': 'deny',
      },
    },
  },
  {
    name: 'general',
    description: 'Sub-agent for delegated multi-step tasks (all tools except task).',
    mode: 'subagent',
    prompt: AGENT_PROMPTS.general,
    builtIn: true,
    source: 'builtin',
    tools: '*',
    excludeTools: ['task'],
  },
  {
    name: 'explore',
    description: 'Fast read-only sub-agent for codebase search and summaries.',
    mode: 'subagent',
    prompt: AGENT_PROMPTS.explore,
    builtIn: true,
    source: 'builtin',
    tools: [...READ_ONLY_TOOLS],
    permissionMode: 'plan',
    permission: { edit: 'deny', bash: 'deny' },
  },
];

/** Whether `toolName` is offered to `agent` ([S07] §2). */
export function isToolAllowedForAgent(agent: AgentDef, toolName: string): boolean {
  if (agent.excludeTools?.includes(toolName)) return false;
  if (agent.tools === '*') return true;
  return agent.tools.includes(toolName);
}

/**
 * Models without tool support ("chat only") are allowed only in the `ask` agent ([S09] §3, Task 6.1).
 */
export function assertModelAllowedForAgent(
  agentName: string,
  modelInfo?: Pick<ModelInfo, 'ref' | 'capabilities'>,
): void {
  if (modelInfo && !modelInfo.capabilities.tools && agentName !== 'ask') {
    throw new SamCodeError(
      'CONFIG_INVALID',
      `Model ${modelInfo.ref} is chat-only (no tool support) and cannot be used with the "${agentName}" agent.`,
      { hint: 'Switch to the "ask" agent (/agent ask or Tab) or pick a tool-capable model (/model).' },
    );
  }
}

export interface AgentRegistryOptions {
  /** Custom agents loaded from Markdown files (Task 6.2). */
  custom?: readonly AgentDef[];
  /** Per-agent overrides from `config.agents`. */
  overrides?: Readonly<Record<string, AgentConfig>>;
}

export class AgentRegistry {
  readonly #agents = new Map<string, AgentDef>();

  constructor(options: AgentRegistryOptions = {}) {
    for (const def of BUILTIN_AGENT_DEFS) {
      this.#agents.set(def.name, { ...def });
    }
    for (const def of options.custom ?? []) {
      this.#agents.set(def.name, { ...def });
    }
    for (const [name, cfg] of Object.entries(options.overrides ?? {})) {
      const existing = this.#agents.get(name);
      if (!existing) continue;
      this.#agents.set(name, {
        ...existing,
        ...(cfg.model ? { model: cfg.model as ModelRef } : {}),
        ...(cfg.temperature !== undefined ? { temperature: cfg.temperature } : {}),
        ...(cfg.color ? { color: cfg.color } : {}),
        ...(cfg.permission ? { permission: { ...existing.permission, ...(cfg.permission as PermissionConfig) } } : {}),
      });
    }
  }

  register(def: AgentDef): void {
    this.#agents.set(def.name, { ...def });
  }

  get(name: string): AgentDef | undefined {
    return this.#agents.get(name);
  }

  has(name: string): boolean {
    return this.#agents.has(name);
  }

  /** All registered agents as `AgentInfo[]` for `CoreAPI.listAgents()`. */
  list(): AgentInfo[] {
    return [...this.#agents.values()].map((a) => ({
      name: a.name,
      description: a.description,
      mode: a.mode,
      ...(a.model ? { model: a.model } : {}),
      ...(a.color ? { color: a.color } : {}),
    }));
  }

  /** Primary (Tab-switchable) agents in order. */
  primaryAgents(): AgentDef[] {
    return [...this.#agents.values()].filter((a) => a.mode === 'primary' || a.mode === 'all');
  }

  /** Next or previous primary agent name for Tab / Shift+Tab cycling. */
  cyclePrimary(current: string, direction: 1 | -1 = 1): string {
    const list = this.primaryAgents();
    if (list.length === 0) return current;
    const idx = list.findIndex((a) => a.name === current);
    const next = idx === -1 ? 0 : (idx + direction + list.length) % list.length;
    return list[next]?.name ?? current;
  }
}
