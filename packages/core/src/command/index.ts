/**
 * Custom slash commands ([S12] §3, [S04] S10.3, [S16] §3):
 * - Discovers `~/.config/samcode/commands/**\/*.md` (user) and `.samcode/commands/**\/*.md` (project).
 * - Subfolders map to `ns:name` (e.g. `laravel/migration.md` → `laravel:migration`).
 * - Expands `$ARGUMENTS`, `$1..$9`, `` !`cmd` `` (gated by `PermissionEngine.check()`, always
 *   confirming when untrusted), and preserves `@file` mentions for `MentionResolver`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { z } from 'zod';
import type { CommandInfo, ModelRef, PermissionAnswer } from '../api/types.js';
import type { PermissionEngine } from '../permission/engine.js';
import type { SessionPermissionMode } from '../session/session.js';
import { commandEnv, resolveShell } from '../tool/bash/shell.js';
import { parseFrontMatter } from '../util/frontmatter.js';
import { newId } from '../util/id.js';

export const CustomCommandFrontMatterSchema = z
  .object({
    description: z.string().default(''),
    agent: z.string().optional(),
    model: z.string().optional(),
    'argument-hint': z.string().optional(),
  })
  .passthrough();

export interface CustomCommandDef {
  name: string;
  description: string;
  source: 'user' | 'project';
  filePath: string;
  template: string;
  agent?: string;
  model?: ModelRef;
  argumentHint?: string;
}

function walkMarkdown(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  const visit = (dir: string) => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) visit(full);
      else if (e.isFile() && e.name.endsWith('.md')) files.push(full);
    }
  };
  visit(root);
  return files;
}

/** Convert a relative path like `laravel/migration.md` into `laravel:migration`. */
export function commandNameFromPath(root: string, filePath: string): string {
  const rel = relative(root, filePath).split(sep).join('/');
  return rel.replace(/\.md$/i, '').split('/').join(':');
}

/** Load custom slash commands from user (`~/.config/samcode/commands`) and project (`.samcode/commands`). */
export function loadCustomCommands(opts: { projectDir: string; configDir?: string }): {
  commands: CustomCommandDef[];
  warnings: string[];
} {
  const byName = new Map<string, CustomCommandDef>();
  const warnings: string[] = [];

  const scan = (root: string, source: 'user' | 'project') => {
    for (const full of walkMarkdown(root)) {
      try {
        const md = readFileSync(full, 'utf8');
        const { data, body } = parseFrontMatter(md);
        const parsed = CustomCommandFrontMatterSchema.safeParse(data);
        if (!parsed.success) {
          warnings.push(`${full}: invalid command front-matter.`);
          continue;
        }
        const fm = parsed.data;
        const name = commandNameFromPath(root, full);
        byName.set(name, {
          name,
          description: fm.description || `Custom command (${source})`,
          source,
          filePath: full,
          template: body.trim(),
          ...(fm.agent ? { agent: fm.agent } : {}),
          ...(fm.model ? { model: fm.model as ModelRef } : {}),
          ...(fm['argument-hint'] ? { argumentHint: fm['argument-hint'] } : {}),
        });
      } catch (err) {
        warnings.push(`${full}: ${(err as Error).message ?? String(err)}`);
      }
    }
  };

  if (opts.configDir) scan(join(opts.configDir, 'commands'), 'user');
  scan(join(opts.projectDir, '.samcode', 'commands'), 'project');
  return { commands: [...byName.values()], warnings };
}

/** Split arguments respecting single/double quotes for `$1..$9` expansion. */
export function splitCommandArgs(raw: string): string[] {
  const args: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (let m = re.exec(raw); m !== null; m = re.exec(raw)) {
    args.push(m[1] ?? m[2] ?? m[3] ?? '');
  }
  return args;
}

export interface ExpandCommandOptions {
  cwd: string;
  sessionId: string;
  mode: SessionPermissionMode;
  trusted: boolean;
  permissions: PermissionEngine;
  askPermission?: (req: {
    requestId: string;
    callId: string;
    tool: string;
    input: unknown;
    suggestedPattern?: string;
  }) => Promise<PermissionAnswer>;
}

export interface ExpandedCommand {
  prompt: string;
  agent?: string;
  model?: ModelRef;
  executedCommands: { command: string; output: string; denied?: boolean }[];
}

/**
 * Expand `$ARGUMENTS`, `$1..$9`, and `` !`cmd` `` inside a custom command template ([S12] §3).
 * Every `` !`cmd` `` goes through `PermissionEngine.check()`; in untrusted folders, project
 * commands always require confirmation ([S16] §3).
 */
export async function expandCustomCommand(
  cmd: CustomCommandDef,
  rawArgs: string,
  opts: ExpandCommandOptions,
): Promise<ExpandedCommand> {
  const trimmedArgs = rawArgs.trim();
  const positional = splitCommandArgs(trimmedArgs);

  let text = cmd.template.replace(/\$ARGUMENTS\b/g, trimmedArgs);
  for (let i = 1; i <= 9; i++) {
    const val = positional[i - 1] ?? '';
    text = text.replace(new RegExp(`\\$${i}\\b`, 'g'), val);
  }

  const executedCommands: ExpandedCommand['executedCommands'] = [];
  const shellRe = /!`([^`]+)`/g;
  const matches = [...text.matchAll(shellRe)];

  for (const m of matches) {
    const fullMatch = m[0];
    const shellCmd = (m[1] ?? '').trim();
    if (!shellCmd) continue;

    const decision = await opts.permissions.check({
      sessionId: opts.sessionId,
      tool: 'bash',
      subject: { tool: 'bash', value: shellCmd },
      input: { command: shellCmd },
      mode: opts.mode,
      cwd: opts.cwd,
    });

    // In untrusted folders, project commands with `!cmd` ALWAYS require confirmation ([S16] §3).
    const mustConfirm = cmd.source === 'project' && !opts.trusted;
    let allowed = false;
    let denyReason = '';

    if (decision.decision === 'deny') {
      denyReason = decision.reason ?? `Denied: ${shellCmd}`;
    } else if (decision.decision === 'allow' && !mustConfirm) {
      allowed = true;
    } else if (!opts.askPermission) {
      denyReason = mustConfirm
        ? `Blocked !\`${shellCmd}\` in untrusted folder (confirmation required).`
        : `Permission required for !\`${shellCmd}\`.`;
    } else {
      const answer = await opts.askPermission({
        requestId: newId('req'),
        callId: newId('call'),
        tool: 'bash',
        input: { command: shellCmd },
        ...(decision.decision === 'ask' && decision.suggestedPattern
          ? { suggestedPattern: decision.suggestedPattern }
          : {}),
      });
      if (answer.answer !== 'deny') allowed = true;
      else denyReason = answer.feedback ?? `Denied: ${shellCmd}`;
    }

    if (!allowed) {
      executedCommands.push({ command: shellCmd, output: denyReason, denied: true });
      text = text.replace(fullMatch, `[command denied: ${denyReason}]`);
      continue;
    }

    const shell = resolveShell();
    const res = spawnSync(shell.file, shell.args(shellCmd), {
      cwd: opts.cwd,
      env: commandEnv(),
      encoding: 'utf8',
      timeout: 30_000,
    });
    const output = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim();
    executedCommands.push({ command: shellCmd, output });
    text = text.replace(fullMatch, output);
  }

  return {
    prompt: text,
    ...(cmd.agent ? { agent: cmd.agent } : {}),
    ...(cmd.model ? { model: cmd.model } : {}),
    executedCommands,
  };
}

export function toCommandInfo(cmd: CustomCommandDef): CommandInfo {
  return {
    name: cmd.name,
    description: `${cmd.description}${cmd.argumentHint ? ` (${cmd.argumentHint})` : ''}`,
    source: cmd.source,
  };
}
