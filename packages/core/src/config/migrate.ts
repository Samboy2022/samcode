/**
 * One-time migration of the prototype's `~/.samcode/config.json` (decision D7). The prototype saved
 * `{ "model:OpenRouter": "<id>", "model:Anthropic": "<id>" }` with unprefixed ids; the model the
 * prototype would have used (OpenRouter when `OPENROUTER_API_KEY` is set, else Anthropic) becomes
 * `"model": "<provider>/<id>"` in the user config, and the old file is renamed to `config.json.bak`.
 */
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { configFileFor, writeConfigEdits } from './edit.js';
import { readConfigFile } from './loader.js';

export interface LegacyMigrationOptions {
  /** Home folder holding `.samcode/config.json`. */
  home: string;
  /** SamCode config folder (`~/.config/samcode`). */
  configDir: string;
  env?: Readonly<Record<string, string | undefined>>;
}

export type LegacyMigrationResult =
  | { migrated: false }
  | { migrated: true; from: string; backup: string; model?: string; to: string };

const PROVIDERS = [
  ['OpenRouter', 'openrouter'],
  ['Anthropic', 'anthropic'],
] as const;

/** Run the migration if the old file exists. Never throws for a broken old file: it is just backed up. */
export function migrateLegacyConfig(o: LegacyMigrationOptions): LegacyMigrationResult {
  const from = join(o.home, '.samcode', 'config.json');
  if (!existsSync(from)) return { migrated: false };
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(from, 'utf8'));
    if (typeof parsed === 'object' && parsed !== null) saved = parsed as Record<string, unknown>;
  } catch {
    // Unreadable prototype file: nothing to carry over.
  }
  const order = o.env?.OPENROUTER_API_KEY ? PROVIDERS : ([...PROVIDERS].reverse() as (typeof PROVIDERS)[number][]);
  let model: string | undefined;
  for (const [legacy, id] of order) {
    const v = saved[`model:${legacy}`];
    if (typeof v === 'string' && v.trim() !== '') {
      model = `${id}/${v.trim()}`;
      break;
    }
  }
  const to = configFileFor('user', { configDir: o.configDir, projectDir: o.home });
  let current: ReturnType<typeof readConfigFile>;
  try {
    current = readConfigFile(to, { env: o.env ?? {} });
  } catch {
    return { migrated: false }; // the new config is broken: try again once it is fixed
  }
  // An explicit model in the new config wins over the old one.
  if (model !== undefined && current?.config.model === undefined) {
    writeConfigEdits(to, [['model', model]]);
  } else {
    model = undefined;
  }
  const backup = `${from}.bak`;
  renameSync(from, backup);
  return { migrated: true, from, backup, to, ...(model ? { model } : {}) };
}
