/**
 * The built-in slash commands ([S11] §4, Task 4.9). Commands whose feature arrives later are
 * listed with `later` (the Build Plan task) so the whole set shows in `/` and `/help`.
 */
import type { ModelRef } from '@samcode-code/core';
import { t } from '../i18n/en.js';
import { keysText, showCost, showHelp, showPermissions, showStatus, think } from './info.js';
import { MODEL_REF, type SlashCommand } from './registry.js';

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
  { name: 'help', aliases: ['?'], description: 'command.help.desc', run: (_a, ctx) => showHelp(ctx, BUILTIN_COMMANDS) },
  { name: 'quit', aliases: ['exit'], description: 'command.quit.desc', run: (_a, ctx) => ctx.exit() },
  // The rest of [S11] §4, so the whole set is visible; each says which task brings it.
  {
    name: 'agent',
    description: 'command.agent.desc',
    args: '[name]',
    run: (a, ctx) => (a ? ctx.setAgent(a) : ctx.openPicker('agent')),
  },
  { name: 'think', description: 'command.think.desc', args: '<off|low|medium|high>', run: think },
  { name: 'cost', description: 'command.cost.desc', run: showCost },
  { name: 'status', description: 'command.status.desc', run: showStatus },
  { name: 'permissions', description: 'command.permissions.desc', run: showPermissions },
  {
    name: 'theme',
    description: 'command.theme.desc',
    args: '[name]',
    run: (a, ctx) => (a ? ctx.setTheme(a) : ctx.openPicker('theme')),
  },
  { name: 'keys', description: 'command.keys.desc', run: (_a, ctx) => ctx.showInfo(t('keys.title'), keysText()) },
  { name: 'settings', description: 'command.settings.desc', run: (_a, ctx) => ctx.openSettings() },
  { name: 'setup', description: 'command.setup.desc', run: (_a, ctx) => ctx.openSetup() },
  {
    name: 'init',
    description: 'command.init.desc',
    run: async (_a, ctx) => {
      if (!ctx.host?.runInit) return ctx.note('Unable to run /init in this host.', 'warning');
      ctx.note('Exploring repository to generate AGENTS.md…', 'info');
      try {
        const path = await ctx.host.runInit(ctx.snapshot().sessionId);
        ctx.note(
          path.endsWith('AGENTS.draft.md')
            ? `AGENTS.md already exists, so the draft was saved to ${path}. Merge what you want from it.`
            : `Created ${path}`,
          'success',
        );
      } catch (err) {
        ctx.note((err as Error).message ?? String(err), 'error');
      }
    },
  },
  {
    name: 'memory',
    description: 'command.memory.desc',
    run: async (_a, ctx) => {
      if (!ctx.host?.openMemory) return ctx.note('Unable to open rules file in this host.', 'warning');
      try {
        const path = await ctx.host.openMemory();
        ctx.note(`Edited ${path}`, 'success');
      } catch (err) {
        ctx.note((err as Error).message ?? String(err), 'error');
      }
    },
  },
  {
    name: 'compact',
    description: 'command.compact.desc',
    args: '[focus]',
    run: async (args, ctx) => {
      const sid = ctx.snapshot().sessionId;
      if (!sid) return ctx.note('No active session to compact.', 'warning');
      ctx.note('Compacting conversation…', 'info');
      try {
        const { action } = await ctx.client.compact(sid, args || undefined);
        if (action === 'none') ctx.note('Nothing to compact yet: the conversation is still short.', 'info');
      } catch (err) {
        ctx.note((err as Error).message ?? String(err), 'error');
      }
    },
  },
  { name: 'resume', description: 'command.resume.desc', run: (_a, ctx) => ctx.openPicker('sessions') },
  {
    name: 'rename',
    description: 'command.rename.desc',
    args: '<title>',
    run: async (args, ctx) => {
      const sid = ctx.snapshot().sessionId;
      if (!sid) return ctx.note('No active session to rename.', 'warning');
      const title = args.trim();
      if (!title) return ctx.note('Usage: /rename <title>', 'warning');
      if (!ctx.host?.renameSession) return ctx.note('Rename is unavailable in this host.', 'warning');
      await ctx.host.renameSession(sid, title);
      ctx.note(`Renamed session to "${title}".`, 'success');
    },
  },
  {
    name: 'export',
    description: 'command.export.desc',
    args: '[md|json] [path]',
    run: async (args, ctx) => {
      const sid = ctx.snapshot().sessionId;
      if (!sid) return ctx.note('No active session to export.', 'warning');
      if (!ctx.host?.exportToFile) return ctx.note('Export is unavailable in this host.', 'warning');
      const parts = args.trim().split(/\s+/).filter(Boolean);
      const first = parts[0]?.toLowerCase();
      const format: 'md' | 'json' = first === 'json' || first === 'md' ? first : 'md';
      const outPath = first === 'json' || first === 'md' ? parts[1] : parts[0];
      try {
        const saved = await ctx.host.exportToFile(sid, format, outPath);
        ctx.note(`Exported session (${format}) to ${saved}`, 'success');
      } catch (err) {
        ctx.note((err as Error).message ?? String(err), 'error');
      }
    },
  },
  {
    name: 'undo',
    description: 'command.undo.desc',
    run: async (_a, ctx) => {
      const sid = ctx.snapshot().sessionId;
      if (!sid) return ctx.note('No active session to undo.', 'warning');
      try {
        await ctx.client.undo(sid);
        ctx.note("Undid the last turn's file changes.", 'success');
      } catch (err) {
        ctx.note((err as Error).message ?? String(err), 'error');
      }
    },
  },
  {
    name: 'rewind',
    description: 'command.rewind.desc',
    run: (_a, ctx) => {
      if (!ctx.snapshot().sessionId) return ctx.note('No active session to rewind.', 'warning');
      if (ctx.snapshot().busy)
        return ctx.note('Wait for the turn to finish, or press Esc to stop it, before /rewind.', 'warning');
      ctx.openRewind();
    },
  },
  {
    name: 'review',
    description: 'command.review.desc',
    run: async (args, ctx) => {
      await ctx.setAgent('review');
      const target = args.trim()
        ? `Review the changes for: ${args.trim()}`
        : 'Review the current uncommitted git diff (`git diff` and `git status`) and report findings by severity.';
      if (ctx.submitPrompt) await ctx.submitPrompt(target);
    },
  },
  {
    name: 'mcp',
    description: 'command.mcp.desc',
    run: async (_a, ctx) => {
      const servers = await ctx.client.mcpStatus().catch(() => []);
      if (servers.length === 0) {
        return ctx.showInfo(
          'MCP Servers',
          'No MCP servers configured.\nAdd one with `samcode mcp add <name> -- <cmd>` or `--url <url>`.',
        );
      }
      const lines = servers.map((s) => {
        const err = s.error ? ` — ${s.error}` : '';
        return `  ${s.name.padEnd(20)} ${s.state.padEnd(12)} ${s.tools} tool(s)${err}`;
      });
      ctx.showInfo('MCP Servers', lines.join('\n'));
    },
  },
  { name: 'doctor', description: 'command.doctor.desc', later: '8.5' },
  { name: 'bug', description: 'command.bug.desc', later: '8.5' },
  { name: 'commit', description: 'command.commit.desc', later: '9.7' },
];
