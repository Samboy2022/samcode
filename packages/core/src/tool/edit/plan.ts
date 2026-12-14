/** Load + check + apply edits in memory (shared by `edit`, `multi_edit` and their permission previews). */
import { isBinary } from '../read/formats.js';
import { loadForEdit } from '../shared/file-state.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import type { ToolContext } from '../types.js';
import { applyEdit, type EditSpec, type Matcher } from './apply.js';
import { decode, encode } from './text.js';

export const BINARY_EDIT_ERROR = 'is a binary file; it cannot be edited as text.';

export type EditPlan =
  | {
      ok: true;
      abs: string;
      shown: string;
      mode: number;
      before: string;
      after: string;
      bytes: Buffer;
      matchers: Matcher[];
      replacements: number;
    }
  | { ok: false; error: string };

export async function planEdits(
  path: string,
  edits: readonly EditSpec[],
  ctx: Pick<ToolContext, 'cwd' | 'session'> & { signal?: AbortSignal },
  failurePrefix: (n: number) => string = () => '',
): Promise<EditPlan> {
  const abs = resolvePath(ctx.cwd, path);
  const shown = displayPath(ctx.cwd, abs);
  const loaded = await loadForEdit(ctx, abs, shown);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  if (isBinary(loaded.bytes)) return { ok: false, error: `${shown} ${BINARY_EDIT_ERROR}` };
  const file = decode(loaded.bytes);
  let text = file.text;
  const matchers: Matcher[] = [];
  let replacements = 0;
  for (const [n, edit] of edits.entries()) {
    const res = applyEdit(text, file.eol, edit, shown);
    if (!res.ok) return { ok: false, error: failurePrefix(n) + res.error };
    matchers.push(res.matcher);
    replacements += res.replacements;
    text = res.text;
  }
  return {
    ok: true,
    abs,
    shown,
    mode: loaded.mode,
    before: file.text,
    after: text,
    bytes: encode(text, file.bom),
    matchers,
    replacements,
  };
}
