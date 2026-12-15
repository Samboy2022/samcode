/**
 * `samcode mcp add|list|remove` ([S12] §1.2, [S04] S11.1 AC4).
 */
import type { McpServerConfig } from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';
import { findProjectRoot } from '../session-core.js';

interface McpIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

export async function mcpAdd(
  name: string,
  command: string[],
  opts: { url?: string; scope?: 'user' | 'project' },
  ctx: CliContext,
  io: McpIO,
): Promise<number> {
  const projectDir = findProjectRoot(ctx.cwd);
  const { configService } = loadCliCore({ ...ctx, cwd: projectDir });
  let entry: McpServerConfig;
  if (opts.url) {
    entry = { type: 'remote', url: opts.url, enabled: true };
  } else if (command.length > 0) {
    entry = { type: 'local', command, enabled: true };
  } else {
    io.err('error: pass either `--url <url>` or `-- <command...>`.\n');
    return 1;
  }
  configService.update(opts.scope ?? 'user', { [`mcp.${name}`]: entry });
  io.out(`Added MCP server "${name}" (${entry.type}) to ${opts.scope ?? 'user'} config.\n`);
  return 0;
}

export async function mcpList(opts: { json?: boolean }, ctx: CliContext, io: McpIO): Promise<number> {
  const projectDir = findProjectRoot(ctx.cwd);
  const { config } = loadCliCore({ ...ctx, cwd: projectDir });
  const entries = Object.entries(config.mcp ?? {});
  if (opts.json) {
    io.out(`${JSON.stringify(config.mcp ?? {}, null, 2)}\n`);
    return 0;
  }
  if (entries.length === 0) {
    io.out('No MCP servers configured.\n');
    return 0;
  }
  for (const [name, cfg] of entries) {
    const enabled = cfg.enabled === false ? 'disabled' : 'enabled';
    const target = cfg.type === 'local' ? (cfg.command ?? []).join(' ') : (cfg.url ?? '');
    io.out(`${name}  [${cfg.type}, ${enabled}]  ${target}\n`);
  }
  return 0;
}

export async function mcpRemove(
  name: string,
  opts: { scope?: 'user' | 'project' },
  ctx: CliContext,
  io: McpIO,
): Promise<number> {
  const projectDir = findProjectRoot(ctx.cwd);
  const { configService } = loadCliCore({ ...ctx, cwd: projectDir });
  configService.update(opts.scope ?? 'user', { [`mcp.${name}`]: undefined });
  io.out(`Removed MCP server "${name}" from ${opts.scope ?? 'user'} config.\n`);
  return 0;
}
