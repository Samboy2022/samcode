/** `edit` ([S08] §2.1): stale-read check, exact match then fallback matchers, atomic write, unified diff. */
import { z } from 'zod';
import { atomicWrite, recordWritten } from '../shared/file-state.js';
import { defineTool, type ToolResult } from '../types.js';
import { matcherNote } from './apply.js';
import { diffSummary, unifiedDiff } from './diff.js';
import { planEdits } from './plan.js';

/** Shared by `edit` and `multi_edit` renderers. */
export function editRender(path: string, r?: ToolResult) {
  const m = r?.meta as { added?: number; removed?: number } | undefined;
  return {
    keyArg: path,
    ...(r && !r.isError && m?.added !== undefined
      ? { summary: diffSummary({ added: m.added, removed: m.removed ?? 0 }) }
      : {}),
  };
}

export const editTool = defineTool({
  name: 'edit',
  description: [
    'Replace text in a file. Read the file first: editing fails if the file was not read or changed since.',
    'old_string must match the file exactly once (copy it from read output, without the line-number prefix);',
    'add surrounding lines to make it unique, or set replace_all to change every occurrence.',
    'Small differences in indentation, trailing spaces or line endings are tolerated when the match is unique.',
    'To create a file or replace all of it, use write.',
  ].join(' '),
  input: z.object({
    path: z.string().min(1).describe('File to edit, relative to the project folder.'),
    old_string: z.string().describe('The exact text to replace.'),
    new_string: z.string().describe('The text to put in its place.'),
    replace_all: z.boolean().optional().describe('Replace every occurrence of old_string. Default false.'),
  }),
  category: 'edit',
  readOnly: false,
  permissionKey: (i) => ({ tool: 'edit', value: i.path }),
  affectedPaths: (i) => [i.path],
  render: (i, r) => editRender(i.path, r),
  async preview(i, ctx) {
    const plan = await planEdits(i.path, [i], ctx);
    return plan.ok ? unifiedDiff(plan.shown, plan.before, plan.after).diff : undefined;
  },
  async execute(i, ctx) {
    const plan = await planEdits(i.path, [i], ctx);
    if (!plan.ok) return { output: plan.error, isError: true };
    await atomicWrite(plan.abs, plan.bytes, plan.mode);
    await recordWritten(ctx, plan.abs, plan.bytes);
    const d = unifiedDiff(plan.shown, plan.before, plan.after);
    const n = plan.replacements === 1 ? '' : ` (${plan.replacements} replacements)`;
    return {
      output: `Edited ${plan.shown}: ${diffSummary(d)} lines${n}${matcherNote(plan.matchers[0] ?? 'exact')}.`,
      meta: { diff: d.diff, added: d.added, removed: d.removed },
    };
  },
});
