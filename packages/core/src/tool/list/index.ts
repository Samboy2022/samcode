/** `list` ([S08] §2): a folder tree, max 500 entries, `.gitignore` + config `ignore` aware. */
import { stat } from 'node:fs/promises';
import { z } from 'zod';
import type { ToolOptions } from '../shared/options.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import { DEFAULT_IGNORE, walk } from '../shared/walk.js';
import { defineTool } from '../types.js';

export const MAX_LIST_ENTRIES = 500;

export function createListTool(options: ToolOptions = {}) {
  return defineTool({
    name: 'list',
    description: `List a folder as a tree (folders end with "/"). Skips files ignored by .gitignore and the ignore setting (node_modules, vendor, .git by default). At most ${MAX_LIST_ENTRIES} entries; list a subfolder to see more.`,
    input: z.object({
      path: z
        .string()
        .optional()
        .describe('Folder to list, relative to the project folder. Default: the project folder.'),
      ignore: z.array(z.string()).optional().describe('Extra glob patterns to skip, e.g. ["**/*.test.ts"].'),
    }),
    category: 'read',
    readOnly: true,
    permissionKey: (i) => ({ tool: 'read', value: i.path ?? '.' }),
    render: (i, r) => ({
      keyArg: i.path ?? '.',
      ...(r && !r.isError ? { summary: `${r.output.split('\n').length} entries` } : {}),
    }),
    async execute(i, ctx) {
      const root = resolvePath(ctx.cwd, i.path);
      try {
        if (!(await stat(root)).isDirectory())
          return { output: `${displayPath(ctx.cwd, root)} is a file, not a folder. Use read.`, isError: true };
      } catch {
        return { output: `Folder not found: ${displayPath(ctx.cwd, root)}.`, isError: true };
      }
      const lines: string[] = [];
      let more = false;
      for await (const e of walk(root, {
        ignore: [...(options.ignore ?? DEFAULT_IGNORE), ...(i.ignore ?? [])],
        signal: ctx.signal,
        limit: MAX_LIST_ENTRIES + 1,
      })) {
        if (lines.length === MAX_LIST_ENTRIES) {
          more = true;
          break;
        }
        const name = e.path.slice(e.path.lastIndexOf('/') + 1);
        lines.push(`${'  '.repeat(e.depth)}${name}${e.dir ? '/' : ''}`);
      }
      if (lines.length === 0)
        return { output: `${displayPath(ctx.cwd, root)}/ is empty (or everything in it is ignored).` };
      const head = `${displayPath(ctx.cwd, root)}/`;
      const tail = more
        ? `\n(Stopped at ${MAX_LIST_ENTRIES} entries. List a subfolder or use glob to narrow it down.)`
        : '';
      return { output: `${head}\n${lines.map((l) => `  ${l}`).join('\n')}${tail}` };
    },
  });
}
