/**
 * `!command` in the TUI ([S04] S6.4 AC2, [S11] §2 "! shell"): the user's own command, run in the
 * project folder without a model call. It is not a tool call (the user typed it), so it does not ask
 * for permission, but the hard-deny list still applies ([S08] §3.6): `!rm -rf /` is refused.
 */
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { splitCommand } from '../../permission/bash-split.js';
import { hardDenyBash } from '../../permission/hard-deny.js';
import { killTree, stripAnsi } from './process.js';
import { commandEnv, resolveShell, type ShellConfig } from './shell.js';

export interface UserShellOptions {
  cwd: string;
  signal?: AbortSignal;
  shell?: ShellConfig;
  configDir?: string;
  protectedBranches?: readonly string[];
  timeoutMs?: number;
  /** Output kept (the tail), in characters. */
  maxChars?: number;
}

export interface UserShellResult {
  output: string;
  exitCode: number;
  /** Set when the command was not run (hard-denied). */
  refused?: string;
  timedOut?: boolean;
}

export const USER_SHELL_TIMEOUT_MS = 120_000;

export async function runUserShell(command: string, o: UserShellOptions): Promise<UserShellResult> {
  const refused = hardDenyBash(command, splitCommand(command), {
    cwd: o.cwd,
    home: homedir(),
    ...(o.configDir ? { configDir: o.configDir } : {}),
    ...(o.protectedBranches ? { protectedBranches: o.protectedBranches } : {}),
  });
  if (refused) return { output: '', exitCode: 1, refused };
  const shell = resolveShell(o.shell);
  const max = o.maxChars ?? 20_000;
  return new Promise((resolve) => {
    let out = '';
    let timedOut = false;
    const child = spawn(shell.file, shell.args(command), {
      cwd: o.cwd,
      env: commandEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
      ...(shell.verbatim ? { windowsVerbatimArguments: true } : {}),
    });
    const add = (b: Buffer) => {
      out = (out + b.toString('utf8')).slice(-max * 2);
    };
    child.stdout?.on('data', add);
    child.stderr?.on('data', add);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, o.timeoutMs ?? USER_SHELL_TIMEOUT_MS);
    const abort = () => killTree(child);
    o.signal?.addEventListener('abort', abort, { once: true });
    const done = (exitCode: number) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', abort);
      const text = stripAnsi(out).replace(/\n+$/, '');
      resolve({
        output: text.length > max ? `…${text.slice(-max)}` : text,
        exitCode,
        ...(timedOut ? { timedOut } : {}),
      });
    };
    child.on('error', (e) => {
      out += e.message;
      done(127);
    });
    child.on('close', (code, sig) => done(code ?? (sig ? 130 : 1)));
  });
}
