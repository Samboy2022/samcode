import { describe, expect, it } from 'vitest';
import { splitMouse } from '../../src/state/mouse.js';

describe('splitMouse', () => {
  it('turns wheel sequences into events and keeps typed text', () => {
    const r = splitMouse('a\u001B[<64;10;5Mb\u001B[<65;10;5Mc');
    expect(r).toEqual({ rest: 'abc', wheel: ['up', 'down'], pending: '' });
  });

  it('drops clicks and releases; modifier bits do not hide the wheel', () => {
    const r = splitMouse('\u001B[<0;3;4M\u001B[<0;3;4m\u001B[<68;1;1M');
    expect(r).toEqual({ rest: '', wheel: ['up'], pending: '' });
  });

  it('keeps a sequence cut at the chunk end for the next chunk', () => {
    const first = splitMouse('x\u001B[<64;1');
    expect(first).toEqual({ rest: 'x', wheel: [], pending: '\u001B[<64;1' });
    expect(splitMouse(`${first.pending};2M`)).toEqual({ rest: '', wheel: ['up'], pending: '' });
  });

  it('leaves other escape sequences (arrows, Escape) alone', () => {
    expect(splitMouse('\u001B[A\u001B').rest).toBe('\u001B[A\u001B');
  });
});
