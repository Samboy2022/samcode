/** `multi_edit` ([S08] §2): several edits to one file, applied in order in memory; all or nothing. */
import { z } from 'zod';
import { matcherNote } from '../edit/apply.js';
import { diffSummary, unifiedDiff } from '../edit/diff.js';
import { editRender } from '../edit/index.js';
import { planEdits } from '../edit/plan.js';
import { atomicWrite, recordWritten } from '../shared/file-state.js';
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
  async preview(i, ctx) {
    const plan = await planEdits(i.path, i.edits, ctx);
    return plan.ok ? unifiedDiff(plan.shown, plan.before, plan.after).diff : undefined;
  },
  async execute(i, ctx) {
    const plan = await planEdits(
      i.path,
      i.edits,
      ctx,
      (n) => `Edit ${n + 1} of ${i.edits.length} failed, so no edits were made. `,
    );
    if (!plan.ok) return { output: plan.error, isError: true };
    await atomicWrite(plan.abs, plan.bytes, plan.mode);
    await recordWritten(ctx, plan.abs, plan.bytes);
    const d = unifiedDiff(plan.shown, plan.before, plan.after);
    const fallbacks = plan.matchers.flatMap((m, n) => (m === 'exact' ? [] : [`edit ${n + 1}${matcherNote(m)}`]));
    const notes = fallbacks.length ? ` Note: ${fallbacks.join('; ')}.` : '';
    return {
      output: `Applied ${i.edits.length} edits to ${plan.shown}: ${diffSummary(d)} lines.${notes}`,
      meta: { diff: d.diff, added: d.added, removed: d.removed },
    };
  },
});
