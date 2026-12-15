/**
 * Slash command registry ([S11] §4, Task 4.9): a command is a name, aliases, a one-line
 * description, an argument hint and a handler. `runSlashCommand` parses `/name args`, the `/`
 * menu uses `suggestCommands`, `/help` uses `helpText`. The commands themselves are in `builtin.ts`.
 */
import type { CoreAPI, CostTotals, ModelRef, UsageTotals } from '@samcode-code/core';
import { type MessageKey, t } from '../i18n/en.js';

export type ReasoningEffort = 'off' | 'low' | 'medium' | 'high';
export const EFFORTS: readonly ReasoningEffort[] = ['off', 'low', 'medium', 'high'];

/** Session cost from the host's ledger ([S09] §6): this session, today and this month. */
export interface CostReport {
  session: UsageTotals;
  today: UsageTotals;
  month: UsageTotals;
  /** This month, per model. */
  byModel: Record<string, UsageTotals>;
}

export interface RulesSummary {
  files: string[];
  tokens: number;
  truncated: boolean;
  untrusted: boolean;
  warning?: string;
}

/** What the host (the CLI) adds for `/status`, `/cost`, `/init`, `/memory`, and `#`. */
export interface HostInfo {
  version?: string;
  /** Config files that were loaded, in order. */
  configFiles?: string[];
  costReport?: (sessionId: string | undefined) => Promise<CostReport>;
  rulesSummary?: () => RulesSummary;
  appendMemory?: (text: string) => Promise<string>;
  openMemory?: () => Promise<string>;
  runInit?: (sessionId: string | undefined) => Promise<string>;
  renameSession?: (sessionId: string, title: string) => Promise<void>;
  deleteSession?: (sessionId: string) => Promise<void>;
  exportToFile?: (sessionId: string, format: 'md' | 'json', outPath?: string) => Promise<string>;
}

/** The shell's state, read by `/status`, `/cost` and `/permissions`. */
export interface CommandSnapshot {
  cwd: string;
  sessionId?: string;
  model?: ModelRef;
  agent: string;
  mode: string;
  reasoning?: ReasoningEffort;
  cost?: CostTotals;
  context?: { used: number; window: number };
  /** A turn is running: commands that rewrite history wait for it. */
  busy?: boolean;
}

export interface CommandContext {
  /** Show a line in the conversation. */
  note: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  openModelPicker: () => void;
  /** Open the login/logout dialog; `provider` skips the picker. */
  openLogin: (mode: 'login' | 'logout', provider?: string) => void;
  setModel: (ref: ModelRef) => Promise<void>;
  /** Pickers (Task 4.7). */
  openPicker: (kind: 'agent' | 'theme' | 'sessions') => Promise<void> | void;
  setAgent: (name: string) => Promise<void>;
  setTheme: (name: string) => Promise<void>;
  /** `/settings`: the settings screen. */
  openSettings: () => void;
  /** `/setup`: run the first-run wizard again. */
  openSetup: () => void;
  /** `/rewind`: open the rewind dialog. */
  openRewind: () => void;
  /** Submit a prompt directly (used by `/review` and custom commands). */
  submitPrompt?: (text: string) => Promise<void>;
  /** `/think`: effort for the next messages. */
  setReasoning: (effort: ReasoningEffort) => void;
  /** A read-only text dialog (help, keys, cost, status, permissions). */
  showInfo: (title: string, body: string) => void;
  snapshot: () => CommandSnapshot;
  client: Pick<CoreAPI, 'getConfig' | 'listProviders' | 'mcpStatus' | 'compact' | 'undo'>;
  host?: HostInfo;
  newSession: () => Promise<void>;
  exit: () => void;
}

export interface SlashCommand {
  name: string;
  aliases?: string[];
  /** One line for the `/` menu. */
  description: MessageKey;
  /** Argument hint shown in the menu, e.g. `[provider/model]`. */
  args?: string;
  /** Placeholder: the Build Plan task that brings it. Running it says so; the menu shows it dimmed. */
  later?: string;
  run?: (args: string, ctx: CommandContext) => Promise<void> | void;
}

/** `provider/model-id` (same rule as core's `isModelRef`). */
export const MODEL_REF = /^[^/\s]+\/\S+$/;

/** Every command with its arguments, aliases and description; placeholders last with their task. */
export function commandLines(commands: readonly SlashCommand[]): string[] {
  const label = (c: SlashCommand) =>
    [`/${c.name}`, ...(c.aliases ?? []).map((a) => `/${a}`)].join(', ') + (c.args ? ` ${c.args}` : '');
  const width = Math.max(...commands.map((c) => label(c).length)) + 3;
  const line = (c: SlashCommand) => `  ${label(c).padEnd(width)}${t(c.description)}`;
  const later = commands.filter((c) => c.later);
  return [
    ...commands.filter((c) => !c.later).map(line),
    ...(later.length ? ['', t('command.help.later'), ...later.map((c) => `${line(c)}  (Task ${c.later})`)] : []),
  ];
}

/**
 * Commands for the `/` menu ([S11] §4 "`/` command palette"): shown while the input is a single
 * `/word` with no space yet. Name matches first, then alias matches; an empty query lists them all.
 * Returns undefined when the menu should be closed.
 */
export function suggestCommands(text: string, commands: readonly SlashCommand[]): SlashCommand[] | undefined {
  const m = /^\/(\S*)$/.exec(text);
  if (!m) return undefined;
  const q = (m[1] ?? '').toLowerCase();
  const byName = commands.filter((c) => c.name.startsWith(q));
  const byAlias = commands.filter((c) => !byName.includes(c) && c.aliases?.some((a) => a.startsWith(q)));
  // Commands that work come before placeholders.
  const hits = [...byName, ...byAlias];
  return [...hits.filter((c) => !c.later), ...hits.filter((c) => c.later)];
}

/** Run `/name args`. Unknown names get the prototype's hint ([S11] §4, prototype check #13). */
export async function runSlashCommand(
  line: string,
  ctx: CommandContext,
  commands: readonly SlashCommand[],
): Promise<void> {
  const m = /^\/(\S+)\s*([\s\S]*)$/.exec(line.trim());
  if (!m) return;
  const name = (m[1] ?? '').toLowerCase();
  const cmd = commands.find((c) => c.name === name || c.aliases?.includes(name));
  if (!cmd) return ctx.note(t('command.unknown', { name }), 'error');
  if (!cmd.run) return ctx.note(t('command.later', { name: cmd.name, task: cmd.later ?? '?' }), 'info');
  try {
    await cmd.run((m[2] ?? '').trim(), ctx);
  } catch (err) {
    ctx.note((err as Error).message, 'error');
  }
}
