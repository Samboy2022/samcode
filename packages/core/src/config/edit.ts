/**
 * Writing config ([S10] §1, S7.3 AC3): which file each scope writes to, and value edits that keep
 * the file's comments and layout (`jsonc-parser` modify). A write that would make the file invalid
 * is refused before anything touches the disk.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { applyEdits, type ModificationOptions, modify } from 'jsonc-parser';
import type { ConfigScope } from '../api/types.js';
import { ensureGitignored, LOCAL_CONFIG } from '../permission/project-rules.js';
import { SamCodeError } from '../util/errors.js';
import { parseConfig } from './loader.js';

export const SCHEMA_URL = 'https://samcode.dev/schema/config.json';

/** Project config files, lowest precedence first ([S10] §1 layers 5 and 4). */
export const PROJECT_CONFIG_FILES = ['samcode.jsonc', join('.samcode', 'config.jsonc')] as const;

/** The file a scope reads and writes: an existing file if there is one, else the canonical name. */
export function configFileFor(scope: ConfigScope, dirs: { configDir: string; projectDir: string }): string {
  if (scope === 'user') {
    const json = join(dirs.configDir, 'config.json');
    const jsonc = join(dirs.configDir, 'config.jsonc');
    return !existsSync(jsonc) && existsSync(json) ? json : jsonc;
  }
  if (scope === 'local') return join(dirs.projectDir, LOCAL_CONFIG);
  const dotted = join(dirs.projectDir, '.samcode', 'config.jsonc');
  const root = join(dirs.projectDir, 'samcode.jsonc');
  return !existsSync(dotted) && existsSync(root) ? root : dotted;
}

const FORMAT: ModificationOptions = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } };

/** Split `a.b.c` into a JSON path; numeric segments index arrays. */
export function keyPath(key: string): (string | number)[] {
  if (!/^[$\w-]+(\.[\w*/@.:-]+)*$/.test(key) || key.split('.').some((s) => s === '')) {
    throw new SamCodeError('CONFIG_INVALID', `"${key}" is not a config key.`, {
      hint: 'Use dotted keys, e.g. ui.diffStyle or permission.edit.',
    });
  }
  return key.split('.').map((s) => (/^\d+$/.test(s) ? Number(s) : s));
}

/**
 * Apply edits to a config file in one write, keeping comments: each `[key, value]` sets a dotted key,
 * `value === undefined` removes it. Creates the file (with `$schema`) when missing; the `local` scope
 * also adds the file to `.gitignore`. Refused (nothing written) when the result would be invalid.
 */
export function writeConfigEdits(
  file: string,
  edits: readonly (readonly [key: string, value: unknown])[],
  opts: { scope?: ConfigScope; projectDir?: string } = {},
): void {
  const existed = existsSync(file);
  let text = existed ? readFileSync(file, 'utf8') : `{\n  "$schema": "${SCHEMA_URL}"\n}\n`;
  for (const [key, value] of edits) text = applyEdits(text, modify(text, keyPath(key), value, FORMAT));
  try {
    parseConfig(text, file);
  } catch (err) {
    if (!(err instanceof SamCodeError)) throw err;
    // The line refers to the file as it would have been; say so, and that nothing changed.
    throw new SamCodeError('CONFIG_INVALID', `Not saved: ${err.message}`, { hint: 'The file was left as it was.' });
  }
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
  if (!existed && opts.scope === 'local' && opts.projectDir) ensureGitignored(opts.projectDir);
}

/** Parse a CLI value: JSON when it parses (`true`, `3`, `["a"]`, `{"x":1}`), else the plain string. */
export function parseCliValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
