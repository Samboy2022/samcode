/**
 * Reading one config file ([S10] §1): JSONC (comments + trailing commas) → `{env:…}`/`{file:…}`
 * substitution → Zod. Every error names the file, the line and what is wrong (S7.3 AC2).
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { findNodeAtLocation, type ParseError, parse, parseTree, printParseErrorCode } from 'jsonc-parser';
import { SamCodeError } from '../util/errors.js';
import { ConfigSchema, KNOWN_CONFIG_KEYS, type SamCodeConfig } from './schema.js';
import { type SubstituteContext, substitute } from './substitute.js';

export interface LoadedConfig {
  config: SamCodeConfig;
  /** File the config came from, if any. */
  path?: string;
  warnings: string[];
}

export function lineOf(text: string, offset: number): number {
  return text.slice(0, offset).split('\n').length;
}

/** Line of the value at `path` in the JSONC text, or undefined when the key is not there. */
function lineOfPath(text: string, path: PropertyKey[]): number | undefined {
  const tree = parseTree(text);
  if (tree === undefined) return undefined;
  // The deepest node that exists: a missing key points at its parent object.
  for (let n = path.length; n >= 0; n--) {
    const segs = path.slice(0, n).filter((p): p is string | number => typeof p !== 'symbol');
    const node = findNodeAtLocation(tree, segs);
    if (node) return lineOf(text, node.offset);
  }
  return undefined;
}

/** Validate a plain object as config; errors are `<source>[:line]: key: message`. */
export function validateConfig(value: unknown, source: string, text?: string): SamCodeConfig {
  const result = ConfigSchema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue?.path.join('.') || '(root)';
  const line = text !== undefined && issue ? lineOfPath(text, issue.path) : undefined;
  throw new SamCodeError(
    'CONFIG_INVALID',
    `${source}${line !== undefined ? `:${line}` : ''}: ${where}: ${issue?.message ?? 'invalid config'}`,
    { hint: 'Fix that value, or run `samcode config edit`. The schema is at https://samcode.dev/schema/config.json.' },
  );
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
      { hint: 'Fix the JSONC syntax in that file.' },
    );
  }
  if (raw !== undefined && (typeof raw !== 'object' || raw === null || Array.isArray(raw))) {
    throw new SamCodeError('CONFIG_INVALID', `${path}:1: a config file must be a JSON object`);
  }
  const { value, warnings } = substitute(raw ?? {}, { ...ctx, baseDir: dirname(path) });
  const config = validateConfig(value, path, text);
  for (const key of Object.keys(config)) {
    if (!KNOWN_CONFIG_KEYS.has(key)) warnings.push(`${path}: unknown key "${key}" (ignored)`);
  }
  return { config, warnings };
}

/** Read and parse one config file; `undefined` when it does not exist. */
export function readConfigFile(path: string, ctx: Omit<SubstituteContext, 'baseDir'> = {}): LoadedConfig | undefined {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new SamCodeError('CONFIG_INVALID', `Cannot read ${path}.`, { cause: err });
  }
  return { ...parseConfig(text, path, ctx), path };
}

/** Load `<configDir>/config.jsonc` (or `config.json`). A missing file is an empty config. */
export function loadUserConfig(configDir: string, ctx: Omit<SubstituteContext, 'baseDir'> = {}): LoadedConfig {
  for (const name of ['config.jsonc', 'config.json']) {
    const loaded = readConfigFile(join(configDir, name), ctx);
    if (loaded) return loaded;
  }
  return { config: {}, warnings: [] };
}
