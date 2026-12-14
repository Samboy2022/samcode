import { describe, expect, it } from 'vitest';
import * as tb from '../../src/components/text-buffer.js';

describe('text buffer', () => {
  it('inserts, deletes and moves by code point (emoji safe)', () => {
    let b = tb.insert(tb.EMPTY, 'a👍b');
    expect(b).toEqual({ text: 'a👍b', cursor: 3 });
    b = tb.move(b, -1);
    b = tb.backspace(b);
    expect(b).toEqual({ text: 'ab', cursor: 1 });
    expect(tb.del(b)).toEqual({ text: 'a', cursor: 1 });
    expect(tb.move(b, 99).cursor).toBe(2);
    expect(tb.home(b).cursor).toBe(0);
  });

  it('normalises pasted CRLF and deletes words', () => {
    expect(tb.insert(tb.EMPTY, 'a\r\nb\rc').text).toBe('a\nb\nc');
    expect(tb.deleteWord(tb.set('git commit  ')).text).toBe('git ');
  });

  it('splits around the cursor for rendering', () => {
    expect(tb.split({ text: 'abc', cursor: 1 })).toEqual(['a', 'b', 'c']);
    expect(tb.split(tb.set('ab'))).toEqual(['ab', ' ', '']);
  });
});
