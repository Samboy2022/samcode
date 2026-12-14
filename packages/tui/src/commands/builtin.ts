/**
 * Slash commands the shell needs now (`/model`, `/new`, `/help`, `/quit`), replacing the prototype's
 * `if/else`. Task 4.9 turns this into the full registry with the palette and the rest of [S11] §4.
 */
import type { ModelRef } from '@samcode-code/core';
import { type MessageKey, t } from '../i18n/en.js';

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

export const BUILTIN_COMMANDS: readonly SlashCommand[] = [
  {
    name: 'model',
    description: 'command.model.desc',
    args: '[provider/model]',
    run: async (args, ctx) => {
      if (!args) return ctx.openModelPicker();
      if (!MODEL_REF.test(args)) {
        return ctx.note(
          `"${args}" is not a model ref. Use provider/model-id, e.g. openrouter/deepseek/deepseek-v4-flash.`,
          'error',
        );
      }
      await ctx.setModel(args as ModelRef);
    },
  },
  { name: 'new', aliases: ['clear'], description: 'command.new.desc', run: (_a, ctx) => ctx.newSession() },
  {
    name: 'login',
    description: 'command.login.desc',
    args: '[provider]',
    run: (a, ctx) => ctx.openLogin('login', a || undefined),
  },
  {
    name: 'logout',
    description: 'command.logout.desc',
    args: '[provider]',
    run: (a, ctx) => ctx.openLogin('logout', a || undefined),
  },
  { name: 'help', description: 'command.help.desc', run: (_a, ctx) => ctx.note(helpText()) },
  { name: 'quit', aliases: ['exit'], description: 'command.quit.desc', run: (_a, ctx) => ctx.exit() },
  // The rest of [S11] §4, so the whole set is visible; each says which task brings it.
  {
    name: 'agent',
    description: 'command.agent.desc',
    args: '[name]',
    run: (a, ctx) => (a ? ctx.setAgent(a) : ctx.openPicker('agent')),
  },
  { name: 'think', description: 'command.think.desc', args: '<off|low|medium|high>', later: '4.9' },
  { name: 'cost', description: 'command.cost.desc', later: '4.9' },
  { name: 'status', description: 'command.status.desc', later: '4.9' },
  { name: 'permissions', description: 'command.permissions.desc', later: '4.9' },
  {
    name: 'theme',
    description: 'command.theme.desc',
    args: '[name]',
    run: (a, ctx) => (a ? ctx.setTheme(a) : ctx.openPicker('theme')),
  },
  { name: 'keys', description: 'command.keys.desc', later: '4.9' },
  { name: 'settings', description: 'command.settings.desc', later: '4.11' },
  { name: 'init', description: 'command.init.desc', later: '5.2' },
  { name: 'memory', description: 'command.memory.desc', later: '5.2' },
  { name: 'compact', description: 'command.compact.desc', args: '[focus]', later: '5.5' },
  { name: 'resume', description: 'command.resume.desc', run: (_a, ctx) => ctx.openPicker('sessions') },
  { name: 'rename', description: 'command.rename.desc', args: '<title>', later: '5.7' },
  { name: 'export', description: 'command.export.desc', args: '[md|json] [path]', later: '5.7' },
  { name: 'undo', description: 'command.undo.desc', later: '5.8' },
  { name: 'rewind', description: 'command.rewind.desc', later: '5.8' },
  { name: 'review', description: 'command.review.desc', later: '6.1' },
  { name: 'mcp', description: 'command.mcp.desc', later: '6.4' },
  { name: 'doctor', description: 'command.doctor.desc', later: '8.5' },
  { name: 'bug', description: 'command.bug.desc', later: '8.5' },
  { name: 'commit', description: 'command.commit.desc', later: '9.7' },
];

/** `/help`: every command with its arguments, aliases and description, then the keys. */
export function helpText(commands: readonly SlashCommand[] = BUILTIN_COMMANDS): string {
  const label = (c: SlashCommand) =>
    [`/${c.name}`, ...(c.aliases ?? []).map((a) => `/${a}`)].join(', ') + (c.args ? ` ${c.args}` : '');
  const width = Math.max(...commands.map((c) => label(c).length)) + 3;
  const line = (c: SlashCommand) => `  ${label(c).padEnd(width)}${t(c.description)}`;
  const later = commands.filter((c) => c.later);
  return [
    t('command.help.title'),
    ...commands.filter((c) => !c.later).map(line),
    ...(later.length ? [t('command.help.later'), ...later.map((c) => `${line(c)}  (Task ${c.later})`)] : []),
    t('command.help.keys'),
  ].join('\n');
}

/**
 * Commands for the `/` menu ([S11] §4 "`/` command palette"): shown while the input is a single
 * `/word` with no space yet. Name matches first, then alias matches; an empty query lists them all.
 * Returns undefined when the menu should be closed.
 */
export function suggestCommands(
  text: string,
  commands: readonly SlashCommand[] = BUILTIN_COMMANDS,
): SlashCommand[] | undefined {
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
export async function runSlashCommand(line: string, ctx: CommandContext, commands = BUILTIN_COMMANDS): Promise<void> {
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
