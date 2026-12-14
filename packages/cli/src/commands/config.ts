/**
 * `samcode config get|set|edit|path [--scope user|project|local]` ([S11] §5, [S04] S7.3 AC3).
 *
 * - `get [key]` prints the merged value (or, with `--scope`, the value in that scope's file). Secrets
 *   (`apiKey`, header and env values) are masked ([SAG] rule 7).
 * - `set <key> <value>` writes one dotted key; the value is JSON when it parses, else a string.
 *   Comments in the file are kept, invalid values are refused, managed keys are locked.
 * - `edit` opens the scope's file in `$VISUAL`/`$EDITOR` and validates it afterwards.
 * - `path` prints the scope's file; without `--scope`, every config file and whether it exists.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  type ConfigScope,
  getPath,
  parseCliValue,
  REDACTED,
  readConfigFile,
  redactString,
  SamCodeError,
  writeConfigEdits,
} from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';

export interface ConfigCommandOptions {
  scope?: ConfigScope;
}

type IO = { out: (t: string) => void; err: (t: string) => void };

/** Keys whose values are credentials, and objects whose every value may be one. */
const SECRET_FIELDS = new Set(['apiKey']);
const SECRET_MAPS = new Set(['headers', 'env']);

/** A copy of `value` with credentials masked, for printing. */
export function maskConfigSecrets(value: unknown, key = ''): unknown {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map((v) => maskConfigSecrets(v));
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    // Every value of a `headers`/`env` map, and `apiKey` anywhere, is a credential.
    const secret = typeof v === 'string' && (SECRET_FIELDS.has(k) || SECRET_MAPS.has(key));
    out[k] = secret ? REDACTED : maskConfigSecrets(v, k);
  }
  return out;
}

function print(value: unknown): string {
  return typeof value === 'string' ? `${value}\n` : `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * `config get`: the key's last segment decides masking, so `provider.x.apiKey` prints as redacted
 * just like the whole `provider` block.
 */
export async function configGet(
  key: string | undefined,
  opts: ConfigCommandOptions,
  ctx: CliContext,
  io: IO,
): Promise<number> {
  const { configService } = loadCliCore(ctx);
  let source: unknown = configService.get();
  if (opts.scope) {
    const file = configService.fileFor(opts.scope);
    source = readConfigFile(file, { env: ctx.env })?.config ?? {};
  }
  const value = key === undefined ? source : getPath(source, key);
  if (value === undefined) {
    io.err(`${key} is not set${opts.scope ? ` in the ${opts.scope} config` : ''}.\n`);
    return 1;
  }
  const last = key?.split('.').at(-1) ?? '';
  const parent = key?.split('.').at(-2) ?? '';
  const masked =
    (SECRET_FIELDS.has(last) && typeof value === 'string') || (SECRET_MAPS.has(parent) && typeof value === 'string')
      ? REDACTED
      : maskConfigSecrets(value, last);
  io.out(print(masked));
  return 0;
}

export async function configSet(
  key: string,
  raw: string,
  opts: ConfigCommandOptions,
  ctx: CliContext,
  io: IO,
): Promise<number> {
  const { configService } = loadCliCore(ctx);
  const scope = opts.scope ?? 'user';
  configService.set(scope, key, parseCliValue(raw));
  io.out(`Set ${key} in ${configService.fileFor(scope)}\n`);
  return 0;
}

export async function configPath(opts: ConfigCommandOptions, ctx: CliContext, io: IO): Promise<number> {
  const { configService } = loadCliCore(ctx);
  if (opts.scope) {
    io.out(`${configService.fileFor(opts.scope)}\n`);
    return 0;
  }
  const seen = new Set<string>();
  for (const { layer, file } of configService.files()) {
    if (seen.has(file)) continue;
    seen.add(file);
    io.out(`${layer.padEnd(12)} ${file}${existsSync(file) ? '' : '  (not found)'}\n`);
  }
  return 0;
}

/** `$VISUAL`, then `$EDITOR`, then a platform default. */
export function editorCommand(env: Readonly<Record<string, string | undefined>>, platform = process.platform): string {
  return env.VISUAL?.trim() || env.EDITOR?.trim() || (platform === 'win32' ? 'notepad' : 'vi');
}

function spawnEditor(env: Readonly<Record<string, string | undefined>>): (file: string) => Promise<number> {
  return (file) =>
    new Promise((resolve, reject) => {
      // The editor setting may carry flags ("code --wait"), so it runs through the shell.
      const child = spawn(`${editorCommand(env)} "${file.replace(/"/g, '\\"')}"`, {
        shell: true,
        stdio: 'inherit',
      });
      child.on('error', reject);
      child.on('exit', (code) => resolve(code ?? 1));
    });
}

export async function configEdit(opts: ConfigCommandOptions, ctx: CliContext, io: IO): Promise<number> {
  const { configService } = loadCliCore(ctx);
  const scope = opts.scope ?? 'user';
  const file = configService.fileFor(scope);
  if (!existsSync(file)) {
    writeConfigEdits(file, [], {
      scope,
      ...(configService.projectDir ? { projectDir: configService.projectDir } : {}),
    });
  }
  const code = await (ctx.openEditor ?? spawnEditor(ctx.env))(file);
  if (code !== 0) {
    io.err(`The editor exited with code ${code}.\n`);
    return 1;
  }
  try {
    readConfigFile(file, { env: ctx.env });
  } catch (err) {
    if (err instanceof SamCodeError) {
      io.err(`error: ${err.message}\n${err.hint}\n`);
      return 1;
    }
    throw err;
  }
  io.out(`${file} is valid.\n`);
  return 0;
}
