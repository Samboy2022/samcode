/**
 * The large `SAMCODE` wordmark for the welcome box: 5 rows of block letters, about 4× the height of
 * normal text. `SAM` and `CODE` are returned separately so they can take two brand colours.
 * ASCII-only terminals get `#` instead of `█`.
 */
const FONT: Record<string, readonly string[]> = {
  S: ['█████', '█    ', '█████', '    █', '█████'],
  A: [' ███ ', '█   █', '█████', '█   █', '█   █'],
  M: ['█   █', '██ ██', '█ █ █', '█   █', '█   █'],
  C: ['█████', '█    ', '█    ', '█    ', '█████'],
  O: [' ███ ', '█   █', '█   █', '█   █', ' ███ '],
  D: ['████ ', '█   █', '█   █', '█   █', '████ '],
  E: ['█████', '█    ', '████ ', '█    ', '█████'],
};

export const WORDMARK_HEIGHT = 5;

function word(text: string, ascii: boolean): string[] {
  const rows: string[] = [];
  for (let r = 0; r < WORDMARK_HEIGHT; r++) {
    const row = [...text].map((ch) => FONT[ch]?.[r] ?? '     ').join(' ');
    rows.push(ascii ? row.replace(/█/g, '#') : row);
  }
  return rows;
}

/** Rows of `SAM` and `CODE`; print them side by side with one space between. */
export function wordmark(ascii = false): { sam: string[]; code: string[]; width: number } {
  const sam = word('SAM', ascii);
  const code = word('CODE', ascii);
  return { sam, code, width: (sam[0]?.length ?? 0) + 2 + (code[0]?.length ?? 0) };
}
