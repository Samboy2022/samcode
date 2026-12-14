import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const probe = fileURLToPath(new URL('./fixtures/startup-probe.ts', import.meta.url));

function loadedSdks(...argv: string[]): string[] {
  const r = spawnSync('bun', [probe, ...argv], { encoding: 'utf8', timeout: 30_000 });
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as string[];
}

describe('startup path ([SAG] rule 6, Phase 2 exit gate)', () => {
  it('`samcode --version` and `--help` load no AI SDK or provider package', () => {
    expect(loadedSdks('--version')).toEqual([]);
    expect(loadedSdks('--help')).toEqual([]);
  });

  it('the probe does see the SDK when it is loaded (control)', () => {
    expect(loadedSdks('--control', '--version').length).toBeGreaterThan(0);
  });
});
