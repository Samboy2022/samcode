/**
 * Tool output truncation ([S07] §1.1 step 6): over 30,000 chars or 2,000 lines, keep the first
 * 40 % and last 40 % of the limit, write the full output to `<tmp>/samcode/<callId>.txt` and tell
 * the model where it is.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const MAX_CHARS = 30_000;
export const MAX_LINES = 2_000;

export interface Truncated {
  output: string;
  truncatedPath?: string;
}

export function truncateOutput(output: string, callId: string, dir: string = join(tmpdir(), 'samcode')): Truncated {
  let lines = output.split('\n');
  if (output.length <= MAX_CHARS && lines.length <= MAX_LINES) return { output };
  mkdirSync(dir, { recursive: true });
  const truncatedPath = join(dir, `${callId.replace(/[^\w-]/g, '_')}.txt`);
  writeFileSync(truncatedPath, output, { mode: 0o600 });
  let head: string;
  let tail: string;
  if (lines.length > MAX_LINES) {
    const keep = Math.floor(MAX_LINES * 0.4);
    head = lines.slice(0, keep).join('\n');
    tail = lines.slice(-keep).join('\n');
  } else {
    head = output;
    tail = '';
  }
  const keepChars = Math.floor(MAX_CHARS * 0.4);
  if (head.length + tail.length > MAX_CHARS) {
    const joined = tail === '' ? head : `${head}\n${tail}`;
    head = joined.slice(0, keepChars);
    tail = joined.slice(-keepChars);
  }
  lines = output.split('\n');
  const note = `\n\n[… output truncated: ${lines.length} lines / ${output.length} characters in total. Full output: ${truncatedPath} …]\n\n`;
  return { output: `${head}${note}${tail}`, truncatedPath };
}
