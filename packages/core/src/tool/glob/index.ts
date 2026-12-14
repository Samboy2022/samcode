/** `glob` ([S08] §2): files matching a pattern, newest first, max 200; ignore-aware. */
import { stat } from 'node:fs/promises';
import picomatch from 'picomatch';
import { z } from 'zod';
import type { ToolOptions } from '../shared/options.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import { DEFAULT_IGNORE, walk } from '../shared/walk.js';
import { defineTool } from '../types.js';

export const MAX_GLOB_RESULTS = 200;

export function createGlobTool(options: ToolOptions = {}) {
  return defineTool({
    name: 'glob',
    description: `Find files by name pattern, e.g. "**/*.ts" or "src/**/user*.php". Returns paths relative to the project folder, most recently modified first, at most ${MAX_GLOB_RESULTS}. Respects .gitignore and the ignore setting.`,
    input: z.object({
      pattern: z.string().min(1).describe('Glob pattern, matched against paths relative to `path`.'),
      path: z.string().optional().describe('Folder to search in. Default: the project folder.'),
    }),
    category: 'read',
    readOnly: true,
    permissionKey: (i) => ({ tool: 'read', value: i.path ?? '.' }),
    render: (i, r) => ({
      keyArg: i.pattern,
      ...(r && !r.isError
        ? { summary: `${r.output.startsWith('No files') ? 0 : r.output.split('\n').length} files` }
        : {}),
    }),
    async execute(i, ctx) {
      const root = resolvePath(ctx.cwd, i.path);
      // A bare name like "*.ts" matches at any depth, as users expect.
      const pattern = i.pattern.includes('/') ? i.pattern : `**/${i.pattern}`;
      const isMatch = picomatch(pattern, { dot: true });
      const found: { path: string; mtime: number }[] = [];
      for await (const e of walk(root, { ignore: options.ignore ?? DEFAULT_IGNORE, signal: ctx.signal })) {
        if (e.dir || !isMatch(e.path)) continue;
        try {
          found.push({ path: displayPath(ctx.cwd, e.absolute), mtime: (await stat(e.absolute)).mtimeMs });
        } catch {
          // vanished while walking
        }
      }
      if (found.length === 0) return { output: `No files match ${i.pattern}.` };
      found.sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : 1));
      const shown = found.slice(0, MAX_GLOB_RESULTS).map((f) => f.path);
      const more =
        found.length > MAX_GLOB_RESULTS
          ? `\n(${found.length} files match; showing the ${MAX_GLOB_RESULTS} most recently modified. Use a narrower pattern.)`
          : '';
      return { output: `${shown.join('\n')}${more}` };
    },
  });
}
