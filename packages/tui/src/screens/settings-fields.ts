/**
 * `/settings` groups and fields ([S10] §5): each field is a config key (dotted) and an editor kind.
 * Values are checked by core when saved (`CONFIG_INVALID`), so the list here only shapes the editor.
 */
import { themeNames } from '../theme/engine.js';

export type FieldKind =
  | { type: 'toggle' }
  | { type: 'select'; options: readonly string[] }
  | { type: 'text' }
  | { type: 'number' }
  /** String array, edited as comma-separated text. */
  | { type: 'list' }
  /** `pattern = action` rules (permission.bash…), edited as comma-separated text. */
  | { type: 'rules' };

export interface SettingField {
  key: string;
  label: string;
  kind: FieldKind;
  help?: string;
}

export type GroupId =
  | 'general'
  | 'appearance'
  | 'permissions'
  | 'providers'
  | 'context'
  | 'keybindings'
  | 'mcp'
  | 'privacy'
  | 'advanced';

export interface SettingGroup {
  id: GroupId;
  label: string;
  fields: SettingField[];
}

const toggle = { type: 'toggle' } as const;
const text = { type: 'text' } as const;
const number = { type: 'number' } as const;
const list = { type: 'list' } as const;
const select = (...options: string[]) => ({ type: 'select', options }) as const;
const ACTIONS = ['ask', 'allow', 'deny'];

export function settingGroups(themes: readonly string[] = themeNames()): SettingGroup[] {
  return [
    {
      id: 'general',
      label: 'General',
      fields: [
        { key: 'agent', label: 'Default agent', kind: text, help: 'Primary agent for new sessions (build, plan…).' },
        { key: 'model', label: 'Model', kind: text, help: 'provider/model-id, e.g. anthropic/claude-sonnet-5-5.' },
        { key: 'smallModel', label: 'Small model', kind: text, help: 'Cheap model for titles and summaries.' },
        { key: 'fallbackModels', label: 'Fallback models', kind: list, help: 'Tried in order when the model fails.' },
        { key: 'reasoning.effort', label: 'Reasoning effort', kind: select('off', 'low', 'medium', 'high') },
        { key: 'language', label: 'Language', kind: text, help: 'UI language code (English only for now).' },
        { key: 'autoupdate', label: 'Updates', kind: select('notify', 'auto', 'off') },
      ],
    },
    {
      id: 'appearance',
      label: 'Appearance',
      fields: [
        { key: 'theme', label: 'Theme', kind: select(...themes), help: 'Applies as you move.' },
        { key: 'ui.diffStyle', label: 'Diff style', kind: select('auto', 'unified', 'split') },
        { key: 'ui.showReasoning', label: 'Reasoning display', kind: select('collapsed', 'hidden', 'expanded') },
        { key: 'ui.codeLineNumbers', label: 'Line numbers in code', kind: toggle },
        { key: 'ui.asciiOnly', label: 'ASCII only', kind: toggle },
        { key: 'ui.reducedMotion', label: 'Reduced motion', kind: toggle },
        {
          key: 'ui.fullscreen',
          label: 'Fullscreen',
          kind: toggle,
          help: 'Input pinned at the bottom; scroll with the wheel or PgUp/PgDn. Applies on next start.',
        },
        { key: 'ui.plain', label: 'Plain output', kind: toggle, help: 'Screen-reader friendly lines.' },
        { key: 'ui.showCost', label: 'Show cost', kind: toggle },
        { key: 'ui.showTokens', label: 'Show tokens', kind: toggle },
        { key: 'ui.compactToolCards', label: 'Compact tool cards', kind: toggle },
        { key: 'ui.notifications', label: 'Notifications', kind: select('bell', 'os', 'off') },
      ],
    },
    {
      id: 'permissions',
      label: 'Permissions',
      fields: [
        {
          key: 'permission.mode',
          label: 'Mode',
          kind: select('default', 'acceptEdits', 'plan', 'auto'),
          help: 'auto runs everything without asking (YOLO).',
        },
        { key: 'permission.edit', label: 'File edits', kind: select(...ACTIONS) },
        { key: 'permission.webfetch', label: 'Web fetch', kind: select(...ACTIONS) },
        {
          key: 'permission.bash',
          label: 'Bash rules',
          kind: { type: 'rules' },
          help: 'pattern = allow|ask|deny, comma-separated, e.g. npm test = allow, git push * = ask',
        },
        { key: 'protectedBranches', label: 'Protected branches', kind: list },
      ],
    },
    {
      id: 'providers',
      label: 'Providers',
      fields: [{ key: 'disabledProviders', label: 'Hidden providers', kind: list }],
    },
    {
      id: 'context',
      label: 'Context',
      fields: [
        { key: 'compaction.auto', label: 'Compact automatically', kind: toggle },
        { key: 'compaction.threshold', label: 'Compact at (share of window)', kind: number, help: '0–1, e.g. 0.8' },
        { key: 'compaction.keepRecentTurns', label: 'Keep recent turns', kind: number },
        { key: 'compaction.pruneToolOutputs', label: 'Prune old tool output', kind: toggle },
        { key: 'instructions', label: 'Extra rules files', kind: list },
      ],
    },
    { id: 'keybindings', label: 'Keybindings', fields: [] },
    { id: 'mcp', label: 'MCP', fields: [] },
    {
      id: 'privacy',
      label: 'Privacy',
      fields: [
        {
          key: 'telemetry',
          label: 'Anonymous usage events',
          kind: toggle,
          help: 'Only app_started, session_completed, error, feature_used; never prompts, code, paths or keys.',
        },
      ],
    },
    {
      id: 'advanced',
      label: 'Advanced',
      fields: [
        { key: 'maxSteps', label: 'Max steps per turn', kind: number },
        { key: 'shell.unix', label: 'Shell (macOS/Linux)', kind: text, help: 'auto, or a path such as /bin/zsh.' },
        { key: 'shell.windows', label: 'Shell (Windows)', kind: select('pwsh', 'powershell', 'git-bash', 'cmd') },
        { key: 'sandbox.enabled', label: 'Sandbox', kind: toggle },
        { key: 'sandbox.network', label: 'Sandbox network', kind: select('ask', 'allow', 'deny') },
        { key: 'ignore', label: 'Ignored globs', kind: list },
        { key: 'budget.session', label: 'Budget per session (USD)', kind: number },
        { key: 'budget.daily', label: 'Budget per day (USD)', kind: number },
        { key: 'currency.code', label: 'Currency', kind: text, help: 'Three letters, e.g. NGN.' },
      ],
    },
  ];
}

/** Read a dotted key from a config object. */
export function getPath(config: Record<string, unknown> | undefined, key: string): unknown {
  let v: unknown = config;
  for (const part of key.split('.')) {
    if (!v || typeof v !== 'object') return undefined;
    v = (v as Record<string, unknown>)[part];
  }
  return v;
}

/** A value as the field shows it. */
export function display(kind: FieldKind, v: unknown): string {
  if (v === undefined || v === null) return '';
  if (kind.type === 'toggle') return v ? 'on' : 'off';
  if (kind.type === 'list' && Array.isArray(v)) return v.join(', ');
  if (kind.type === 'rules') {
    if (typeof v === 'string') return `* = ${v}`;
    if (v && typeof v === 'object')
      return Object.entries(v)
        .map(([p, a]) => `${p} = ${String(a)}`)
        .join(', ');
  }
  return String(v);
}

/** Text typed into a text / number / list / rules editor → the value to save (undefined clears it). */
export function parseInput(kind: FieldKind, raw: string): unknown {
  const s = raw.trim();
  if (s === '') return undefined;
  if (kind.type === 'number') return Number.isFinite(Number(s)) ? Number(s) : s;
  if (kind.type === 'list')
    return s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  if (kind.type === 'rules') {
    const rules: Record<string, string> = {};
    for (const part of s.split(',')) {
      const eq = part.lastIndexOf('=');
      if (eq < 0) rules[part.trim()] = 'ask';
      else rules[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    }
    // A single `* = action` is the plain form.
    const keys = Object.keys(rules);
    return keys.length === 1 && keys[0] === '*' ? rules['*'] : rules;
  }
  return s;
}

const MODE_RANK: Record<string, number> = { plan: 0, default: 1, acceptEdits: 2, auto: 3 };
const ACTION_RANK: Record<string, number> = { deny: 0, ask: 1, allow: 2 };

function actionOf(rules: unknown, pattern: string): number {
  if (typeof rules === 'string') return ACTION_RANK[rules] ?? 1;
  if (rules && typeof rules === 'object') {
    const r = rules as Record<string, string>;
    return ACTION_RANK[r[pattern] ?? r['*'] ?? 'ask'] ?? 1;
  }
  return 1;
}

/**
 * Does saving `to` over `from` let SamCode do more without asking ([S11] §6: relaxations are
 * confirmed)? Mode up the ladder plan → default → acceptEdits → auto, or a rule moving toward allow.
 */
export function relaxes(key: string, from: unknown, to: unknown): boolean {
  if (key === 'permission.mode') return (MODE_RANK[String(to)] ?? 1) > (MODE_RANK[String(from ?? 'default')] ?? 1);
  if (!key.startsWith('permission.')) return false;
  const patterns = new Set<string>(['*']);
  for (const v of [from, to]) if (v && typeof v === 'object') for (const p of Object.keys(v)) patterns.add(p);
  return [...patterns].some((p) => actionOf(to, p) > actionOf(from, p));
}
