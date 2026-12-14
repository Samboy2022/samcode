/** `read` (temporary Phase 2 port of the prototype's `read_file`; full version in Phase 3, [S08] §2). */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { defineTool } from '../types.js';

export const readTool = defineTool({
  name: 'read',
  description: 'Read a text file. `path` is relative to the project folder.',
  input: z.object({ path: z.string().min(1) }),
  category: 'read',
  readOnly: true,
  permissionKey: (i) => ({ tool: 'read', value: i.path }),
  affectedPaths: () => [],
  async execute(i, ctx) {
    try {
      return { output: await readFile(resolve(ctx.cwd, i.path), { encoding: 'utf8', signal: ctx.signal }) };
    } catch (err) {
      return { output: `Error: ${(err as Error).message}`, isError: true };
    }
  },
});
