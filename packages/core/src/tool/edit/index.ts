/** `edit` (temporary Phase 2 port of the prototype's `edit_file`; full algorithm in Phase 3, [S08] §2.1). */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { defineTool } from '../types.js';

export const editTool = defineTool({
  name: 'edit',
  description:
    'Replace old_string with new_string in a file. old_string must appear exactly once. An empty old_string creates (or overwrites) the file with new_string.',
  input: z.object({ path: z.string().min(1), old_string: z.string(), new_string: z.string() }),
  category: 'edit',
  readOnly: false,
  permissionKey: (i) => ({ tool: 'edit', value: i.path }),
  affectedPaths: (i) => [i.path],
  async execute(i, ctx) {
    const file = resolve(ctx.cwd, i.path);
    try {
      if (i.old_string === '') {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, i.new_string, { signal: ctx.signal });
        return { output: `Wrote ${i.path}.` };
      }
      const before = await readFile(file, 'utf8');
      const count = before.split(i.old_string).length - 1;
      if (count !== 1) {
        return { output: `Error: old_string found ${count} times; it must be found exactly once.`, isError: true };
      }
      await writeFile(
        file,
        before.replace(i.old_string, () => i.new_string),
        { signal: ctx.signal },
      );
      return { output: `Edited ${i.path}.` };
    } catch (err) {
      return { output: `Error: ${(err as Error).message}`, isError: true };
    }
  },
});
