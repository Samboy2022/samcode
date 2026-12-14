/** `multi_edit` ([S08] §2): several edits to one file, applied in order in memory; all or nothing. */
import { z } from 'zod';
import { applyEdit, type Matcher, matcherNote } from '../edit/apply.js';
import { diffSummary, unifiedDiff } from '../edit/diff.js';
import { BINARY_EDIT_ERROR, editRender } from '../edit/index.js';
import { decode, encode } from '../edit/text.js';
import { isBinary } from '../read/formats.js';
import { atomicWrite, loadForEdit, recordWritten } from '../shared/file-state.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import { defineTool } from '../types.js';

export const multiEditTool = defineTool({
  name: 'multi_edit',
  description: [
    'Make several edits to one file in one call. Edits apply in order, each to the result of the previous one,',
    'with the same matching rules as edit. If any edit fails, none is applied. Read the file first.',
  ].join(' '),
  input: z.object({
    path: z.string().min(1).describe('File to edit, relative to the project folder.'),
    edits: z
      .array(
        z.object({
          old_string: z.string().describe('The exact text to replace.'),
          new_string: z.string().describe('The text to put in its place.'),
          replace_all: z.boolean().optional().describe('Replace every occurrence. Default false.'),
        }),
      )
      .min(1)
      .describe('Edits in the order to apply them.'),
  }),
  category: 'edit',
  readOnly: false,
  permissionKey: (i) => ({ tool: 'edit', value: i.path }),
  affectedPaths: (i) => [i.path],
  render: (i, r) => editRender(i.path, r),
  async execute(i, ctx) {
    const abs = resolvePath(ctx.cwd, i.path);
    const shown = displayPath(ctx.cwd, abs);
    const loaded = await loadForEdit(ctx, abs, shown);
    if (!loaded.ok) return { output: loaded.error, isError: true };
    if (isBinary(loaded.bytes)) return { output: `${shown} ${BINARY_EDIT_ERROR}`, isError: true };
    const file = decode(loaded.bytes);
    let text = file.text;
    const fallbacks: string[] = [];
    for (const [n, edit] of i.edits.entries()) {
      const res = applyEdit(text, file.eol, edit, shown);
      if (!res.ok) {
        return {
          output: `Edit ${n + 1} of ${i.edits.length} failed, so no edits were made. ${res.error}`,
          isError: true,
        };
      }
      if (res.matcher !== ('exact' satisfies Matcher)) fallbacks.push(`edit ${n + 1}${matcherNote(res.matcher)}`);
      text = res.text;
    }
    const bytes = encode(text, file.bom);
    await atomicWrite(abs, bytes, loaded.mode);
    await recordWritten(ctx, abs, bytes);
    const d = unifiedDiff(shown, file.text, text);
    const notes = fallbacks.length ? ` Note: ${fallbacks.join('; ')}.` : '';
    return {
      output: `Applied ${i.edits.length} edits to ${shown}: ${diffSummary(d)} lines.${notes}`,
      meta: { diff: d.diff, added: d.added, removed: d.removed },
    };
  },
});
