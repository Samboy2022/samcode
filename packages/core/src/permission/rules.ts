/**
 * Permission rules ([S08] §3.1, [S10] §4): the `permission` config block, rule layers (FR-4.1) and
 * the built-in defaults (FR-4.2, FR-4.4, [S16] T5).
 */
import { z } from 'zod';
import type { SessionPermissionMode } from '../session/session.js';
import { PERMISSION_TOOL_KEYS } from '../tool/types.js';

export const PermissionActionSchema = z.enum(['allow', 'ask', 'deny']);
export type PermissionAction = z.infer<typeof PermissionActionSchema>;

export const PermissionModeSchema = z.enum(['default', 'acceptEdits', 'plan', 'auto']);
export type PermissionMode = z.infer<typeof PermissionModeSchema>;
// Session keeps its own copy of the union (import cycle); fail to compile if they drift.
const _modesMatch: [PermissionMode, SessionPermissionMode] extends [SessionPermissionMode, PermissionMode]
  ? true
  : never = true;
void _modesMatch;

/** `"ask"` or `{ "<pattern>": "allow" | "ask" | "deny" }`. */
export const PermissionRuleSchema = z.union([PermissionActionSchema, z.record(z.string(), PermissionActionSchema)]);
export type PermissionRule = z.infer<typeof PermissionRuleSchema>;

const RESERVED = new Set(['mode', 'trustedInstallHosts']);

export const PermissionConfigSchema = z
  .object({
    mode: PermissionModeSchema.optional(),
    /** Hosts `curl … | sh` may install from ([S08] §3.3). */
    trustedInstallHosts: z.array(z.string()).optional(),
    /** Internal: set from the top-level `protectedBranches` key by `layerRules`; refused in a `permission` block. */
    protectedBranches: z.array(z.string()).optional(),
  })
  .catchall(PermissionRuleSchema)
  .superRefine((v, ctx) => {
    if (v.protectedBranches !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['protectedBranches'],
        message: 'protectedBranches is a top-level key ([S10] §2), not part of "permission"',
      });
    }
    for (const key of Object.keys(v)) {
      if (key === 'protectedBranches') continue;
      if (RESERVED.has(key)) continue;
      if ((PERMISSION_TOOL_KEYS as readonly string[]).includes(key) || /^mcp__[\w*-]+(__[\w*-]+)?$/.test(key)) continue;
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `unknown permission key "${key}" (use ${PERMISSION_TOOL_KEYS.join(', ')} or mcp__<server>__<tool>)`,
      });
    }
  });
export type PermissionConfig = z.infer<typeof PermissionConfigSchema>;

/**
 * What one engine layer holds: the `permission` block plus the top-level `protectedBranches` key
 * ([S10] §2), which hard-deny reads per layer.
 */
export type LayerRules = PermissionConfig;

/** A config's rules for the engine: `permission` + top-level `protectedBranches`. */
export function layerRules(config: { permission?: PermissionConfig; protectedBranches?: string[] }): LayerRules {
  const rules = { ...config.permission } as LayerRules;
  if (config.protectedBranches) rules.protectedBranches = config.protectedBranches;
  return rules;
}

/** FR-4.1 precedence, highest first. */
export const LAYER_ORDER = ['managed', 'flags', 'projectLocal', 'project', 'user', 'agent', 'builtin'] as const;
export type LayerName = (typeof LAYER_ORDER)[number];

export interface RuleLayer {
  name: LayerName;
  rules: LayerRules;
  /** Untrusted folder ([S08] §3.5): this layer can only make decisions stricter. */
  restricted?: boolean;
  /** File the rules came from (shown in deny reasons). */
  source?: string;
}

export const DEFAULT_PROTECTED_BRANCHES = ['main', 'master', 'production', 'release/*'];

/** Files whose content is a secret ([S16] T5); read-denied by default, high-risk in bash. */
export const SECRET_FILE_PATTERNS = [
  // A pattern without "/" matches the file name in any folder; users override one by writing the same pattern.
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  'id_rsa*',
  'id_dsa*',
  'id_ecdsa*',
  'id_ed25519*',
  '.netrc',
  '.pgpass',
  '**/.aws/credentials',
  '**/.ssh/**',
];

/** Templates and public keys that look like secrets but are meant to be read. */
export const SECRET_FILE_EXCEPTIONS = [
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
  'id_rsa.pub',
  'id_dsa.pub',
  'id_ecdsa.pub',
  'id_ed25519.pub',
];

/** Bash commands allowed without asking (FR-4.2). Read-only; anything risky in them is checked separately. */
export const SAFE_COMMANDS = [
  'ls',
  'ls *',
  'pwd',
  'cd',
  'cd *',
  'echo',
  'echo *',
  'cat *',
  'head *',
  'tail *',
  'wc *',
  'which *',
  'whoami',
  'date',
  'uname',
  'uname *',
  'tree',
  'tree *',
  'file *',
  'stat *',
  'du *',
  'df',
  'df *',
  'grep *',
  'rg *',
  'basename *',
  'dirname *',
  'realpath *',
  'true',
  'false',
  'test *',
  '[ *',
  'git status',
  'git status *',
  'git diff',
  'git diff *',
  'git log',
  'git log *',
  'git show',
  'git show *',
  'git branch',
  'git branch --list*',
  'git branch --show-current',
  'git rev-parse *',
  'git blame *',
  'git ls-files',
  'git ls-files *',
];

/** Read-only git for `plan` mode ([S08] §3.4). */
export const READ_ONLY_GIT = SAFE_COMMANDS.filter((c) => c.startsWith('git '));

const allowAll = (patterns: readonly string[]) => Object.fromEntries(patterns.map((p) => [p, 'allow' as const]));

export function builtinRules(): PermissionConfig {
  return {
    read: {
      '*': 'allow',
      ...Object.fromEntries(SECRET_FILE_PATTERNS.map((p) => [p, 'deny' as const])),
      ...allowAll(SECRET_FILE_EXCEPTIONS),
    },
    edit: 'ask',
    // [S13] §6: commit and push ask by default, also in acceptEdits (a user `git *: allow` is shorter, so these still win).
    bash: {
      '*': 'ask',
      ...allowAll(SAFE_COMMANDS),
      'git diff *--output*': 'ask',
      'git commit*': 'ask',
      'git push*': 'ask',
    },
    web_fetch: 'ask',
    web_search: 'ask',
    task: 'allow',
    external_directory: 'ask',
    'mcp__*': 'ask',
  };
}

/** `"ask"` → `{ "*": "ask" }`. */
export function ruleEntries(rule: PermissionRule): [string, PermissionAction][] {
  return typeof rule === 'string' ? [['*', rule]] : Object.entries(rule);
}

/** Rule keys of `rules` that apply to `tool` (exact or glob such as `mcp__github__*`). */
export function rulesFor(rules: PermissionConfig, tool: string): PermissionRule[] {
  const out: PermissionRule[] = [];
  for (const [key, value] of Object.entries(rules)) {
    if (RESERVED.has(key) || value === undefined) continue;
    if (
      key === tool ||
      (key.includes('*') && new RegExp(`^${key.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(tool))
    ) {
      out.push(value as PermissionRule);
    }
  }
  return out;
}

export const STRICTNESS: Record<PermissionAction, number> = { allow: 0, ask: 1, deny: 2 };
export const stricter = (a: PermissionAction, b: PermissionAction): PermissionAction =>
  STRICTNESS[a] >= STRICTNESS[b] ? a : b;
