/**
 * Favourite and recent models for the TUI model picker ([S11] §3), kept in
 * `<state>/model-prefs.json`. A missing or broken file means "none yet".
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ModelRef } from '@samcode-code/core';
import type { ModelPrefs, ModelPrefsStore } from '@samcode-code/tui';
import { z } from 'zod';

const Ref = z.string().regex(/^[^/\s]+\/\S+$/);
const PrefsSchema = z.object({
  favourites: z.array(Ref).default([]),
  recent: z.array(Ref).default([]),
});

export function createModelPrefsStore(stateDir: string): ModelPrefsStore {
  const file = join(stateDir, 'model-prefs.json');
  return {
    async load(): Promise<ModelPrefs> {
      try {
        const p = PrefsSchema.parse(JSON.parse(await readFile(file, 'utf8')));
        return { favourites: p.favourites as ModelRef[], recent: p.recent as ModelRef[] };
      } catch {
        return { favourites: [], recent: [] };
      }
    },
    async save(prefs: ModelPrefs): Promise<void> {
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, `${JSON.stringify(prefs, null, 2)}\n`, 'utf8');
      await rename(tmp, file);
    },
  };
}

/**
 * `/model` saves the choice in the user config. `SAMCODE_MODEL` (often from a `.env` file, which Bun
 * loads) outranks that config, so say so: otherwise the next start silently goes back to it.
 */
export async function saveModel(
  client: { updateConfig(scope: 'user', patch: object): Promise<void> },
  env: Readonly<Record<string, string | undefined>>,
  ref: ModelRef,
): Promise<void> {
  await client.updateConfig('user', { model: ref });
  const forced = env.SAMCODE_MODEL?.trim();
  if (forced && forced !== ref) {
    throw new Error(
      `Saved ${ref}, but SAMCODE_MODEL=${forced} (environment or .env) overrides it on the next start. Remove that variable to keep your choice.`,
    );
  }
}
