import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SecretBackend } from '@samcode-code/core';
import { vi } from 'vitest';
import type { CliContext } from '../src/core.js';
import { main, type ProgramHooks } from '../src/program.js';

/** In-memory secret store, so tests never touch the real keychain. */
export function memoryBackend(): SecretBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    kind: 'keychain',
    data,
    get: async (a) => data.get(a),
    set: async (a, s) => {
      data.set(a, s);
    },
    delete: async (a) => data.delete(a),
  };
}

/** A temp SamCode home: config dir + data dir, memory keychain, no network unless `fetch` is given. */
export function tempHome(env: Record<string, string> = {}): {
  ctx: CliContext;
  configDir: string;
  dataDir: string;
  secrets: ReturnType<typeof memoryBackend>;
} {
  const secrets = memoryBackend();
  const root = mkdtempSync(join(tmpdir(), 'samcode-cli-'));
  const configDir = join(root, 'config');
  const dataDir = join(root, 'data');
  const offline = (async () => {
    throw new TypeError('fetch failed (offline test)');
  }) as unknown as typeof fetch;
  return {
    configDir,
    dataDir,
    secrets,
    ctx: {
      env: { SAMCODE_CONFIG_DIR: configDir, SAMCODE_DATA_DIR: dataDir, ...env },
      cwd: root,
      fetch: offline,
      secretBackend: async () => secrets,
    },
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
