/**
 * `samcode upgrade [--channel stable|beta|nightly]` ([S06] §7, [S16] T8, Task 8.4 / S13.2).
 */
import { checkForUpdate, detectInstallMethod, type UpdateChannel } from '@samcode-code/core';
import type { CliContext } from '../core.js';
import { loadCliCore } from '../core.js';
import { versionString } from '../version.js';

export interface UpgradeIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

export async function upgradeCommand(
  opts: { channel?: UpdateChannel },
  ctx: CliContext,
  io: UpgradeIO,
): Promise<number> {
  const currentVersion = versionString().split(' ')[0] ?? '0.0.0';
  const channel: UpdateChannel = opts.channel ?? 'stable';
  const method = detectInstallMethod();
  const { paths } = loadCliCore(ctx, { strict: false });
  const check = await checkForUpdate({
    currentVersion,
    stateDir: paths.state,
    channel,
    fetch: ctx.fetch,
    maxAgeMs: 0,
  });

  if (!check) {
    io.err('Unable to check for updates (network unavailable or no releases published yet).\n');
    return 1;
  }

  if (!check.updateAvailable) {
    io.out(`SamCode ${currentVersion} is already up to date (${channel} channel).\n`);
    return 0;
  }

  io.out(`Update available: ${currentVersion} → ${check.latestVersion} (${channel}, installed via ${method}).\n`);
  switch (method) {
    case 'npm':
      io.out(`Run: npm install -g @samcode-code/cli@${channel === 'stable' ? 'latest' : channel}\n`);
      break;
    case 'homebrew':
      io.out('Run: brew upgrade samcode\n');
      break;
    case 'scoop':
      io.out('Run: scoop update samcode\n');
      break;
    default:
      io.out(
        process.platform === 'win32'
          ? 'Run: irm https://samcode.dev/install.ps1 | iex\n'
          : 'Run: curl -fsSL https://samcode.dev/install | bash\n',
      );
      break;
  }
  return 0;
}
