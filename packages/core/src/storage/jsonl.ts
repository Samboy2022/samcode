/**
 * Append-only JSON-lines files ([S13] §1). One JSON value per line, written with a single
 * `write()` each so a crash can only lose (or cut) the last line; `sync()` fsyncs, called once per
 * step. Reading ignores a cut last line with a warning; any other bad line is skipped with a warning.
 */
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

export class JsonlWriter {
  #fd: number | undefined;

  constructor(readonly path: string) {}

  /** Append one record as a line. Opens the file (and its folder) on first use. */
  append(record: unknown): void {
    if (this.#fd === undefined) {
      mkdirSync(dirname(this.path), { recursive: true });
      this.#fd = openSync(this.path, 'a', 0o600);
    }
    writeSync(this.#fd, `${JSON.stringify(record)}\n`);
  }

  /** Flush to disk (fsync). */
  sync(): void {
    if (this.#fd !== undefined) fsyncSync(this.#fd);
  }

  close(): void {
    if (this.#fd === undefined) return;
    fsyncSync(this.#fd);
    closeSync(this.#fd);
    this.#fd = undefined;
  }
}

export interface JsonlReadResult {
  records: unknown[];
  warnings: string[];
}

export function readJsonl(path: string): JsonlReadResult {
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n');
  const endsClean = text.endsWith('\n') || text === '';
  if (lines[lines.length - 1] === '') lines.pop();
  const records: unknown[] = [];
  const warnings: string[] = [];
  lines.forEach((line, i) => {
    if (line.trim() === '') return;
    try {
      records.push(JSON.parse(line));
    } catch {
      const last = i === lines.length - 1;
      warnings.push(
        last && !endsClean
          ? `${path}: ignored an incomplete last line (the previous run probably stopped while writing).`
          : `${path}:${i + 1}: skipped a line that is not valid JSON.`,
      );
    }
  });
  return { records, warnings };
}
