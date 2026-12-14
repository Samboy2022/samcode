import { describe, expect, it } from 'vitest';
import { runUserShell } from '../../../src/tool/bash/user-shell.js';
import { tempProject } from '../../fixtures.js';

const posix = process.platform !== 'win32';

describe('runUserShell (`!command` in the TUI)', () => {
  it.runIf(posix)('runs in the project folder and returns output and exit code', async () => {
    const p = tempProject();
    p.write('hello.txt', 'hi');
    const r = await runUserShell('ls; echo oops >&2; exit 3', { cwd: p.dir });
    expect(r.exitCode).toBe(3);
    expect(r.output).toContain('hello.txt');
    expect(r.output).toContain('oops');
  });

  it('refuses hard-denied commands without running them', async () => {
    const p = tempProject();
    const r = await runUserShell('rm -rf /', { cwd: p.dir });
    expect(r.refused).toMatch(/hard-deny/);
    expect(r.exitCode).toBe(1);
  });

  it.runIf(posix)('stops on abort and on timeout', async () => {
    const p = tempProject();
    const ac = new AbortController();
    const t0 = Date.now();
    const pending = runUserShell('sleep 5', { cwd: p.dir, signal: ac.signal });
    setTimeout(() => ac.abort(), 50);
    await pending;
    expect(Date.now() - t0).toBeLessThan(3000);
    const timed = await runUserShell('sleep 5', { cwd: p.dir, timeoutMs: 100 });
    expect(timed.timedOut).toBe(true);
  });

  it.runIf(posix)('keeps the tail of long output', async () => {
    const p = tempProject();
    const r = await runUserShell('for i in $(seq 1 3000); do echo line-$i; done', { cwd: p.dir, maxChars: 200 });
    expect(r.output.startsWith('…')).toBe(true);
    expect(r.output).toContain('line-3000');
    expect(r.output.length).toBeLessThanOrEqual(201);
  });
});
