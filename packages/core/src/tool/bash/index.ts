/**
 * `bash` ([S08] §2.2, [S04] S4.4): the user's shell, non-interactive env, output streamed to
 * `tool.output` (ANSI kept) and returned ANSI-stripped (dispatch truncates it and saves the full log),
 * persistent `cd`, timeout and interrupt kill the process group, background mode.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { ToolOptions } from '../shared/options.js';
import { defineTool, type ToolResult } from '../types.js';
import { backgroundJobs, setShellCwd, shellCwd } from './background.js';
import { killTree, stripAnsi } from './process.js';
import { commandEnv, resolveShell } from './shell.js';

export { killTree } from './process.js';

export const DEFAULT_TIMEOUT_MS = 120_000;
export const MAX_TIMEOUT_MS = 600_000;
/** Kept in memory per command: first and last 2.5 MB (the model sees at most 30k chars anyway). */
const HALF_CAPTURE = 2.5 * 1024 * 1024;

const WINDOWS = process.platform === 'win32';

class Capture {
  head = '';
  tail = '';
  dropped = 0;
  add(text: string): void {
    if (this.head.length < HALF_CAPTURE) {
      const room = HALF_CAPTURE - this.head.length;
      this.head += text.slice(0, room);
      text = text.slice(room);
    }
    if (text === '') return;
    this.tail += text;
    if (this.tail.length > HALF_CAPTURE) {
      this.dropped += this.tail.length - HALF_CAPTURE;
      this.tail = this.tail.slice(-HALF_CAPTURE);
    }
  }
  text(): string {
    return this.dropped
      ? `${this.head}\n… [${this.dropped} characters dropped] …\n${this.tail}`
      : this.head + this.tail;
  }
}

const sameDir = (a: string, b: string) => {
  try {
    if (a === b) return true;
    const ra = realpathSync.native(a);
    const rb = realpathSync.native(b);
    return WINDOWS ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
  } catch {
    return false;
  }
};

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

export function createBashTool(options: ToolOptions = {}) {
  const shell = () => resolveShell(options.shell, options.env ?? process.env);
  // PWD = the folder we start in, so the shell's `pwd` keeps symlinked paths as given.
  const env = (cwd: string) => ({ ...commandEnv(options.env ?? process.env), PWD: cwd });

  return defineTool({
    name: 'bash',
    description: [
      "Run a shell command (the user's shell) and return its output and exit code.",
      '`cd` persists between calls; environment variables do not. There is no input: commands that wait for',
      `a prompt fail, so pass flags like --yes. Timeout: 2 minutes by default, at most ${MAX_TIMEOUT_MS / 60_000}.`,
      'Long output is cut to its start and end. For servers and watchers set background: true, then use',
      'bash_output to read their output and bash_kill to stop them. Prefer read/grep/glob/edit over cat/grep/find/sed.',
    ].join(' '),
    input: z.object({
      command: z.string().min(1).describe('The command to run.'),
      description: z.string().optional().describe('A few words on what the command does, shown to the user.'),
      timeout_ms: z
        .number()
        .int()
        .positive()
        .max(MAX_TIMEOUT_MS)
        .optional()
        .describe(`Milliseconds before the command is killed. Default ${DEFAULT_TIMEOUT_MS}.`),
      background: z.boolean().optional().describe('Run without waiting (servers, watchers). Returns an id.'),
    }),
    category: 'execute',
    readOnly: false,
    permissionKey: (i) => ({ tool: 'bash', value: i.command }),
    render: (i, r) => {
      const code = r?.meta?.exitCode;
      return {
        keyArg: i.description ? `${i.command} — ${i.description}` : i.command,
        ...(r ? { summary: typeof code === 'number' ? `exit ${code}` : r.isError ? 'failed' : 'started' } : {}),
      };
    },
    async execute(i, ctx): Promise<ToolResult> {
      if (ctx.signal.aborted) return { output: 'Cancelled by the user.', isError: true };
      const sh = shell();
      let cwd = shellCwd(ctx.session, ctx.cwd);
      let note = '';
      if (!isDir(cwd)) {
        note = `(The previous working folder ${cwd} no longer exists; ran in the project folder.)\n`;
        cwd = ctx.cwd;
        setShellCwd(ctx.session, cwd);
      }

      if (i.background) {
        const child = spawn(sh.file, sh.args(i.command), {
          cwd,
          env: env(cwd),
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: !WINDOWS,
          windowsHide: true,
          ...(sh.verbatim ? { windowsVerbatimArguments: true } : {}),
        });
        const failed = await new Promise<Error | undefined>((resolve) => {
          child.once('spawn', () => resolve(undefined));
          child.once('error', resolve);
        });
        if (failed) return { output: `Could not start the command: ${failed.message}`, isError: true };
        const job = backgroundJobs(ctx.session).add(i.command, child);
        return {
          output: `${note}Started ${job.id} (pid ${child.pid}) in the background: ${i.command}\nUse bash_output with id "${job.id}" to read its output, and bash_kill to stop it.`,
          meta: { id: job.id },
        };
      }

      const dir = join(tmpdir(), 'samcode');
      mkdirSync(dir, { recursive: true });
      const cwdFile = join(dir, `cwd-${randomBytes(6).toString('hex')}`);
      const timeoutMs = i.timeout_ms ?? DEFAULT_TIMEOUT_MS;
      return new Promise((done) => {
        const child = spawn(sh.file, sh.args(sh.wrap(i.command, cwdFile)), {
          cwd,
          env: env(cwd),
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: !WINDOWS,
          windowsHide: true,
          ...(sh.verbatim ? { windowsVerbatimArguments: true } : {}),
        });
        const out = new Capture();
        let stopped: 'timeout' | 'interrupt' | undefined;
        const onData = (b: Buffer) => {
          const text = b.toString('utf8');
          out.add(text);
          ctx.onOutput(text);
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        const onAbort = () => {
          stopped = 'interrupt';
          killTree(child);
        };
        ctx.signal.addEventListener('abort', onAbort, { once: true });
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
          done({ output: `${note}Could not run the command: ${err.message}`, isError: true });
        });
        child.on('close', (code, signal) => {
          cleanup();
          let ended = '';
          try {
            const now = readFileSync(cwdFile, 'utf8').trim();
            if (now && isDir(now)) setShellCwd(ctx.session, sameDir(now, ctx.cwd) ? ctx.cwd : now);
            rmSync(cwdFile, { force: true });
          } catch {
            // the command exited before the wrapper could save the folder (e.g. `exit 1`)
          }
          const shellNow = shellCwd(ctx.session, ctx.cwd);
          if (shellNow !== ctx.cwd) ended = `\n(working folder: ${shellNow})`;
          const exitCode = code ?? (signal ? 128 : -1);
          const tail =
            stopped === 'timeout'
              ? `\n(timed out after ${timeoutMs} ms; the command and its child processes were killed)`
              : stopped === 'interrupt'
                ? '\n(interrupted by the user; the command was killed)'
                : exitCode !== 0
                  ? `\n(exit code ${exitCode})`
                  : '';
          const body = stripAnsi(out.text()).replace(/\n+$/, '');
          done({
            output: `${note}${body || '(no output)'}${tail}${ended}`,
            isError: exitCode !== 0 || stopped !== undefined,
            meta: { exitCode },
          });
        });
      });
    },
  });
}
