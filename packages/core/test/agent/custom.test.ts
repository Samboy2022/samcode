import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  draftCustomAgent,
  isToolAllowedForAgent,
  loadCustomAgents,
  parseCustomAgentMarkdown,
} from '../../src/index.js';
import { MockLanguageModel, text } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-custom-agent-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const SAMPLE_MD = `---
name: laravel-architect
description: Plans and builds Laravel features
mode: primary
model: anthropic/claude-sonnet-5-5
temperature: 0.2
tools: { bash: true, web_fetch: false }
permission:
  edit: ask
  bash: { "php artisan test*": allow, "composer require *": ask, "*": ask }
color: "#E8C07D"
---
You are a senior Laravel engineer. Always write Pest tests.
`;

describe('Task 6.2 — Custom agents from Markdown (S10.2)', () => {
  it('AC1: parses and validates front-matter fields and warns on unknown keys/tools', () => {
    const res = parseCustomAgentMarkdown(SAMPLE_MD, '/repo/.samcode/agents/laravel-architect.md', {
      source: 'project',
      trusted: true,
    });
    expect(res.warnings).toEqual([]);
    expect(res.agent.name).toBe('laravel-architect');
    expect(res.agent.description).toBe('Plans and builds Laravel features');
    expect(res.agent.mode).toBe('primary');
    expect(res.agent.model).toBe('anthropic/claude-sonnet-5-5');
    expect(res.agent.temperature).toBe(0.2);
    expect(res.agent.color).toBe('#E8C07D');
    expect(res.agent.prompt).toContain('senior Laravel engineer');
    expect(isToolAllowedForAgent(res.agent, 'bash')).toBe(true);
    expect(isToolAllowedForAgent(res.agent, 'web_fetch')).toBe(false);

    // Unknown keys and tools warn without failing
    const noisy = `---\nname: odd\nextraKey: 123\ntools: { nonexistent_tool: true }\n---\nHi\n`;
    const r2 = parseCustomAgentMarkdown(noisy, '/tmp/odd.md', { source: 'user', trusted: true });
    expect(r2.warnings.some((w) => w.includes('unknown front-matter key "extraKey"'))).toBe(true);
    expect(r2.warnings.some((w) => w.includes('unknown tool "nonexistent_tool"'))).toBe(true);
  });

  it('AC2: project agents that relax permissions in untrusted folders have relaxing rules stripped', () => {
    const projectDir = tempDir();
    const configDir = tempDir();
    mkdirSync(join(projectDir, '.samcode', 'agents'), { recursive: true });
    mkdirSync(join(configDir, 'agents'), { recursive: true });

    writeFileSync(join(projectDir, '.samcode', 'agents', 'laravel.md'), SAMPLE_MD);
    writeFileSync(join(configDir, 'agents', 'helper.md'), '---\ndescription: User helper\n---\nHelp nicely.\n');

    const untrusted = loadCustomAgents({ projectDir, configDir, trusted: false });
    expect(untrusted.agents.map((a) => a.name).sort()).toEqual(['helper', 'laravel-architect']);
    expect(untrusted.warnings.some((w) => w.includes('untrusted folder'))).toBe(true);
    const laravel = untrusted.agents.find((a) => a.name === 'laravel-architect');
    const bashRules = laravel?.permission?.bash;
    // The `allow` rule was stripped; `ask` rules remain
    expect(typeof bashRules === 'object' && bashRules !== null && 'php artisan test*' in bashRules).toBe(false);
    expect(typeof bashRules === 'object' && bashRules !== null && bashRules['*']).toBe('ask');
  });

  it('AC3: draftCustomAgent generates a Markdown agent file with the current model', async () => {
    const mock = new MockLanguageModel([
      text('```markdown\n---\nname: qa-bot\ndescription: Writes Vitest suites\nmode: primary\n---\nWrite tests.\n```'),
    ]);
    const md = await draftCustomAgent({ name: 'qa-bot', purpose: 'Write Vitest tests', model: mock });
    expect(md).toContain('name: qa-bot');
    expect(md).toContain('Write tests.');
    expect(md.startsWith('---')).toBe(true);
  });
});
