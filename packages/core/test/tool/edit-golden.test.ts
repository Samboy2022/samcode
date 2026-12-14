/**
 * Edit golden tests ([S15] §3): `test/golden/edit/*.json` = file content × edits → content after, or
 * the exact error text. One edit runs through `edit`; several through `multi_edit`.
 * `UPDATE_GOLDEN=1` records `"__RECORD__"` values (review the diff before committing).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editTool } from '../../src/tool/edit/index.js';
import { multiEditTool } from '../../src/tool/multi_edit/index.js';
import { readTool } from '../../src/tool/read/index.js';
import { toolEnv } from './ctx.js';

const dir = join(import.meta.dirname, '../golden/edit');

interface GoldenCase {
  description: string;
  before: string;
  edits: { old_string: string; new_string: string; replace_all?: boolean }[];
  after?: string;
  error?: string;
}

describe('edit golden tests', () => {
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    it(file, async () => {
      const path = join(dir, file);
      const c = JSON.parse(readFileSync(path, 'utf8')) as GoldenCase;
      const env = toolEnv();
      writeFileSync(env.project.path('file.txt'), c.before, 'utf8');
      await readTool.execute({ path: 'file.txt' }, env.ctx);
      const [only] = c.edits;
      const r =
        c.edits.length === 1 && only
          ? await editTool.execute({ path: 'file.txt', ...only }, env.ctx)
          : await multiEditTool.execute({ path: 'file.txt', edits: c.edits }, env.ctx);
      const content = readFileSync(env.project.path('file.txt'), 'utf8');
      if (process.env.UPDATE_GOLDEN && (c.error === '__RECORD__' || c.after === '__RECORD__')) {
        writeFileSync(
          path,
          `${JSON.stringify({ ...c, ...(r.isError ? { error: r.output } : { after: content }) }, null, 2)}\n`,
        );
        return;
      }
      if (c.error !== undefined) {
        expect(r).toMatchObject({ isError: true, output: c.error });
        expect(content).toBe(c.before);
      } else {
        expect(r.isError, r.output).toBeFalsy();
        expect(content).toBe(c.after);
      }
    });
  }
});
