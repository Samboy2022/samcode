/**
 * Slash commands the shell needs now (`/model`, `/new`, `/help`, `/quit`), replacing the prototype's
 * `if/else`. Task 4.9 turns this into the full registry with the palette and the rest of [S11] §4.
 */
import type { ModelRef } from '@samcode-code/core';
import { t } from '../i18n/en.js';

export interface CommandContext {
  /** Show a line in the conversation. */
  note: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  openModelPicker: () => void;
  setModel: (ref: ModelRef) => Promise<void>;
  newSession: () => Promise<void>;
  exit: () => void;
}

export interface SlashCommand {
  name: string;
  aliases?: string[];
  run: (args: string, ctx: CommandContext) => Promise<void> | void;
}

/** `provider/model-id` (same rule as core's `isModelRef`). */
export const MODEL_REF = /^[^/\s]+\/\S+$/;

export const BUILTIN_COMMANDS: readonly SlashCommand[] = [
  {
    name: 'model',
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
  { name: 'new', aliases: ['clear'], run: (_a, ctx) => ctx.newSession() },
  { name: 'help', run: (_a, ctx) => ctx.note(t('command.help')) },
  { name: 'quit', aliases: ['exit'], run: (_a, ctx) => ctx.exit() },
];

/** Run `/name args`. Unknown names get the prototype's hint ([S11] §4, prototype check #13). */
export async function runSlashCommand(line: string, ctx: CommandContext, commands = BUILTIN_COMMANDS): Promise<void> {
  const m = /^\/(\S+)\s*([\s\S]*)$/.exec(line.trim());
  if (!m) return;
  const name = (m[1] ?? '').toLowerCase();
  const cmd = commands.find((c) => c.name === name || c.aliases?.includes(name));
  if (!cmd) return ctx.note(t('command.unknown', { name }), 'error');
  try {
    await cmd.run((m[2] ?? '').trim(), ctx);
  } catch (err) {
    ctx.note((err as Error).message, 'error');
  }
}
