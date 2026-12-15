import { describe, expect, it } from 'vitest';
import { initialState, reducer, type UiState } from '../../src/state/reducer.js';
import { completedBlocksEnd, fitRows } from '../../src/state/stream-split.js';
import { ev, message } from '../helpers.js';

describe('completedBlocksEnd', () => {
  it('ends after the last blank line', () => {
    const t = 'one\n\ntwo\n\nthr';
    expect(t.slice(0, completedBlocksEnd(t))).toBe('one\n\ntwo\n\n');
  });
  it('nothing is complete before the first blank line', () => {
    expect(completedBlocksEnd('one line still stream')).toBe(0);
    expect(completedBlocksEnd('one\n')).toBe(0);
  });
  it('never splits inside a fenced code block', () => {
    const t = 'Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nAfter\n\nta';
    const end = completedBlocksEnd(t);
    expect(t.slice(0, end)).toBe('Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nAfter\n\n');
    const open = 'Intro\n\n```ts\nconst a = 1;\n\nconst b';
    expect(open.slice(0, completedBlocksEnd(open))).toBe('Intro\n\n');
  });
});

describe('fitRows', () => {
  it('keeps text that fits and cuts the top of text that does not', () => {
    expect(fitRows('a\nb', 5, 40)).toEqual({ text: 'a\nb', cut: false });
    const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
    const fit = fitRows(long, 5, 40);
    expect(fit.cut).toBe(true);
    expect(fit.text.split('\n')).toEqual(['line 25', 'line 26', 'line 27', 'line 28', 'line 29']);
  });
  it('counts wrapped lines', () => {
    const fit = fitRows(`short\n${'x'.repeat(100)}`, 2, 50);
    expect(fit).toEqual({ text: 'x'.repeat(100), cut: true });
  });
});

describe('streaming a long reply', () => {
  const start = (): UiState =>
    reducer(initialState({ model: 'mock/m', banner: false }), { type: 'session', sessionId: 's1' });
  const delta = (text: string) => ev('message.part.delta', { messageId: 'a1', index: 0, kind: 'text', text } as never);

  it('commits finished paragraphs while streaming; the pieces add up to the whole reply', () => {
    const reply = 'Para 1.\n\nPara 2 has `code`.\n\n```\nx\n\ny\n```\n\nPara 4.';
    let s = reducer(start(), { type: 'event', event: ev('message.created', { message: message('a1', 'assistant') }) });
    for (let i = 0; i < reply.length; i += 3) s = reducer(s, { type: 'event', event: delta(reply.slice(i, i + 3)) });
    const committed = s.done.filter((d) => d.kind === 'text');
    expect(committed.length).toBeGreaterThanOrEqual(2); // paragraphs left the live region early
    expect(committed[0]).toMatchObject({ text: 'Para 1.' });
    expect(committed[0]).not.toHaveProperty('cont');
    expect(committed[1]).toMatchObject({ cont: true });
    s = reducer(s, {
      type: 'event',
      event: ev('message.completed', { message: { ...message('a1', 'assistant'), parts: [] } } as never),
    });
    const texts = s.done.filter((d) => d.kind === 'text').map((d) => (d as { text: string }).text);
    expect(texts.join('\n\n')).toBe(reply);
    expect(new Set(s.done.map((d) => d.id)).size).toBe(s.done.length);
  });
});
