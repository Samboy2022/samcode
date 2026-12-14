/**
 * The `SAMCODE` wordmark for the welcome box: a 7-pixel-high font drawn with half blocks
 * (`▀ ▄ █`), so it is 4 rows tall and 36 columns wide (owner request: about 30 % smaller than the
 * first 5-row × 43-column version). `SAM` and `CODE` are returned separately so they can take two
 * brand colours. ASCII-only terminals get `#`.
 */
const FONT: Record<string, readonly string[]> = {
  S: ['.###', '#...', '#...', '.##.', '...#', '...#', '###.'],
  A: ['.##.', '#..#', '#..#', '####', '#..#', '#..#', '#..#'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  C: ['.###', '#...', '#...', '#...', '#...', '#...', '.###'],
  O: ['.##.', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.'],
  D: ['###.', '#..#', '#..#', '#..#', '#..#', '#..#', '###.'],
  E: ['####', '#...', '#...', '###.', '#...', '#...', '####'],
};

const PIXEL_ROWS = 7;
export const WORDMARK_HEIGHT = Math.ceil(PIXEL_ROWS / 2);

function cell(top: boolean, bottom: boolean, ascii: boolean): string {
  if (ascii) return top || bottom ? '#' : ' ';
  return top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
}

function word(text: string, ascii: boolean): string[] {
  const rows: string[] = [];
  for (let r = 0; r < PIXEL_ROWS; r += 2) {
    const letters = [...text].map((ch) => {
      const glyph = FONT[ch] ?? [];
      const top = glyph[r] ?? '';
      const bottom = glyph[r + 1] ?? '';
      const w = Math.max(top.length, glyph[0]?.length ?? 0);
      let out = '';
      for (let x = 0; x < w; x++) out += cell(top[x] === '#', bottom[x] === '#', ascii);
      return out;
    });
    rows.push(letters.join(' '));
  }
  return rows;
}

/** Rows of `SAM` and `CODE`; print them side by side with two spaces between. */
export function wordmark(ascii = false): { sam: string[]; code: string[]; width: number } {
  const sam = word('SAM', ascii);
  const code = word('CODE', ascii);
  return { sam, code, width: (sam[0]?.length ?? 0) + 2 + (code[0]?.length ?? 0) };
}
