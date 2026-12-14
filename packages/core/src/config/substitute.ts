/**
 * `{env:NAME}` and `{file:path}` substitution in config values ([S09] §2.1, [S10] §2).
 * Shared with `ConfigService` (Task 4.1).
 *
 * - `{env:NAME}` → the variable's value; unset → empty string + a warning.
 * - `{file:path}` → the file's contents without the trailing newline; `~/` is the home folder and
 *   relative paths are relative to the config file's folder. Unreadable → empty string + a warning.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';

export interface SubstituteContext {
  env?: Readonly<Record<string, string | undefined>>;
  /** Folder of the config file, for relative `{file:…}` paths. */
  baseDir: string;
  home?: string;
  readFile?: (path: string) => string;
}

export interface SubstituteResult<T> {
  value: T;
  /** Human-readable problems (never contain the substituted values). */
  warnings: string[];
}

const PATTERN = /\{(env|file):([^}]+)\}/g;

function resolveFilePath(raw: string, ctx: SubstituteContext): string {
  const home = ctx.home ?? homedir();
  if (raw === '~') return home;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return resolve(home, raw.slice(2));
  return isAbsolute(raw) ? raw : resolve(ctx.baseDir, raw);
}

export function substituteString(text: string, ctx: SubstituteContext, warnings: string[]): string {
  const env = ctx.env ?? process.env;
  const read = ctx.readFile ?? ((p: string) => readFileSync(p, 'utf8'));
  return text.replace(PATTERN, (_match, kind: string, arg: string) => {
    const name = arg.trim();
    if (kind === 'env') {
      const value = env[name];
      if (value === undefined) warnings.push(`Environment variable ${name} is not set ({env:${name}}).`);
      return value ?? '';
    }
    const path = resolveFilePath(name, ctx);
    try {
      return read(path).replace(/\r?\n$/, '');
    } catch {
      warnings.push(`Cannot read file ${path} ({file:${name}}).`);
      return '';
    }
  });
}

/** Substitute in every string inside `value` (objects and arrays are walked; keys are left alone). */
export function substitute<T>(value: T, ctx: SubstituteContext): SubstituteResult<T> {
  const warnings: string[] = [];
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return substituteString(v, ctx, warnings);
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, inner]) => [k, walk(inner)]));
    }
    return v;
  };
  return { value: walk(value) as T, warnings };
}
