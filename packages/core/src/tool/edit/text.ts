/** File text as the edit tools see it: BOM stripped, dominant line ending remembered ([S08] §2.1 step 4). */

export type Eol = '\n' | '\r\n';

export interface DecodedText {
  text: string;
  bom: boolean;
  eol: Eol;
}

export function decode(bytes: Uint8Array): DecodedText {
  let text = Buffer.from(bytes).toString('utf8');
  const bom = text.startsWith('﻿');
  if (bom) text = text.slice(1);
  const crlf = text.split('\r\n').length - 1;
  const lf = text.split('\n').length - 1 - crlf;
  return { text, bom, eol: crlf > lf ? '\r\n' : '\n' };
}

export function encode(text: string, bom: boolean): Buffer {
  return Buffer.from(bom ? `﻿${text}` : text, 'utf8');
}

/** Give `s` the file's line ending. */
export function withEol(s: string, eol: Eol): string {
  return eol === '\r\n' ? s.replace(/\r?\n/g, '\r\n') : s;
}

export const toLf = (s: string) => s.replace(/\r\n/g, '\n');

export function occurrences(haystack: string, needle: string): number {
  if (needle === '') return 0;
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** Replace the first (or every) occurrence without `$` patterns. */
export function replaceText(haystack: string, needle: string, replacement: string, all: boolean): string {
  if (all) return haystack.split(needle).join(replacement);
  const i = haystack.indexOf(needle);
  return i === -1 ? haystack : haystack.slice(0, i) + replacement + haystack.slice(i + needle.length);
}
