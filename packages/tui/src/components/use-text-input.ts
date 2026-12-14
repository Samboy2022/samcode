/** Keyboard + paste editing for a `TextBuffer` (input box, permission feedback, questions, filters). */
import { type Key, useInput, usePaste } from 'ink';
import { useState } from 'react';
import * as tb from './text-buffer.js';

export interface TextInputOptions {
  isActive: boolean;
  onSubmit?: (text: string) => void;
  /** Keys the field does not handle (arrows on an empty field, escape, tab…). */
  onKey?: (input: string, key: Key) => boolean | undefined;
  initial?: string;
  /** Rewrites pasted text (a dropped image path becomes an `@` mention). */
  onPaste?: (text: string) => string;
}

export function useTextInput(o: TextInputOptions): {
  buffer: tb.TextBuffer;
  setText: (text: string) => void;
  setBuffer: (b: tb.TextBuffer) => void;
} {
  const [buffer, setBuffer] = useState<tb.TextBuffer>(() => (o.initial ? tb.set(o.initial) : tb.EMPTY));
  useInput(
    (input, key) => {
      if (o.onKey?.(input, key)) return;
      if (key.return) {
        // Shift/Alt+Enter or a trailing backslash: new line instead of submit ([S03] §7).
        if (key.shift || key.meta) return setBuffer((b) => tb.insert(b, '\n'));
        if (buffer.text.endsWith('\\')) return setBuffer((b) => tb.insert(tb.backspace(b), '\n'));
        o.onSubmit?.(buffer.text);
        return;
      }
      if (key.backspace) return setBuffer(tb.backspace);
      if (key.delete) return setBuffer(tb.del);
      if (key.leftArrow) return setBuffer((b) => tb.move(b, -1));
      if (key.rightArrow) return setBuffer((b) => tb.move(b, 1));
      if (key.home || (key.ctrl && input === 'a')) return setBuffer(tb.home);
      // Ctrl+E is "expand the last tool card" ([S03] §7); End moves to the line end.
      if (key.end) return setBuffer(tb.end);
      if (key.ctrl && input === 'u') return setBuffer(tb.EMPTY);
      if (key.ctrl && input === 'w') return setBuffer(tb.deleteWord);
      if (key.ctrl || key.meta || key.escape || key.tab || key.upArrow || key.downArrow) return;
      if (input) setBuffer((b) => tb.insert(b, input));
    },
    { isActive: o.isActive },
  );
  // Pasted text never submits, even when it ends with a newline (prototype bug K9).
  usePaste((text) => setBuffer((b) => tb.insert(b, o.onPaste ? o.onPaste(text) : text)), { isActive: o.isActive });
  return { buffer, setText: (text) => setBuffer(tb.set(text)), setBuffer };
}
