/**
 * Commands that show information ([S11] §4): `/help` (also `?` on an empty input), `/keys`,
 * `/cost` (session / today / month), `/status`, `/permissions`, and `/think`.
 */
import type { UsageTotals } from '@samcode-code/core';
import { formatTokens, formatUsd } from '../components/StatusBar.js';
import { t } from '../i18n/en.js';
import {
  type CommandContext,
  type CostReport,
  commandLines,
  EFFORTS,
  type ReasoningEffort,
  type SlashCommand,
} from './registry.js';

/** [S03] §7 keybindings, as the shell handles them. */
export const KEYS: readonly (readonly [string, string])[] = [
  ['enter', 'send'],
  ['shift+enter · alt+enter · \\ enter', 'new line'],
  ['↑ ↓ (empty input)', 'earlier prompts'],
  ['ctrl+r', 'search earlier prompts'],
  ['ctrl+g', 'edit the prompt in $EDITOR'],
  ['/', 'commands'],
  ['@', 'attach a file or image'],
  ['! …', 'run a shell command yourself'],
  ['? (empty input)', 'help'],
  ['esc', 'stop the running turn · close a menu'],
  ['esc esc', 'clear the input'],
  ['ctrl+o', 'choose a model'],
  ['ctrl+e', 'expand the last tool output'],
  ['ctrl+t', 'show or hide the todo list'],
  ['ctrl+d (empty input)', 'quit'],
  ['ctrl+c twice', 'quit'],
];

export function keysText(): string {
  const width = Math.max(...KEYS.map(([k]) => k.length)) + 3;
  return KEYS.map(([k, what]) => `  ${k.padEnd(width)}${what}`).join('\n');
}

export function showHelp(ctx: CommandContext, commands: readonly SlashCommand[]): void {
  ctx.showInfo(t('command.help.title'), [...commandLines(commands), '', t('keys.title'), keysText()].join('\n'));
}

export function think(args: string, ctx: CommandContext): void {
  const effort = args.toLowerCase() as ReasoningEffort;
  if (!args) ctx.note(t('think.current', { effort: ctx.snapshot().reasoning ?? t('think.default') }), 'info');
  else if (!EFFORTS.includes(effort)) ctx.note(t('think.usage', { value: args }), 'error');
  else {
    ctx.setReasoning(effort);
    ctx.note(t('think.set', { effort }), 'success');
  }
}

const money = (totals: { costUsd: number }) => `$${formatUsd(totals.costUsd)}`;

function totalsRow(label: string, u: UsageTotals, width: number): string {
  const unpriced = u.unpriced.length ? `  (${t('cost.unpriced', { models: u.unpriced.join(', ') })})` : '';
  return `  ${label.padEnd(width)}${money(u).padStart(10)}   ${formatTokens(u.input).padStart(7)} in   ${formatTokens(
    u.output,
  ).padStart(7)} out${unpriced}`;
}

/** `/cost` text: session, today and month, then this month per model ([S11] §3 "breakdown tables"). */
export function costText(r: CostReport): string {
  const width = 12;
  const models = Object.entries(r.byModel).sort(([, a], [, b]) => b.costUsd - a.costUsd);
  const mw = Math.max(width, ...models.map(([m]) => m.length + 2));
  return [
    totalsRow(t('cost.session'), r.session, width),
    totalsRow(t('cost.today'), r.today, width),
    totalsRow(t('cost.month'), r.month, width),
    ...(models.length ? ['', t('cost.byModel'), ...models.map(([m, u]) => totalsRow(m, u, mw))] : []),
  ].join('\n');
}

export async function showCost(_args: string, ctx: CommandContext): Promise<void> {
  const snap = ctx.snapshot();
  if (ctx.host?.costReport) {
    return ctx.showInfo(t('cost.title'), costText(await ctx.host.costReport(snap.sessionId)));
  }
  const c = snap.cost;
  ctx.showInfo(t('cost.title'), c ? totalsRow(t('cost.session'), { ...c, unpriced: [] }, 12) : t('cost.none'));
}

function pairs(rows: (readonly [string, string | undefined])[]): string {
  const shown = rows.filter((r): r is readonly [string, string] => r[1] !== undefined);
  const width = Math.max(...shown.map(([k]) => k.length)) + 3;
  return shown.map(([k, v]) => `  ${k.padEnd(width)}${v}`).join('\n');
}

/** `/status` ([S11] §4): version, model, provider login, context, rules, MCP, permission mode. */
export async function showStatus(_args: string, ctx: CommandContext): Promise<void> {
  const s = ctx.snapshot();
  const providers = await ctx.client.listProviders().catch(() => []);
  const mcp = await Promise.resolve()
    .then(() => ctx.client.mcpStatus())
    .catch(() => undefined);
  const loggedIn = providers.filter((p) => p.configured).map((p) => p.name);
  const context = s.context
    ? `${formatTokens(s.context.used)} / ${formatTokens(s.context.window)} (${Math.round(
        (100 * s.context.used) / s.context.window,
      )}%)`
    : undefined;
  const rules = ctx.host?.rulesSummary?.();
  const rulesValue = rules
    ? rules.files.length === 0
      ? 'none'
      : [
          `${rules.files.length} file(s), ~${formatTokens(rules.tokens)} tokens${rules.untrusted ? ' (untrusted)' : ''}${rules.truncated ? ' [TRUNCATED]' : ''}`,
          ...rules.files.map((f) => `${' '.repeat(20)}${f}`),
          ...(rules.warning ? [`${' '.repeat(20)}⚠ ${rules.warning}`] : []),
        ].join('\n')
    : t('status.rulesLater');
  ctx.showInfo(
    t('status.title'),
    pairs([
      ['version', ctx.host?.version],
      ['folder', s.cwd],
      ['session', s.sessionId ?? t('status.noSession')],
      ['model', s.model ?? t('status.modelNone')],
      ['agent', s.agent],
      ['reasoning', s.reasoning ?? t('think.default')],
      ['permission mode', s.mode],
      ['providers', loggedIn.length ? loggedIn.join(', ') : t('status.noProviders')],
      ['context', context],
      ['cost', s.cost ? money(s.cost) : undefined],
      ['config files', ctx.host?.configFiles?.length ? ctx.host.configFiles.join(`\n${' '.repeat(20)}`) : undefined],
      ['rules (AGENTS.md)', rulesValue],
      [
        'MCP servers',
        mcp ? mcp.map((m) => `${m.name} ${m.state}`).join(', ') || t('status.none') : t('status.mcpLater'),
      ],
    ]),
  );
}

/** `/permissions` ([S11] §4): the mode and the configured rules; editing comes with /settings. */
export async function showPermissions(_args: string, ctx: CommandContext): Promise<void> {
  const s = ctx.snapshot();
  const config = await ctx.client.getConfig().catch(() => ({}) as Record<string, unknown>);
  const permission = (config.permission ?? {}) as Record<string, unknown>;
  const lines: string[] = [];
  for (const [tool, rule] of Object.entries(permission)) {
    if (tool === 'mode' || tool === 'protectedBranches') continue;
    if (typeof rule === 'string') lines.push(`  ${tool.padEnd(14)}${rule}`);
    else if (Array.isArray(rule)) lines.push(`  ${tool.padEnd(14)}${rule.join(', ')}`);
    else if (rule && typeof rule === 'object') {
      lines.push(`  ${tool}`);
      for (const [pattern, action] of Object.entries(rule)) lines.push(`    ${pattern.padEnd(28)}${String(action)}`);
    }
  }
  ctx.showInfo(
    t('permissions.title'),
    [
      t('permissions.mode', { mode: s.mode }),
      '',
      t('permissions.rules'),
      ...(lines.length ? lines : [`  ${t('permissions.noRules')}`]),
      '',
      t('permissions.hint'),
    ].join('\n'),
  );
}
