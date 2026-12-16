/**
 * Mouse-wheel input for fullscreen mode ([S11] §1, `ui.fullscreen`). Terminals report the wheel
 * only after SGR mouse reporting is switched on, and then send `ESC [ < b ; x ; y M` sequences
 * on stdin. Ink would type those into the input box, so `MouseInput` sits between the terminal
 * and Ink: wheel sequences become `wheel` events, everything else passes through untouched.
 * Clicks are reported too (mode 1000) and dropped; text selection then needs Shift+drag
 * (Option+drag in iTerm2), as in other fullscreen terminal apps.
 */
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

export const MOUSE_ON = '\u001B[?1000h\u001B[?1006h';
export const MOUSE_OFF = '\u001B[?1000l\u001B[?1006l';

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences
const SGR_MOUSE = /\u001B\[<(\d+);\d+;\d+[Mm]/g;
/** A mouse sequence cut off at the end of a chunk; kept until the rest arrives. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences
const PARTIAL = /\u001B\[<[\d;]*$/;

export type WheelDirection = 'up' | 'down';

/** Remove SGR mouse sequences from `text`; returns the rest and the wheel steps found. */
export function splitMouse(text: string): { rest: string; wheel: WheelDirection[]; pending: string } {
  const wheel: WheelDirection[] = [];
  const partial = PARTIAL.exec(text);
  const body = partial ? text.slice(0, partial.index) : text;
  const rest = body.replace(SGR_MOUSE, (_m, b: string) => {
    const button = Number(b) & ~(4 | 8 | 16); // drop Shift/Alt/Ctrl bits
    if (button === 64) wheel.push('up');
    else if (button === 65) wheel.push('down');
    return '';
  });
  return { rest, wheel, pending: partial ? partial[0] : '' };
}

export interface ScrollSource {
  onWheel(listener: (dir: WheelDirection) => void): () => void;
}

/** A stdin stand-in for Ink that filters mouse sequences out of the real terminal input. */
export class MouseInput extends Readable implements ScrollSource {
  readonly isTTY = true;
  readonly #src: NodeJS.ReadStream;
  readonly #events = new EventEmitter();
  #pending = '';
  readonly #onData = (chunk: Buffer | string) => {
    const { rest, wheel, pending } = splitMouse(this.#pending + chunk.toString());
    this.#pending = pending;
    for (const dir of wheel) this.#events.emit('wheel', dir);
    if (rest) this.push(rest);
  };

  constructor(src: NodeJS.ReadStream) {
    super({ encoding: 'utf8' });
    this.#src = src;
    src.on('data', this.#onData);
  }

  override _read(): void {}

  setRawMode(mode: boolean): this {
    this.#src.setRawMode?.(mode);
    return this;
  }

  ref(): this {
    this.#src.ref?.();
    return this;
  }

  unref(): this {
    this.#src.unref?.();
    return this;
  }

  onWheel(listener: (dir: WheelDirection) => void): () => void {
    this.#events.on('wheel', listener);
    return () => this.#events.off('wheel', listener);
  }

  /** Stop reading the terminal (after Ink exits) so the process can end. */
  dispose(): void {
    this.#src.off('data', this.#onData);
    this.#src.pause();
    this.#events.removeAllListeners();
    this.push(null);
  }
}
