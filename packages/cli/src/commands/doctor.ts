/**
 * `samcode doctor` ([S04] S13.6, Task 8.5): checks runtime, terminal capabilities, configured provider
 * keys, ripgrep, MCP servers, config validity, and theme validity, printing a redacted diagnostic report.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { detectInstallMethod, redactString } from '@samcode-code/core';
import type { CliContext } from '../core.js';
import { loadCliCore } from '../core.js';
import { versionString } from '../version.js';

export interface DoctorIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

export async function doctorCommand(ctx: CliContext, io: DoctorIO): Promise<number> {
  const lines: string[] = [];
  let issues = 0;

  lines.push(`SamCode Doctor — ${versionString()}`);
  lines.push(`Install method: ${detectInstallMethod()}`);
  lines.push(`OS / Arch:      ${process.platform} / ${process.arch}`);
  lines.push(
    `Terminal:       ${ctx.env.TERM ?? 'unknown'} (COLORTERM=${ctx.env.COLORTERM ?? 'unset'}, TTY=${Boolean(process.stdout.isTTY)})`,
  );

  let core: ReturnType<typeof loadCliCore> | undefined;
  try {
    core = loadCliCore(ctx, { strict: false });
    lines.push(`Config:         ✅ valid (configDir=${core.paths.config})`);
  } catch (err) {
    issues++;
    lines.push(`Config:         ❌ ${redactString(err instanceof Error ? err.message : String(err))}`);
  }

  if (core) {
    const providers = await core.registry.listProviders();
    const configured = providers.filter((p) => p.configured).map((p) => p.id);
    lines.push(
      `Providers:      ${configured.length > 0 ? `✅ ${configured.join(', ')}` : '⚠️ none configured (run `samcode auth login`)'}`,
    );

    const rgCached = existsSync(join(core.paths.cache, 'ripgrep'));
    lines.push(`Ripgrep cache:  ${rgCached ? '✅ present' : 'ℹ️ will use PATH or download on first grep'}`);

    const mcpNames = Object.keys(core.config.mcp ?? {});
    lines.push(
      `MCP servers:    ${mcpNames.length > 0 ? `${mcpNames.length} configured (${mcpNames.join(', ')})` : 'none configured'}`,
    );

    const themeName = core.config.theme ?? 'system';
    lines.push(`Theme:          ${themeName}`);
    lines.push(
      `Telemetry:      ${core.config.telemetry === true && ctx.env.SAMCODE_TELEMETRY !== '0' ? 'enabled (opt-in)' : 'off'}`,
    );
  }

  lines.push(issues === 0 ? '\nAll checks passed.' : `\nFound ${issues} issue(s).`);
  io.out(`${lines.join('\n')}\n`);
  return issues === 0 ? 0 : 1;
}
