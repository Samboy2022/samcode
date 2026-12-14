/** `bash` (temporary Phase 2 port of the prototype's `run_command`; full version in Phase 3, [S08] §2.2). */
import { type ChildProcess, spawn } from 'node:child_process';
import { z } from 'zod';
import { defineTool } from '../types.js';

const DEFAULT_TIMEOUT_MS = 120_000;
const WINDOWS = process.platform === 'win32';

/** Kill the command and everything it started (process group on POSIX, `taskkill /T` on Windows). */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  try {
    if (WINDOWS) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => {});
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

export const bashTool = defineTool({
  name: 'bash',
  description: 'Run a shell command in the project folder and return its output and exit code.',
  input: z.object({
    command: z.string().min(1),
    timeout_ms: z.number().int().positive().max(600_000).optional(),
    description: z.string().optional(),
  }),
  category: 'execute',
  readOnly: false,
  permissionKey: (i) => ({ tool: 'bash', value: i.command }),
  execute(i, ctx) {
    return new Promise((done) => {
      if (ctx.signal.aborted) return done({ output: 'Cancelled by the user.', isError: true });
      // Own process group (POSIX), so an interrupt or timeout kills grandchildren too.
      const child = spawn(i.command, {
        cwd: ctx.cwd,
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: !WINDOWS,
      });
      let out = '';
      let stopped: 'timeout' | 'interrupt' | undefined;
      const onData = (b: Buffer) => {
        const text = b.toString('utf8');
        out += text;
        ctx.onOutput(text);
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      const onAbort = () => {
        stopped = 'interrupt';
        killTree(child);
      };
      ctx.signal.addEventListener('abort', onAbort, { once: true });
      const timeoutMs = i.timeout_ms ?? DEFAULT_TIMEOUT_MS;
      const timer = setTimeout(() => {
        stopped = 'timeout';
        killTree(child);
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        ctx.signal.removeEventListener('abort', onAbort);
      };
      child.on('error', (err) => {
        cleanup();
        done({ output: `${out}\nError: ${err.message}`.trim(), isError: true });
      });
      child.on('close', (code) => {
        cleanup();
        const tail =
          stopped === 'timeout'
            ? `\n(timed out after ${timeoutMs} ms; the command was killed)`
            : stopped === 'interrupt'
              ? '\n(interrupted by the user; the command was killed)'
              : code !== 0
                ? `\n(exit code ${code})`
                : '';
        done({
          output: `${out}${tail}`.trim() || '(no output)',
          isError: code !== 0 || stopped !== undefined,
          meta: { exitCode: code ?? -1 },
        });
      });
    });
  },
});
