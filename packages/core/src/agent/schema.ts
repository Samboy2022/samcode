/**
 * Custom agents from Markdown ([S07] §2, [S12] §2, [S04] S10.2, [S16] T3):
 * Discovers `~/.config/samcode/agents/*.md` and `.samcode/agents/*.md`, validates front-matter
 * with Zod, warns on unknown tools/keys, strips relaxing permission rules from project agents
 * in untrusted folders, and drafts new agents via `draftCustomAgent`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import type { ModelRef } from '../api/types.js';
import { type PermissionConfig, PermissionConfigSchema } from '../permission/rules.js';
import { parseFrontMatter } from '../util/frontmatter.js';
import type { AgentDef } from './registry.js';

export const KNOWN_AGENT_FRONTMATTER_KEYS = new Set([
  'name',
  'description',
  'mode',
  'model',
  'temperature',
  'tools',
  'permission',
  'color',
]);

export const KNOWN_TOOL_NAMES = new Set([
  'read',
  'list',
  'glob',
  'grep',
  'edit',
  'multi_edit',
  'write',
  'apply_patch',
  'bash',
  'bash_output',
  'bash_kill',
  'web_fetch',
  'web_search',
  'todo_write',
  'todo_read',
  'ask_user',
  'task',
  'skill',
  'lsp_diagnostics',
]);

export const CustomAgentFrontMatterSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().default(''),
    mode: z.enum(['primary', 'subagent', 'all']).default('primary'),
    model: z.string().optional(),
    temperature: z.number().min(0).max(2).optional(),
    tools: z.union([z.record(z.string(), z.boolean()), z.array(z.string())]).optional(),
    permission: PermissionConfigSchema.optional(),
    color: z.string().optional(),
  })
  .passthrough();

/** Whether a `PermissionConfig` contains any relaxing rule (`allow` or `auto`/`acceptEdits` mode). */
export function hasRelaxingPermissions(perm: PermissionConfig | undefined): boolean {
  if (!perm) return false;
  if (perm.mode === 'auto' || perm.mode === 'acceptEdits') return true;
  for (const [k, v] of Object.entries(perm)) {
    if (k === 'mode' || k === 'trustedInstallHosts') continue;
    if (v === 'allow') return true;
    if (v && typeof v === 'object') {
      for (const action of Object.values(v)) {
        if (action === 'allow') return true;
      }
    }
  }
  return false;
}

/** Keep only `deny` and `ask` rules from a `PermissionConfig` (for untrusted project agents). */
export function stripRelaxingPermissions(perm: PermissionConfig): PermissionConfig {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(perm)) {
    if (k === 'mode' || k === 'trustedInstallHosts') continue;
    if (v === 'deny' || v === 'ask') {
      out[k] = v;
    } else if (v && typeof v === 'object') {
      const strict: Record<string, string> = {};
      for (const [pat, action] of Object.entries(v)) {
        if (action === 'deny' || action === 'ask') strict[pat] = action;
      }
      if (Object.keys(strict).length > 0) out[k] = strict;
    }
  }
  return out as PermissionConfig;
}

export interface ParsedCustomAgent {
  agent: AgentDef;
  warnings: string[];
}

export function parseCustomAgentMarkdown(
  markdown: string,
  filePath: string,
  opts: { source: 'user' | 'project'; trusted: boolean; knownTools?: ReadonlySet<string> },
): ParsedCustomAgent {
  const warnings: string[] = [];
  const { data, body } = parseFrontMatter(markdown);
  const knownTools = opts.knownTools ?? KNOWN_TOOL_NAMES;

  for (const key of Object.keys(data)) {
    if (!KNOWN_AGENT_FRONTMATTER_KEYS.has(key)) {
      warnings.push(`${filePath}: unknown front-matter key "${key}" ignored.`);
    }
  }

  const parsed = CustomAgentFrontMatterSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`${filePath}: invalid agent front-matter: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  }
  const fm = parsed.data;
  const name = fm.name ?? basename(filePath, '.md');

  // Parse tools map (`{ bash: true, web_fetch: false }`) or allow-list array
  let tools: '*' | string[] = '*';
  const excludeTools: string[] = [];
  if (Array.isArray(fm.tools)) {
    tools = [];
    for (const t of fm.tools) {
      if (!knownTools.has(t) && !t.startsWith('mcp__')) {
        warnings.push(`${filePath}: unknown tool "${t}".`);
      }
      tools.push(t);
    }
  } else if (fm.tools && typeof fm.tools === 'object') {
    const allowed: string[] = [];
    let hasExplicitTrue = false;
    for (const [t, enabled] of Object.entries(fm.tools)) {
      if (!knownTools.has(t) && !t.startsWith('mcp__')) {
        warnings.push(`${filePath}: unknown tool "${t}".`);
      }
      if (enabled) {
        hasExplicitTrue = true;
        allowed.push(t);
      } else {
        excludeTools.push(t);
      }
    }
    if (hasExplicitTrue && excludeTools.length === 0) tools = allowed;
  }

  let permission = fm.permission as PermissionConfig | undefined;
  if (opts.source === 'project' && !opts.trusted && hasRelaxingPermissions(permission)) {
    warnings.push(
      `${filePath}: project agent "${name}" relaxes permissions in an untrusted folder; relaxing rules were ignored.`,
    );
    permission = permission ? stripRelaxingPermissions(permission) : undefined;
  }

  const agent: AgentDef = {
    name,
    description: fm.description || `Custom agent (${name})`,
    mode: fm.mode,
    prompt: body || `You are the ${name} coding agent.`,
    builtIn: false,
    source: opts.source,
    tools,
    ...(excludeTools.length > 0 ? { excludeTools } : {}),
    ...(permission && Object.keys(permission).length > 0 ? { permission } : {}),
    ...(fm.model ? { model: fm.model as ModelRef } : {}),
    ...(fm.temperature !== undefined ? { temperature: fm.temperature } : {}),
    ...(fm.color ? { color: fm.color } : {}),
  };

  return { agent, warnings };
}

export interface LoadCustomAgentsOptions {
  projectDir: string;
  configDir?: string;
  trusted: boolean;
  knownTools?: ReadonlySet<string>;
}

/** Discover custom agents from `~/.config/samcode/agents/*.md` and `.samcode/agents/*.md`. */
export function loadCustomAgents(options: LoadCustomAgentsOptions): { agents: AgentDef[]; warnings: string[] } {
  const byName = new Map<string, AgentDef>();
  const warnings: string[] = [];

  const scan = (dir: string, source: 'user' | 'project') => {
    if (!existsSync(dir)) return;
    let entries: string[];
    try {
      entries = readdirSync(dir)
        .filter((f) => f.endsWith('.md'))
        .sort();
    } catch {
      return;
    }
    for (const file of entries) {
      const full = join(dir, file);
      try {
        const md = readFileSync(full, 'utf8');
        const res = parseCustomAgentMarkdown(md, full, {
          source,
          trusted: options.trusted,
          ...(options.knownTools ? { knownTools: options.knownTools } : {}),
        });
        warnings.push(...res.warnings);
        byName.set(res.agent.name, res.agent);
      } catch (err) {
        warnings.push((err as Error).message ?? String(err));
      }
    }
  };

  if (options.configDir) scan(join(options.configDir, 'agents'), 'user');
  scan(join(options.projectDir, '.samcode', 'agents'), 'project');

  return { agents: [...byName.values()], warnings };
}

/** Draft a custom agent Markdown file using the current model (`samcode agent create`). */
export async function draftCustomAgent(options: {
  name: string;
  purpose: string;
  model: LanguageModel;
  signal?: AbortSignal;
}): Promise<string> {
  const { streamText } = await import('ai');
  const res = streamText({
    model: options.model,
    prompt: [
      `Create a SamCode custom agent Markdown file with YAML front-matter for an agent named "${options.name}".`,
      `Purpose: ${options.purpose}`,
      'Include front-matter keys: `name`, `description`, `mode: primary`, and optional `tools`/`permission`/`color`.',
      'Follow the front-matter with clear, concise system instructions.',
      'Output ONLY the Markdown file content (starting with `---`).',
    ].join('\n'),
    ...(options.signal ? { abortSignal: options.signal } : {}),
    maxRetries: 0,
    onError: () => undefined,
  });
  const text = (await res.text).trim();
  const fenced = /^```(?:markdown|md)?\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text);
  return `${(fenced ? (fenced[1] ?? '') : text).trim()}\n`;
}
