/**
 * The prompts are edited as Markdown (`prompts/*.md`, `prompts/families/*.md`) but shipped from
 * `prompts/data.json` (bundles and binaries cannot read files next to the code). This test fails when
 * the two disagree, so an edit to a `.md` file is never silently ignored.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = fileURLToPath(new URL('../../src/agent/prompts/', import.meta.url));
const data = JSON.parse(readFileSync(`${dir}data.json`, 'utf8')) as {
  agents: Record<string, string>;
  families: Record<string, string>;
};

describe('prompts/data.json matches the Markdown sources', () => {
  it.each(Object.entries(data.agents))('agent %s', (name, text) => {
    expect(text.trim(), `update data.json from ${name}.md`).toBe(readFileSync(`${dir}${name}.md`, 'utf8').trim());
  });
  it.each(Object.entries(data.families))('family %s', (name, text) => {
    expect(text.trim(), `update data.json from families/${name}.md`).toBe(
      readFileSync(`${dir}families/${name}.md`, 'utf8').trim(),
    );
  });
});
