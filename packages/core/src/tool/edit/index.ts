/** `edit` ([S08] §2.1): stale-read check, exact match then fallback matchers, atomic write, unified diff. */
import { z } from 'zod';
import { isBinary } from '../read/formats.js';
import { atomicWrite, loadForEdit, recordWritten } from '../shared/file-state.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import { defineTool, type ToolResult } from '../types.js';
import { applyEdit, matcherNote } from './apply.js';
import { diffSummary, unifiedDiff } from './diff.js';
import { decode, encode } from './text.js';

export const BINARY_EDIT_ERROR = 'is a binary file; it cannot be edited as text.';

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
  async execute(i, ctx) {
    const abs = resolvePath(ctx.cwd, i.path);
    const shown = displayPath(ctx.cwd, abs);
    const loaded = await loadForEdit(ctx, abs, shown);
    if (!loaded.ok) return { output: loaded.error, isError: true };
    if (isBinary(loaded.bytes)) return { output: `${shown} ${BINARY_EDIT_ERROR}`, isError: true };
    const file = decode(loaded.bytes);
    const res = applyEdit(file.text, file.eol, i, shown);
    if (!res.ok) return { output: res.error, isError: true };
    const bytes = encode(res.text, file.bom);
    await atomicWrite(abs, bytes, loaded.mode);
    await recordWritten(ctx, abs, bytes);
    const d = unifiedDiff(shown, file.text, res.text);
    const n = res.replacements === 1 ? '' : ` (${res.replacements} replacements)`;
    return {
      output: `Edited ${shown}: ${diffSummary(d)} lines${n}${matcherNote(res.matcher)}.`,
      meta: { diff: d.diff, added: d.added, removed: d.removed },
    };
  },
});
