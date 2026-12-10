/**
 * Redacting JSON-lines logger ([S05] §9). Writes to `<logs>/samcode-YYYY-MM-DD.log` (UTC date).
 * Never use `console.log` in library code; use this. Secrets are removed before anything touches disk.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { redact, redactString } from './redact.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds `bindings` to every line (e.g. `{ sessionId }`). */
  child(bindings: LogFields): Logger;
}

export interface LoggerOptions {
  /** Directory for log files (normally `resolvePaths().logs`). */
  dir: string;
  /** Lowest level written. Default `info`; `--debug` sets `debug`. */
  level?: LogLevel;
  /** Clock, injectable for tests. */
  now?: () => Date;
  bindings?: LogFields;
}

export function logFileName(date: Date): string {
  return `samcode-${date.toISOString().slice(0, 10)}.log`;
}

export function createLogger(options: LoggerOptions): Logger {
  const { dir, level = 'info', now = () => new Date(), bindings = {} } = options;
  const threshold = LEVEL_ORDER[level];
  let dirReady = false;

  const write = (lvl: LogLevel, msg: string, fields?: LogFields): void => {
    if (LEVEL_ORDER[lvl] < threshold) return;
    const at = now();
    const line = JSON.stringify({
      time: at.toISOString(),
      level: lvl,
      msg: redactString(msg),
      ...(redact({ ...bindings, ...fields }) as LogFields),
    });
    try {
      if (!dirReady) {
        mkdirSync(dir, { recursive: true });
        dirReady = true;
      }
      appendFileSync(join(dir, logFileName(at)), `${line}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Logging must never crash the app (read-only home, full disk…).
    }
  };

  return {
    debug: (msg, fields) => write('debug', msg, fields),
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
    child: (more) => createLogger({ dir, level, now, bindings: { ...bindings, ...more } }),
  };
}
