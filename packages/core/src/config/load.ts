/**
 * Read-only config loading for Phase 2 (Task 2.3). Only the **user** layer is read
 * (`<config>/config.jsonc`): project config could point a provider's `baseURL` at another host and
 * receive your key, so it waits for folder trust ([S16] §3) and `ConfigService` (Task 4.1).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type ParseError, parse, printParseErrorCode } from 'jsonc-parser';
import { SamCodeError } from '../util/errors.js';
import { ConfigSchema, type SamCodeConfig } from './schema.js';
import { type SubstituteContext, substitute } from './substitute.js';

export interface LoadedConfig {
  config: SamCodeConfig;
  /** File the config came from, if any. */
  path?: string;
  warnings: string[];
}

function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

/** Parse + substitute + validate one JSONC config text. Throws `CONFIG_INVALID` with file and line. */
export function parseConfig(
  text: string,
  path: string,
  ctx: Omit<SubstituteContext, 'baseDir'> = {},
): { config: SamCodeConfig; warnings: string[] } {
  const errors: ParseError[] = [];
  const raw: unknown = parse(text, errors, { allowTrailingComma: true, disallowComments: false });
  const first = errors[0];
  if (first !== undefined) {
    throw new SamCodeError(
      'CONFIG_INVALID',
      `${path}:${lineOf(text, first.offset)}: ${printParseErrorCode(first.error)}`,
    );
  }
  const { value, warnings } = substitute(raw ?? {}, { ...ctx, baseDir: dirname(path) });
  const result = ConfigSchema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.join('.') || '(root)';
    throw new SamCodeError('CONFIG_INVALID', `${path}: ${where}: ${issue?.message ?? 'invalid config'}`);
  }
  return { config: result.data, warnings };
}

/** Load `<configDir>/config.jsonc` (or `config.json`). A missing file is an empty config. */
export function loadUserConfig(configDir: string, ctx: Omit<SubstituteContext, 'baseDir'> = {}): LoadedConfig {
  for (const name of ['config.jsonc', 'config.json']) {
    const path = join(configDir, name);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw new SamCodeError('CONFIG_INVALID', `Cannot read ${path}.`, { cause: err });
    }
    return { ...parseConfig(text, path, ctx), path };
  }
  return { config: {}, warnings: [] };
}
