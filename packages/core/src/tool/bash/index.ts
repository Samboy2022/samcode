/** `bash` (temporary Phase 2 port of the prototype's `run_command`; full version in Phase 3, [S08] §2.2). */
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { defineTool } from '../types.js';

const DEFAULT_TIMEOUT_MS = 120_000;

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
      const child = spawn(i.command, {
        cwd: ctx.cwd,
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        signal: ctx.signal,
      });
      let out = '';
      const onData = (b: Buffer) => {
        const text = b.toString('utf8');
        out += text;
        ctx.onOutput(text);
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      const timer = setTimeout(() => child.kill('SIGTERM'), i.timeout_ms ?? DEFAULT_TIMEOUT_MS);
      child.on('error', (err) => {
        clearTimeout(timer);
        done({ output: `${out}\nError: ${err.message}`.trim(), isError: true });
      });
      child.on('close', (code, sig) => {
        clearTimeout(timer);
        const tail = sig ? `\n(killed by ${sig})` : code !== 0 ? `\n(exit code ${code})` : '';
        done({ output: `${out}${tail}`.trim() || '(no output)', isError: code !== 0, meta: { exitCode: code ?? -1 } });
      });
    });
  },
});
