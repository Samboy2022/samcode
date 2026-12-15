/**
 * Streaming replies are committed paragraph by paragraph ([S03] §6): Ink redraws the live region by
 * erasing it, and lines that scrolled above the window cannot be erased, so a live region taller
 * than the terminal leaves a copy of itself in the scrollback on every redraw. Finished paragraphs
 * move to `<Static>` (printed once); only the paragraph being written stays live.
 */

/**
 * End of the last complete block in `text`: just after the last blank line that is outside a
 * fenced code block. 0 when nothing is complete yet.
 */
export function completedBlocksEnd(text: string): number {
  let inFence = false;
  let fence = '';
  let end = 0;
  let pos = 0;
  let prevBlank = false;
  for (const line of text.split('\n')) {
    const lineEnd = pos + line.length + 1; // past the '\n'
    if (lineEnd > text.length) break; // the last line is still being written
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (m) {
      const marker = m[1] ?? '';
      if (!inFence) {
        inFence = true;
        fence = marker;
      } else if (marker[0] === fence[0] && marker.length >= fence.length) {
        inFence = false;
      }
    }
    const blank = line.trim() === '';
    if (!inFence && blank && !prevBlank && pos > 0) end = lineEnd;
    prevBlank = blank;
    pos = lineEnd;
  }
  return end;
}

/**
 * The tail of `text` that fits in `rows` terminal rows at `width` columns (wrapped lines count as
 * several). Returns the text unchanged when it fits; otherwise the last lines, marked as cut.
 */
export function fitRows(text: string, rows: number, width: number): { text: string; cut: boolean } {
  const lines = text.split('\n');
  const cost = (l: string) => Math.max(1, Math.ceil(l.length / Math.max(10, width)));
  let used = 0;
  let i = lines.length;
  while (i > 0) {
    const c = cost(lines[i - 1] ?? '');
    if (used + c > rows) break;
    used += c;
    i--;
  }
  if (i === 0) return { text, cut: false };
  return { text: lines.slice(i).join('\n'), cut: true };
}
