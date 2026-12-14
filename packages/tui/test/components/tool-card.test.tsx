/** [S04] S6.3 acceptance: AC1 one-line cards + Ctrl+E, AC2 unified/split diffs with word highlights, AC3 bash tail + exit. */
import { renderToString } from 'ink';
import { describe, expect, it } from 'vitest';
import { elapsed, outputLines } from '../../src/components/BashOutput.js';
import { DiffView, diffModeFor } from '../../src/components/DiffView.js';
import { parseDiff, splitRows, wordSegments } from '../../src/components/diff-model.js';
import { ToolCard } from '../../src/components/ToolCard.js';
import { initialState, reducer } from '../../src/state/reducer.js';
import { ev, message, plain, Themed, toolPart } from '../helpers.js';

const DIFF = `--- a/src/app.ts
+++ b/src/app.ts
@@ -10,4 +10,5 @@
 import { a } from './a';
-const port = 3000;
+const port = 8080;
+const host = 'localhost';
 export { port };
 // end
`;

const draw = (el: React.ReactElement, columns = 100) => plain(renderToString(<Themed>{el}</Themed>, { columns }));

describe('S6.3 AC1: one-line cards, Ctrl+E expands', () => {
  it('shows status glyph, tool, key argument and summary on one line', () => {
    const out = draw(
      <ToolCard part={toolPart('c1', 'edit', { path: 'src/app.ts' }, 'completed', { meta: { diff: DIFF } })} />,
    );
    expect(out.split('\n')[0]).toBe('✓ edit src/app.ts (+2 −1)');
    const read = draw(<ToolCard part={toolPart('c2', 'read', { path: 'README.md' }, 'completed')} />);
    expect(read).toBe('✓ read README.md');
    const bad = draw(
      <ToolCard part={toolPart('c3', 'grep', { pattern: 'x' }, 'failed', { error: 'bad regex\nat 1' })} />,
    );
    expect(bad).toBe('✗ grep x bad regex');
    const viaOutput = toolPart('c4', 'edit', { path: 'a.ts' }, 'failed', {
      output: 'Error: Read a.ts before editing it.',
    });
    expect(draw(<ToolCard part={viaOutput} />)).toBe('✗ edit a.ts Read a.ts before editing it.');
  });

  it('collapsed diffs are capped; expanded shows everything', () => {
    const big = `@@ -1,30 +1,30 @@\n${Array.from({ length: 30 }, (_, i) => `-old ${i}\n+new ${i}`).join('\n')}\n`;
    const part = toolPart('c1', 'edit', { path: 'big.ts' }, 'completed', { meta: { diff: big } });
    expect(draw(<ToolCard part={part} />)).toContain('more lines · ctrl+e to expand');
    const full = draw(<ToolCard part={part} expanded />, 120);
    expect(full).not.toContain('more lines');
    expect(full).toContain('new 29');
  });

  it('Ctrl+E toggles the last live card, or reprints the last finished card in full', () => {
    let s = initialState({});
    s = reducer(s, {
      type: 'events',
      events: [
        ev('message.created', { message: message('a1', 'assistant') }),
        ev('tool.requested', { messageId: 'a1', part: toolPart('c1', 'bash', { command: 'ls' }, 'running') }),
      ],
    });
    s = reducer(s, { type: 'expandLastTool' });
    const livePart = s.live?.parts.at(-1);
    expect(livePart?.kind === 'tool' && livePart.expanded).toBe(true);
    s = reducer(s, { type: 'expandLastTool' });
    const again = s.live?.parts.at(-1);
    expect(again?.kind === 'tool' && again.expanded).toBe(false);
    s = reducer(s, {
      type: 'events',
      events: [
        ev('tool.completed', { messageId: 'a1', part: toolPart('c1', 'bash', { command: 'ls' }, 'completed') }),
        ev('message.completed', { message: message('a1', 'assistant') }),
      ],
    });
    const before = s.done.length;
    s = reducer(s, { type: 'expandLastTool' });
    expect(s.done.length).toBe(before + 1);
    const last = s.done.at(-1);
    expect(last?.kind === 'tool' && last.expanded).toBe(true);
    expect(new Set(s.done.map((d) => d.id)).size).toBe(s.done.length);
  });

  it('Ctrl+E with no tool call says so', () => {
    const s = reducer(initialState({}), { type: 'expandLastTool' });
    expect(s.done.at(-1)).toMatchObject({ kind: 'note', text: 'No tool call to expand yet.' });
  });
});

describe('S6.3 AC2: diffs, unified or split, word-level', () => {
  it('parses line numbers and pairs changed lines', () => {
    const rows = parseDiff(DIFF);
    expect(rows.map((r) => r.kind)).toEqual(['hunk', 'context', 'del', 'add', 'add', 'context', 'context']);
    expect(rows[2]).toMatchObject({ kind: 'del', old: 11 });
    expect(rows[3]).toMatchObject({ kind: 'add', new: 11 });
    expect(rows[5]).toMatchObject({ kind: 'context', old: 12, new: 13 });
  });

  it('highlights only the changed words', () => {
    const { del, add } = wordSegments('const port = 3000;', 'const port = 8080;');
    expect(del.filter((s) => s.changed).map((s) => s.text)).toEqual(['3000']);
    expect(add.filter((s) => s.changed).map((s) => s.text)).toEqual(['8080']);
    // A rewritten line is highlighted as a whole line, not word by word.
    expect(wordSegments('alpha beta gamma', 'one two three').add.every((s) => !s.changed)).toBe(true);
  });

  it('unified: line numbers and +/- markers kept', () => {
    const out = draw(<DiffView diff={DIFF} width={100} />);
    expect(out).toContain('11    - const port = 3000;');
    expect(out).toContain('   11 + const port = 8080;');
    expect(out).toContain('12 13   export { port };');
  });

  it('split at ≥ 140 columns, old left and new right', () => {
    expect(diffModeFor(139)).toBe('unified');
    expect(diffModeFor(140)).toBe('split');
    expect(splitRows(parseDiff(DIFF)).filter((r) => r.kind === 'pair')).toHaveLength(5);
    const out = draw(<DiffView diff={DIFF} width={140} mode="split" />, 140);
    const line = out.split('\n').find((l) => l.includes('3000')) ?? '';
    expect(line).toMatch(/11 - const port = 3000;\s+│11 \+ const port = 8080;/);
    expect(out.split('\n').find((l) => l.includes('localhost'))).toMatch(/^\s+│12 \+ const host/);
  });

  it('word highlight is inverse video in colour output', () => {
    const raw = renderToString(
      <Themed>
        <DiffView diff={DIFF} width={100} />
      </Themed>,
      { columns: 100 },
    );
    expect(raw).toContain('\u001b[7m3000');
  });
});

describe('S6.3 AC3: bash cards', () => {
  it('running: live 10-line tail and elapsed time', () => {
    const output = Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join('\n');
    const startedAt = new Date(Date.now() - 3100).toISOString();
    const out = draw(
      <ToolCard part={toolPart('b', 'bash', { command: 'npm test' }, 'running', { startedAt })} output={output} />,
    );
    const lines = out.split('\n');
    expect(lines[0]).toMatch(/^⏺ bash npm test {2}running · 3\.\ds$/);
    expect(lines[1]).toContain('… 15 earlier lines');
    expect(lines.slice(2)).toHaveLength(10);
    expect(lines.at(-1)).toContain('│ line 25');
  });

  it('finished: exit code badge and duration, output hidden until expanded', () => {
    const part = toolPart('b', 'bash', { command: 'npm test' }, 'completed', {
      startedAt: '2026-12-14T10:00:00.000Z',
      endedAt: '2026-12-14T10:01:05.000Z',
      meta: { exitCode: 1 },
      output: 'FAIL one\nok two',
    });
    expect(draw(<ToolCard part={part} />)).toBe('✓ bash npm test exit 1 · 1m 05s');
    expect(draw(<ToolCard part={part} expanded />)).toContain('│ FAIL one');
    const failedRun = { ...part, state: 'failed' as const, output: 'FAIL one\nok two\n(exit code 1)' };
    expect(draw(<ToolCard part={failedRun} />)).toBe('✗ bash npm test exit 1 · 1m 05s');
    expect(draw(<ToolCard part={failedRun} expanded />).match(/FAIL one/g)).toHaveLength(1);
  });

  it('output helpers', () => {
    expect(outputLines('\u001b[32mok\u001b[0m\r\n', false).lines).toEqual(['ok']);
    expect(outputLines('', false).lines).toEqual([]);
    expect(elapsed(3140)).toBe('3.1s');
    expect(elapsed(125_000)).toBe('2m 05s');
  });
});
