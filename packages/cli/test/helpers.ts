import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import type { CliContext } from '../src/core.js';
import { main, type ProgramHooks } from '../src/program.js';

/** A temp SamCode home: config dir + data dir, no network unless `fetch` is given. */
export function tempHome(env: Record<string, string> = {}): { ctx: CliContext; configDir: string; dataDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'samcode-cli-'));
  const configDir = join(root, 'config');
  const dataDir = join(root, 'data');
  const offline = (async () => {
    throw new TypeError('fetch failed (offline test)');
  }) as unknown as typeof fetch;
  return {
    configDir,
    dataDir,
    ctx: { env: { SAMCODE_CONFIG_DIR: configDir, SAMCODE_DATA_DIR: dataDir, ...env }, cwd: root, fetch: offline },
  };
}

export async function runCli(ctx: CliContext | undefined, ...argv: string[]) {
  let out = '';
  let err = '';
  const launchTui = vi.fn<ProgramHooks['launchTui']>(async () => {});
  const hooks: ProgramHooks = ctx ? { launchTui, context: ctx } : { launchTui };
  const code = await main(argv, { out: (t) => (out += t), err: (t) => (err += t) }, hooks);
  return { code, out, err, launchTui };
}
