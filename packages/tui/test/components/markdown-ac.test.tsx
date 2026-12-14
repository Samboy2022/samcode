/** [S04] S6.2 acceptance: AC1 render snapshots, AC2 lazy highlighting, AC3 incremental re-render. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, renderToString } from 'ink';
import { describe, expect, it } from 'vitest';
import { cachedHighlight, grammarFor, highlight, highlighterLoaded } from '../../src/components/markdown/highlight.js';
import { codeBlocks, Markdown, renderStats } from '../../src/components/markdown/Markdown.js';
import { ThemeProvider, themeContextValue, type UiOptions } from '../../src/theme/context.js';
import { supportsHyperlinks } from '../../src/theme/detect.js';
import { loadTheme } from '../../src/theme/engine.js';
import { FakeStdin, FakeStdout, plain, tick } from '../helpers.js';

const SAMPLE = `# Release notes

Version **1.2** adds *streaming* and \`--plain\`. See [the guide](https://samcode.dev/guide).

1. Install
2. Run \`samcode\`
   - with a prompt
   - [x] or without

> Tip: press / for commands.

| Key | Action |
|:--|--:|
| ⏎ | send |
| esc | stop |

\`\`\`ts
export function add(a: number, b: number): number {
  return a + b; // sum
}
\`\`\`
`;

function md(text: string, ui: UiOptions = {}, depth: 'truecolor' | 'none' = 'truecolor') {
  const { theme } = loadTheme('samcode-dark', { depth, background: 'dark' });
  return renderToString(
    <ThemeProvider value={themeContextValue(theme, ui)}>
      <Markdown text={text} width={80} />
    </ThemeProvider>,
    { columns: 80 },
  );
}

describe('S6.2 AC2: highlighting is lazy', () => {
  it('no source file imports shiki statically', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk(join(import.meta.dirname, '../../src'));
    const offenders = files.filter((f) =>
      /^import\s+(?!type\b)[^;]*from\s+['"](shiki|@shikijs)/m.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('does not load shiki for text without code, then loads it on the first code block', async () => {
    md('Just **text**, no code.');
    expect(highlighterLoaded()).toBe(false);
    const lines = await highlight('const a = 1;', 'ts');
    expect(highlighterLoaded()).toBe(true);
    expect(lines?.[0]?.find((s) => s.text === 'const')?.token).toBe('syntax.keyword');
  });

  it('maps fence labels to grammars and leaves unknown ones plain', async () => {
    expect(grammarFor('TS')).toBe('typescript');
    expect(grammarFor('sh')).toBe('shellscript');
    expect(grammarFor('c++')).toBe('cpp');
    expect(grammarFor('brainfuck')).toBeUndefined();
    expect(await highlight('+++.', 'brainfuck')).toBeUndefined();
  });
});

describe('S6.2 AC1: rendering per [S03] §4', () => {
  it('snapshot: samcode-dark, truecolor, highlighted code', async () => {
    for (const b of codeBlocks(SAMPLE)) await highlight(b.code, b.lang);
    expect(cachedHighlight(codeBlocks(SAMPLE)[0]?.code ?? '', 'ts')).toBeDefined();
    const out = md(SAMPLE);
    expect(out).toMatchSnapshot();
    // Keyword colour of samcode-dark on `export`.
    const { theme } = loadTheme('samcode-dark', { depth: 'truecolor', background: 'dark' });
    expect(theme.color('syntax.keyword')).toBeTruthy();
  });

  it('snapshot: no colour (NO_COLOR) keeps the structure', () => {
    expect(plain(md(SAMPLE, {}, 'none'))).toMatchSnapshot();
  });

  it('OSC 8 links when supported, URL in brackets otherwise', () => {
    const on = md('[guide](https://samcode.dev/g)', { hyperlinks: true });
    expect(on).toContain('\u001b]8;;https://samcode.dev/g\u0007');
    expect(plain(on)).not.toContain('(https://');
    expect(plain(md('[guide](https://samcode.dev/g)'))).toContain('guide (https://samcode.dev/g)');
  });

  it('line numbers with ui.codeLineNumbers', () => {
    const out = plain(md('```\na\nb\n```', { codeLineNumbers: true }));
    expect(out).toMatch(/1 a/);
    expect(out).toMatch(/2 b/);
  });

  it('wraps wide text without splitting grapheme clusters', () => {
    const { theme } = loadTheme('samcode-dark', { depth: 'none', background: 'dark' });
    const fam = '👨‍👩‍👧';
    const text = `ab ${fam} ${fam} ${fam} ${fam} 中文中文中文中文 🇳🇬🇳🇬🇳🇬🇳🇬🇳🇬`;
    const lines = plain(
      renderToString(
        <ThemeProvider value={themeContextValue(theme)}>
          <Markdown text={text} width={9} />
        </ThemeProvider>,
        { columns: 9 },
      ),
    ).split('\n');
    expect(lines.join(' ').split(fam).length - 1).toBe(4);
    expect(lines.join('').match(/🇳🇬/g)).toHaveLength(5);
    expect(lines).toContain('中文中文');
  });

  it('hyperlink support detection', () => {
    expect(supportsHyperlinks({ env: { TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.5.0' }, isTTY: true })).toBe(
      true,
    );
    expect(supportsHyperlinks({ env: { TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.0.1' }, isTTY: true })).toBe(
      false,
    );
    expect(supportsHyperlinks({ env: { WT_SESSION: 'x' }, isTTY: true })).toBe(true);
    expect(supportsHyperlinks({ env: { WT_SESSION: 'x', TMUX: '1' }, isTTY: true })).toBe(false);
    expect(supportsHyperlinks({ env: { TERM_PROGRAM: 'Apple_Terminal' }, isTTY: true })).toBe(false);
    expect(supportsHyperlinks({ env: { WT_SESSION: 'x' }, isTTY: false })).toBe(false);
    expect(supportsHyperlinks({ env: { FORCE_HYPERLINK: '1' }, isTTY: false })).toBe(true);
    expect(supportsHyperlinks({ env: { FORCE_HYPERLINK: '0', WT_SESSION: 'x' }, isTTY: true })).toBe(false);
  });
});

describe('S6.2 AC3: only the last block re-renders while streaming', () => {
  it('re-renders one block per streamed chunk', async () => {
    const { theme } = loadTheme('samcode-dark', { depth: 'none', background: 'dark' });
    const value = themeContextValue(theme);
    const view = (text: string) => (
      <ThemeProvider value={value}>
        <Markdown text={text} width={80} />
      </ThemeProvider>
    );
    const base = '# Title\n\nFirst paragraph.\n\n- a\n- b\n\nStreaming';
    const inst = render(view(base), {
      stdout: new FakeStdout() as unknown as NodeJS.WriteStream,
      stdin: new FakeStdin() as unknown as NodeJS.ReadStream,
      patchConsole: false,
    });
    await tick();
    const before = renderStats.blocks;
    let text = base;
    for (const chunk of [' text', ' keeps', ' coming']) {
      text += chunk;
      inst.rerender(view(text));
      await tick(5);
    }
    inst.unmount();
    // 3 chunks → 3 renders of the last block; the first 3 blocks are not rendered again.
    expect(renderStats.blocks - before).toBe(3);
  });
});
