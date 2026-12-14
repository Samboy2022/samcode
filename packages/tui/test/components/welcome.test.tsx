import { renderToString } from 'ink';
import { describe, expect, it } from 'vitest';
import { Welcome } from '../../src/components/Welcome.js';
import { wordmark } from '../../src/components/wordmark.js';
import { ThemeProvider, themeContextValue } from '../../src/theme/context.js';
import { loadTheme } from '../../src/theme/engine.js';
import { plain } from '../helpers.js';

const INFO = {
  version: '0.4.0',
  model: 'openrouter/deepseek/deepseek-v4-flash',
  modelName: 'DeepSeek V4 Flash',
  provider: 'OpenRouter',
  effort: 'high',
};

function draw(width: number, ui: { asciiOnly?: boolean; plain?: boolean } = {}, info: object = INFO) {
  const { theme } = loadTheme('samcode-dark', { depth: 'none', background: 'dark' });
  return plain(
    renderToString(
      <ThemeProvider value={themeContextValue(theme, ui)}>
        <Welcome info={info} project="samcode" branch="main" cwd="/work/samcode" agent="build" width={width} />
      </ThemeProvider>,
      { columns: width },
    ),
  );
}

describe('welcome box', () => {
  it('draws the 4-row SAMCODE wordmark with the star in a box with the session summary', () => {
    const out = draw(80);
    const lines = out.split('\n');
    expect(lines[0]).toMatch(/^╭─+╮$/);
    expect(out).toContain('✦');
    const logo = lines.filter((l) => /[█▀▄]/.test(l));
    expect(logo).toHaveLength(4);
    // The star sits on the logo's second row, left of the letters.
    expect(logo[1]).toMatch(/│\s+✦\s+[█▀▄]/);
    for (const s of [
      'v0.4.0',
      'the open-source coding agent',
      'DeepSeek V4 Flash',
      'openrouter/deepseek/deepseek-v4-flash',
      'OpenRouter',
      'high',
      'build',
      'samcode · main',
      '/ for commands',
    ])
      expect(out).toContain(s);
    expect(lines.filter((l) => l.trim()).at(-1)).toMatch(/^╰─+╯$/);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(80);
  });

  it('falls back to the one-line wordmark when narrow, and to # in ASCII mode', () => {
    const narrow = draw(40);
    expect(narrow).not.toMatch(/[█▀▄]/);
    expect(narrow).toContain('✦ samcode');
    const ascii = draw(80, { asciiOnly: true });
    expect(ascii).toContain('####');
    expect(ascii).not.toMatch(/[█▀▄]/);
  });

  it('shows defaults when no model or effort is set', () => {
    const out = draw(80, {}, { version: '0.4.0' });
    expect(out).toMatch(/Effort\s+default/);
    expect(out).toContain('no model');
  });

  it('wordmark rows have equal width', () => {
    const m = wordmark();
    expect(new Set(m.sam.map((r) => r.length)).size).toBe(1);
    expect(new Set(m.code.map((r) => r.length)).size).toBe(1);
    // About 30 % smaller than the first 5 × 43 version.
    expect(m.sam).toHaveLength(4);
    expect(m.width * 4).toBeLessThanOrEqual(0.7 * 5 * 43);
  });
});
