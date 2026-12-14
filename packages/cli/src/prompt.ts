/**
 * Terminal input for CLI commands (before the TUI exists). Secrets are read with echo off (each
 * character shown as `*`); when stdin is not a terminal, one line is read so keys can be piped:
 * `echo "$KEY" | samcode auth login anthropic`.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface Prompter {
  text(question: string): Promise<string>;
  secret(question: string): Promise<string>;
}

function readLine(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: false });
  process.stderr.write(question);
  return new Promise((resolve) => {
    let done = false;
    const end = (value: string) => {
      if (done) return;
      done = true;
      rl.close();
      resolve(value.trim());
    };
    rl.once('line', end);
    rl.once('close', () => end(''));
  });
}

function readMasked(question: string): Promise<string> {
  const stdin = process.stdin;
  process.stderr.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let value = '';
    const stop = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      process.stderr.write('\n');
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stop();
          resolve(value.trim());
          return;
        }
        if (ch === '\u0003') {
          stop();
          reject(new Error('cancelled'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stderr.write('\b \b');
          }
        } else if (ch >= ' ') {
          value += ch;
          process.stderr.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

export const terminalPrompter: Prompter = {
  text: readLine,
  secret: (q) => (process.stdin.isTTY ? readMasked(q) : readLine(q)),
};

/** Open a URL with the OS handler. Never throws; the URL is printed as well. */
export async function openInBrowser(url: string): Promise<void> {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url.replaceAll('&', '^&')]]
        : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true })
      .on('error', () => {})
      .unref();
  } catch {
    // printed URL is the fallback
  }
}
