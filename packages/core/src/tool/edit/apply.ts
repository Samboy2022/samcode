/**
 * The pure part of the edit algorithm ([S08] §2.1 step 3): exact match, then fallback matchers in
 * order — line endings, trailing whitespace, indentation (re-indenting `new_string`) — each accepted
 * only on a unique match. Shared by `edit` and `multi_edit`.
 */
import { similarSnippets } from './similar.js';
import { type Eol, occurrences, replaceText, toLf, withEol } from './text.js';

export interface EditSpec {
  old_string: string;
  new_string: string;
  replace_all?: boolean | undefined;
}

export type Matcher = 'exact' | 'line-endings' | 'trailing-whitespace' | 'indentation';

export type ApplyResult =
  | { ok: true; text: string; matcher: Matcher; replacements: number }
  | { ok: false; error: string };

export const multipleMatchesError = (n: number) =>
  `old_string matches ${n} times; include more surrounding context or use replace_all.`;

const fail = (error: string): ApplyResult => ({ ok: false, error });

/** Lines of `s` (LF), without the empty piece after a final newline. */
function linesOf(s: string): { lines: string[]; finalNewline: boolean } {
  const finalNewline = s.endsWith('\n');
  const lines = (finalNewline ? s.slice(0, -1) : s).split('\n');
  return { lines, finalNewline };
}

const indentOf = (l: string) => /^[ \t]*/.exec(l)?.[0] ?? '';

/** Start indexes of windows where every line matches by `same`. */
function windows(file: readonly string[], old: readonly string[], same: (a: string, b: string) => boolean): number[] {
  const out: number[] = [];
  for (let k = 0; k + old.length <= file.length; k++) {
    let ok = true;
    for (let i = 0; i < old.length && ok; i++) ok = same(file[k + i] as string, old[i] as string);
    if (ok) out.push(k);
  }
  return out;
}

function reindent(newLines: readonly string[], oldIndent: string, fileIndent: string): string[] {
  return newLines.map((line) => {
    if (line.trim() === '') return line;
    if (line.startsWith(oldIndent)) return fileIndent + line.slice(oldIndent.length);
    const lead = indentOf(line);
    if (oldIndent.length > fileIndent.length)
      return line.slice(Math.min(lead.length, oldIndent.length - fileIndent.length));
    return fileIndent.slice(0, fileIndent.length - oldIndent.length) + line;
  });
}

function notFound(text: string, oldLf: string, path: string): ApplyResult {
  const snippets = similarSnippets(toLf(text).split('\n'), linesOf(oldLf).lines);
  const parts = [`old_string was not found in ${path}.`];
  if (snippets.length > 0) {
    parts.push('The most similar parts of the file:');
    for (const s of snippets) {
      const last = s.start + s.lines.length - 1;
      const body = s.lines.map((l, i) => `${String(s.start + i).padStart(6)}\t${l}`).join('\n');
      parts.push(`${last === s.start ? `Line ${s.start}` : `Lines ${s.start}–${last}`}:\n${body}`);
    }
  }
  parts.push('Copy the text exactly as it is in the file (read it again if unsure) and retry.');
  return fail(parts.join('\n\n'));
}

export function applyEdit(text: string, eol: Eol, edit: EditSpec, path: string): ApplyResult {
  const { old_string: oldS, new_string: newS } = edit;
  if (oldS === '') return fail('old_string is empty. Use the write tool to create a file or replace all of it.');
  if (oldS === newS) return fail('old_string and new_string are the same; there is nothing to change.');
  const all = edit.replace_all === true;

  // Exact, no normalisation.
  const exact = occurrences(text, oldS);
  if (exact > 1 && !all) return fail(multipleMatchesError(exact));
  if (exact > 0) {
    return {
      ok: true,
      text: replaceText(text, oldS, withEol(newS, eol), all),
      matcher: 'exact',
      replacements: all ? exact : 1,
    };
  }

  // (a) Line endings: compare with both sides in LF, write back with the file's line ending.
  const textLf = toLf(text);
  const oldLf = toLf(oldS);
  const newLf = toLf(newS);
  const byEol = occurrences(textLf, oldLf);
  if (byEol > 1 && !all) return fail(multipleMatchesError(byEol));
  if (byEol > 0) {
    return {
      ok: true,
      text: withEol(replaceText(textLf, oldLf, newLf, all), eol),
      matcher: 'line-endings',
      replacements: all ? byEol : 1,
    };
  }

  // (b) and (c) work on whole lines.
  const file = linesOf(textLf);
  const old = linesOf(oldLf);
  if (old.lines.every((l) => l.trim() === '')) return notFound(text, oldLf, path);
  const replacement = newLf === '' ? [] : linesOf(newLf).lines;
  const splice = (k: number, lines: string[]) => {
    const out = [...file.lines.slice(0, k), ...lines, ...file.lines.slice(k + old.lines.length)];
    return withEol(out.join('\n') + (file.finalNewline ? '\n' : ''), eol);
  };

  const byTrailing = windows(file.lines, old.lines, (a, b) => a.trimEnd() === b.trimEnd());
  if (byTrailing.length > 1) return fail(multipleMatchesError(byTrailing.length));
  if (byTrailing.length === 1) {
    return {
      ok: true,
      text: splice(byTrailing[0] as number, replacement),
      matcher: 'trailing-whitespace',
      replacements: 1,
    };
  }

  const byIndent = windows(file.lines, old.lines, (a, b) => a.trim() === b.trim());
  if (byIndent.length > 1) return fail(multipleMatchesError(byIndent.length));
  if (byIndent.length === 1) {
    const k = byIndent[0] as number;
    const first = old.lines.findIndex((l) => l.trim() !== '');
    const oldIndent = indentOf(old.lines[first] as string);
    const fileIndent = indentOf(file.lines[k + first] as string);
    return {
      ok: true,
      text: splice(k, reindent(replacement, oldIndent, fileIndent)),
      matcher: 'indentation',
      replacements: 1,
    };
  }

  return notFound(text, oldLf, path);
}

/** Note for the model when a fallback matcher was used. */
export function matcherNote(m: Matcher): string {
  switch (m) {
    case 'exact':
      return '';
    case 'line-endings':
      return ' (old_string matched after ignoring line-ending differences)';
    case 'trailing-whitespace':
      return ' (old_string matched after ignoring trailing spaces)';
    case 'indentation':
      return ' (old_string matched after ignoring indentation; new_string was re-indented to fit)';
  }
}
