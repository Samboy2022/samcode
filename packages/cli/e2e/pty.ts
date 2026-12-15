/**
 * PTY harness for end-to-end tests ([S15] §2): the real `samcode` (from source) in a pseudo-terminal,
 * its output fed to a headless xterm so tests read the screen as a user sees it.
 */
import { fileURLToPath } from 'node:url';
import { type IPty, spawn } from '@lydell/node-pty';
import xterm from '@xterm/headless';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));

export interface PtySession {
  /** The visible screen, one string per row, right-trimmed. */
  screen(): string;
  /** Everything ever written, ANSI included. */
  raw(): string;
  type(text: string): void;
  /** Wait until the screen contains `text` (or the regex matches). */
  waitFor(text: string | RegExp, timeoutMs?: number): Promise<void>;
  exited(): Promise<number>;
  kill(): void;
  /** The samcode process id (memory measurements). */
  pid(): number;
  /** Resize the terminal, as a user dragging the window would. */
  resize(cols: number, rows: number): void;
}

export function startSamcode(o: {
  cwd: string;
  env: Record<string, string>;
  args?: string[];
  cols?: number;
  rows?: number;
}): PtySession {
  const cols = o.cols ?? 100;
  const rows = o.rows ?? 40;
  const term = new xterm.Terminal({ cols, rows, allowProposedApi: true });
  const p: IPty = spawn('bun', [entry, ...(o.args ?? [])], {
    name: 'xterm-256color',
    cols,
    rows,
    cwd: o.cwd,
    env: { PATH: process.env.PATH ?? '', TERM: 'xterm-256color', COLORFGBG: '15;0', ...o.env },
  });
  let raw = '';
  p.onData((d) => {
    raw += d;
    term.write(d);
    // Answer the terminal queries a real terminal answers (background colour, cursor position).
    if (d.includes('\x1b]11;?')) p.write('\x1b]11;rgb:0000/0000/0000\x07');
    if (d.includes('\x1b[6n')) p.write('\x1b[1;1R');
  });
  const exit = new Promise<number>((resolve) => p.onExit((e) => resolve(e.exitCode)));
  const screen = () => {
    const b = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
    return lines.join('\n');
  };
  return {
    screen,
    raw: () => raw,
    type: (text) => p.write(text),
    async waitFor(text, timeoutMs = 15_000) {
      const end = Date.now() + timeoutMs;
      const hit = () => (typeof text === 'string' ? screen().includes(text) : text.test(screen()));
      while (Date.now() < end) {
        // xterm parses asynchronously; give it a moment.
        await new Promise((r) => setTimeout(r, 50));
        if (hit()) return;
      }
      throw new Error(`Timed out waiting for ${String(text)}. Screen:\n${screen()}`);
    },
    exited: () => exit,
    kill: () => p.kill(),
    pid: () => p.pid,
    resize: (c, r) => {
      term.resize(c, r);
      p.resize(c, r);
    },
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
