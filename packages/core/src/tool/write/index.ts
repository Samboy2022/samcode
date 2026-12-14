/** `write` ([S08] §2): create or overwrite a file; overwriting needs a read of the current version. */
import { readFile, stat } from 'node:fs/promises';
import { z } from 'zod';
import { diffSummary, unifiedDiff } from '../edit/diff.js';
import { editRender } from '../edit/index.js';
import { decode } from '../edit/text.js';
import { atomicWrite, loadForEdit, recordWritten } from '../shared/file-state.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import { defineTool } from '../types.js';

export const writeTool = defineTool({
  name: 'write',
  description: [
    'Create a file, or replace all of its content. Missing parent folders are created.',
    'To overwrite an existing file you must read it first. Prefer edit for changes to part of a file.',
  ].join(' '),
  input: z.object({
    path: z.string().min(1).describe('File to write, relative to the project folder.'),
    content: z.string().describe('The complete new content of the file.'),
  }),
  category: 'edit',
  readOnly: false,
  permissionKey: (i) => ({ tool: 'edit', value: i.path }),
  affectedPaths: (i) => [i.path],
  render: (i, r) => editRender(i.path, r),
  async preview(i, ctx) {
    const abs = resolvePath(ctx.cwd, i.path);
    const before = await readFile(abs, 'utf8').catch(() => '');
    return unifiedDiff(displayPath(ctx.cwd, abs), decode(Buffer.from(before)).text, i.content).diff;
  },
  async execute(i, ctx) {
    const abs = resolvePath(ctx.cwd, i.path);
    const shown = displayPath(ctx.cwd, abs);
    const exists = await stat(abs).then(
      () => true,
      () => false,
    );
    const bytes = Buffer.from(i.content, 'utf8');
    if (!exists) {
      await atomicWrite(abs, bytes);
      await recordWritten(ctx, abs, bytes);
      const d = unifiedDiff(shown, '', i.content);
      return {
        output: `Created ${shown} (${d.added} ${d.added === 1 ? 'line' : 'lines'}).`,
        meta: { diff: d.diff, added: d.added, removed: 0 },
      };
    }
    const loaded = await loadForEdit(ctx, abs, shown);
    if (!loaded.ok) return { output: loaded.error, isError: true };
    await atomicWrite(abs, bytes, loaded.mode);
    await recordWritten(ctx, abs, bytes);
    const d = unifiedDiff(shown, decode(loaded.bytes).text, i.content);
    return {
      output: `Overwrote ${shown}: ${diffSummary(d)} lines.`,
      meta: { diff: d.diff, added: d.added, removed: d.removed },
    };
  },
});
