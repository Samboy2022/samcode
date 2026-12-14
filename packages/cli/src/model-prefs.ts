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
