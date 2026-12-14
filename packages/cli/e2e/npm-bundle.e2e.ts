/**
 * The Node npm bundle (`dist/npm`, built by `bun run build`) starts and runs a mock turn under the
 * local `node` (Task 2.10: it once crashed at startup on a UMD-only dependency). Skipped when the
 * bundle has not been built.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const bin = fileURLToPath(new URL('../../../dist/npm/bin/samcode.js', import.meta.url));

describe.skipIf(!existsSync(bin))('npm bundle on Node', () => {
  it('--version and a mock `run` work', () => {
    const version = spawnSync('node', [bin, '--version'], { encoding: 'utf8' });
    expect(version.status, version.stderr).toBe(0);
    expect(version.stdout).toMatch(/\(.+, node \d+\.\d+\.\d+\)\n$/);

    const root = mkdtempSync(join(tmpdir(), 'samcode-npm-'));
    const project = join(root, 'p');
    mkdirSync(project);
    writeFileSync(
      join(root, 's.json'),
      JSON.stringify([{ tool: 'edit', input: { path: 'a.txt', old_string: '', new_string: 'ok' } }, 'done']),
    );
    const r = spawnSync('node', [bin, 'run', 'go', '-m', 'openai/gpt-5', '--permission-default', 'allow'], {
      cwd: project,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH ?? '',
        HOME: root,
        SAMCODE_CONFIG_DIR: join(root, 'c'),
        SAMCODE_DATA_DIR: join(root, 'd'),
        SAMCODE_TEST_MODEL: `mock:${join(root, 's.json')}`,
      },
    });
    expect(r.stderr).toBe('');
    expect(r).toMatchObject({ status: 0, stdout: 'done\n' });
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe('ok');
  });
});
