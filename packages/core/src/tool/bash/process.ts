/** Process-group control for `bash` ([S08] §2.2): SIGTERM the group, SIGKILL after 3 s. */
import { type ChildProcess, spawn } from 'node:child_process';

const WINDOWS = process.platform === 'win32';
export const KILL_GRACE_MS = 3_000;

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

/** Kill the command and everything it started. Windows: `taskkill /T /F` (no graceful step). */
export function killTree(child: ChildProcess, graceMs = KILL_GRACE_MS): void {
  if (child.pid === undefined || !running(child)) return;
  if (WINDOWS) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).on('error', () => {});
    return;
  }
  signalGroup(child, 'SIGTERM');
  // Runs even after the shell exits: grandchildren that ignored SIGTERM still get SIGKILL.
  setTimeout(() => signalGroup(child, 'SIGKILL'), graceMs).unref();
}

/** Synchronous SIGKILL of the group (process exit handlers). */
export function killTreeNow(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (WINDOWS) {
    try {
      child.kill('SIGKILL');
    } catch {
      // gone
    }
    return;
  }
  signalGroup(child, 'SIGKILL');
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching ANSI escape sequences
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

/** Output for the model: no colours or cursor codes; carriage-return progress bars keep their last state. */
export function stripAnsi(s: string): string {
  return s
    .replace(ANSI, '')
    .split('\n')
    .map((line) => {
      const t = line.endsWith('\r') ? line.slice(0, -1) : line;
      const i = t.lastIndexOf('\r');
      return i === -1 ? t : t.slice(i + 1);
    })
    .join('\n');
}
