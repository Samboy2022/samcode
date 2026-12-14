import { renderToString } from 'ink';
import { describe, expect, it } from 'vitest';
import { lex, Markdown } from '../../src/components/markdown/Markdown.js';
import { ThemeProvider, themeContextValue } from '../../src/theme/context.js';
import { loadTheme } from '../../src/theme/engine.js';
import { plain } from '../helpers.js';

function md(text: string, width = 80, ui: { asciiOnly?: boolean } = {}) {
  const { theme } = loadTheme('samcode-dark', { depth: 'truecolor', background: 'dark' });
  const raw = renderToString(
    <ThemeProvider value={themeContextValue(theme, ui)}>
      <Markdown text={text} width={width} />
    </ThemeProvider>,
    { columns: width },
  );
  return { raw, out: plain(raw) };
}

const REPLY = `## Summary

The fix is **done** and *tested*; see \`src/app.tsx\` and [the docs](https://example.com/docs).

- First **point**
- Second point
  - nested item
1. step one
2. step two

- [x] shipped
- [ ] pending

> Note: keep it short.

| File | Lines |
|---|--:|
| app.tsx | 210 |
| reducer.ts | 260 |

\`\`\`ts
const x = 1;
\`\`\`

---
~~old~~ text`;

describe('Markdown rendering (Task 4.4)', () => {
  it('shows no raw Markdown syntax', () => {
    const { out } = md(REPLY);
    expect(out).not.toContain('**');
    expect(out).not.toMatch(/(^|\s)\*[a-z]/);
    expect(out).not.toContain('##');
    expect(out).not.toContain('`');
    expect(out).not.toContain('~~');
    expect(out).not.toContain('](');
    expect(out).not.toMatch(/^\s*>/m);
  });

  it('renders headings, emphasis, code, links, lists, tasks, quotes, tables, code blocks and rules', () => {
    const { out, raw } = md(REPLY);
    expect(out).toContain('Summary');
    expect(out).toContain('The fix is done and tested; see  src/app.tsx  and the docs');
    expect(out).toContain('(https://example.com/docs)');
    expect(raw).toContain('\u001b[1mdone'); // bold
    expect(raw).toContain('\u001b[3m'); // italic
    expect(out).toMatch(/• First point/);
    expect(out).toMatch(/◦ nested item/);
    expect(out).toMatch(/1\. step one\n\s*2\. step two/);
    expect(out).toContain('☑ shipped');
    expect(out).toContain('☐ pending');
    expect(out).toContain('┃ Note: keep it short.');
    expect(out).toMatch(/File\s+│\s+Lines/);
    expect(out).toMatch(/reducer\.ts\s+│\s+260/);
    expect(out).toMatch(/┌─+┐/);
    expect(out).toMatch(/│\s+ts\s*│/);
    expect(out).toContain('const x = 1;');
    expect(out).toMatch(/─{20,}/);
    expect(out).toContain('old text');
  });

  it('uses ASCII markers in ASCII mode', () => {
    const { out } = md('- a\n- [x] b', 80, { asciiOnly: true });
    expect(out).toMatch(/- a/);
    expect(out).toContain('[x] b');
  });

  it('copes with half-streamed input and keeps earlier blocks stable', () => {
    expect(() => md('Some **bold\n\n```ts\nconst a')).not.toThrow();
    const a = lex('# Title\n\nPara one.\n\nPara tw');
    const b = lex('# Title\n\nPara one.\n\nPara two is longer');
    expect(b[0]?.raw).toBe(a[0]?.raw);
    expect(b.filter((t) => t.type !== 'space')).toHaveLength(a.filter((t) => t.type !== 'space').length);
  });
});
