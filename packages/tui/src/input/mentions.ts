/**
 * `@` mentions in the input ([S07] §6, [S04] S6.4 AC2–AC3): the token under the cursor, fuzzy
 * file suggestions, inserting a pick, and `@image.png` attachments. Resolving `@file` into file
 * content is `MentionResolver` in core (Task 5.x); here a mention stays text the agent can read.
 */
import fuzzysort from 'fuzzysort';
import type { TextBuffer } from '../components/text-buffer.js';
import { IMAGE_EXT } from './services.js';

export const FILE_MENU_ROWS = 8;

/** The `@query` being typed at the cursor, if any (an `@` at the start or after whitespace). */
export function mentionAt(b: TextBuffer): { start: number; query: string } | undefined {
  const chars = [...b.text];
  let i = b.cursor;
  while (i > 0 && !/\s/.test(chars[i - 1] ?? '')) i--;
  if (chars[i] !== '@') return undefined;
  const token = chars.slice(i + 1, b.cursor).join('');
  if (token.includes('@')) return undefined;
  return { start: i, query: token };
}

/** Best file matches for `query` (empty: first files, shortest paths first). */
export function rankFiles(files: readonly string[], query: string, limit = 50): string[] {
  if (!query) return [...files].sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, limit);
  return fuzzysort.go(query, files, { limit, threshold: 0.2 }).map((r) => r.target);
}

/** Replace the `@query` token with `@path ` and put the cursor after it. */
export function insertMention(b: TextBuffer, start: number, path: string): TextBuffer {
  const chars = [...b.text];
  const quoted = /\s/.test(path) ? `"${path}"` : path;
  const before = chars.slice(0, start).join('');
  const after = chars.slice(b.cursor).join('');
  const insert = `@${quoted} `;
  return { text: before + insert + after.replace(/^ /, ''), cursor: [...before].length + [...insert].length };
}

/** `@path` tokens in a prompt (quoted paths allowed). */
export function mentionsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:^|\s)@(?:"([^"]+)"|(\S+))/g))
    out.push((m[1] ?? m[2] ?? '').replace(/[.,;:!?)]+$/, ''));
  return out;
}

/** Image attachments mentioned in a prompt. */
export function imageMentions(text: string): string[] {
  return mentionsIn(text).filter((p) => IMAGE_EXT.test(p));
}

/**
 * A paste that is just a path to an image (drag and drop from a file manager) becomes an `@`
 * mention so it is attached; quotes and backslash-escaped spaces are undone.
 */
export function pastedImagePath(text: string): string | undefined {
  let t = text.trim();
  if (t.includes('\n')) return undefined;
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) t = t.slice(1, -1);
  t = t.replace(/\\ /g, ' ');
  if (t.startsWith('file://')) t = decodeURIComponent(t.slice(7));
  return IMAGE_EXT.test(t) && /^(\/|~|[A-Za-z]:[\\/]|\.{1,2}[\\/])/.test(t) ? t : undefined;
}
