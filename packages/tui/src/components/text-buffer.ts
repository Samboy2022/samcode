/**
 * A small text buffer with a cursor, shared by the input box and dialog text fields. Pure functions,
 * so editing rules are unit-tested without a terminal. Grapheme-aware cursor moves arrive with the
 * multi-line editor (Task 4.8); this works on code points.
 */
export interface TextBuffer {
  text: string;
  /** Cursor position in code points. */
  cursor: number;
}

export const EMPTY: TextBuffer = { text: '', cursor: 0 };

const chars = (s: string): string[] => [...s];

export function insert(b: TextBuffer, value: string): TextBuffer {
  const c = chars(b.text);
  const add = chars(value.replace(/\r\n?/g, '\n'));
  c.splice(b.cursor, 0, ...add);
  return { text: c.join(''), cursor: b.cursor + add.length };
}

export function backspace(b: TextBuffer): TextBuffer {
  if (b.cursor === 0) return b;
  const c = chars(b.text);
  c.splice(b.cursor - 1, 1);
  return { text: c.join(''), cursor: b.cursor - 1 };
}

export function del(b: TextBuffer): TextBuffer {
  const c = chars(b.text);
  if (b.cursor >= c.length) return b;
  c.splice(b.cursor, 1);
  return { text: c.join(''), cursor: b.cursor };
}

export function move(b: TextBuffer, by: number): TextBuffer {
  const len = chars(b.text).length;
  return { ...b, cursor: Math.max(0, Math.min(len, b.cursor + by)) };
}

export function home(b: TextBuffer): TextBuffer {
  return { ...b, cursor: 0 };
}

export function end(b: TextBuffer): TextBuffer {
  return { ...b, cursor: chars(b.text).length };
}

/** Ctrl+W: delete the word before the cursor. */
export function deleteWord(b: TextBuffer): TextBuffer {
  const c = chars(b.text);
  let i = b.cursor;
  while (i > 0 && /\s/.test(c[i - 1] ?? '')) i--;
  while (i > 0 && !/\s/.test(c[i - 1] ?? '')) i--;
  c.splice(i, b.cursor - i);
  return { text: c.join(''), cursor: i };
}

export function set(text: string): TextBuffer {
  return { text, cursor: chars(text).length };
}

/** Text before / at / after the cursor, for rendering an inverse-video cursor. */
export function split(b: TextBuffer): [string, string, string] {
  const c = chars(b.text);
  return [c.slice(0, b.cursor).join(''), c[b.cursor] ?? ' ', c.slice(b.cursor + 1).join('')];
}
