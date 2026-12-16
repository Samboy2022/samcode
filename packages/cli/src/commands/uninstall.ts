/**
 * `samcode uninstall [--keep-data]` ([S04] S13.2, Task 8.4).
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { detectInstallMethod, resolvePaths } from '@samcode-code/core';
import type { CliContext } from '../core.js';

export interface UninstallIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

export async function uninstallCommand(
  opts: { keepData?: boolean },
  ctx: CliContext,
  io: UninstallIO,
): Promise<number> {
  const method = detectInstallMethod();
  const paths = resolvePaths({ env: ctx.env, cwd: ctx.cwd });

  if (!opts.keepData) {
    for (const dir of [paths.data, paths.cache, paths.state, paths.config]) {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
        io.out(`Removed ${dir}\n`);
      }
    }
  } else {
    io.out('Kept config and session data (--keep-data).\n');
  }

  if (method === 'npm') {
    io.out('To remove the npm package, run: npm uninstall -g @samcode-code/cli\n');
  } else if (method === 'homebrew') {
    io.out('To remove the Homebrew formula, run: brew uninstall samcode\n');
  } else if (method === 'scoop') {
    io.out('To remove the Scoop app, run: scoop uninstall samcode\n');
  } else {
    const scriptBin = join(paths.config, '..', '..', '.samcode', 'bin');
    io.out(`SamCode uninstall complete. Remove the binary from your PATH (${scriptBin}) if still present.\n`);
  }
  return 0;
}
