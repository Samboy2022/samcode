/**
 * CI smoke test (Task 2.10): the real `samcode` binary (from source) runs a headless turn against a
 * mock model script. No network, no keys; temp config/data dirs.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));

function samcode(cwd: string, env: Record<string, string>, ...args: string[]) {
  return spawnSync('bun', [entry, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', HOME: cwd, ...env },
    timeout: 60_000,
  });
}

describe('samcode run (smoke, mock model)', () => {
  it('creates hello.ts, runs it, reports JSON, exit 0', () => {
    const root = mkdtempSync(join(tmpdir(), 'samcode-e2e-'));
    const project = join(root, 'project');
    mkdirSync(project);
    const script = join(root, 'script.json');
    writeFileSync(
      script,
      JSON.stringify([
        {
          tool: 'write',
          input: { path: 'hello.ts', content: "console.log('hello from samcode')\n" },
        },
        { tool: 'bash', input: { command: 'bun hello.ts' } },
        'Created hello.ts; it prints "hello from samcode".',
      ]),
    );
    const env = {
      SAMCODE_CONFIG_DIR: join(root, 'config'),
      SAMCODE_DATA_DIR: join(root, 'data'),
      SAMCODE_TEST_MODEL: `mock:${script}`,
    };
    const r = samcode(
      project,
      env,
      'run',
      'create hello.ts and run it',
      '-m',
      'anthropic/claude-sonnet-5-5',
      '--permission-default',
      'allow',
      '--json',
    );
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const report = JSON.parse(r.stdout);
    expect(report).toMatchObject({
      exitReason: 'done',
      filesChanged: ['hello.ts'],
      result: 'Created hello.ts; it prints "hello from samcode".',
    });
    expect(readFileSync(join(project, 'hello.ts'), 'utf8')).toBe("console.log('hello from samcode')\n");

    const sessions = join(root, 'data', 'projects');
    expect(existsSync(sessions)).toBe(true);

    const text = samcode(project, env, 'run', 'again', '-m', 'anthropic/claude-sonnet-5-5');
    // permission default deny: the write is refused, so the run exits 2 ([S14] §1)
    expect(text.status).toBe(2);
    expect(text.stderr).toContain('an action was denied (exit 2)');
  });

  it('a missing model is a clean error with exit 1', () => {
    const root = mkdtempSync(join(tmpdir(), 'samcode-e2e-'));
    const r = samcode(root, { SAMCODE_CONFIG_DIR: join(root, 'c'), SAMCODE_DATA_DIR: join(root, 'd') }, 'run', 'hi');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^error: No model is set\./);
  });
});
