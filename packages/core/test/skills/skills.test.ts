import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentRunner,
  createSkillTool,
  defaultTools,
  loadSkills,
  Session,
  SkillRegistry,
  StubPermissionEngine,
  ToolRegistry,
} from '../../src/index.js';
import { MockLanguageModel, text, toolCall } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-skills-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Task 6.6 — Skills discovery and skill tool (S11.4)', () => {
  it('AC1–AC2: puts only name + description in system prompt and loads full SKILL.md via skill tool', async () => {
    const projectDir = tempDir();
    const skillDir = join(projectDir, '.samcode', 'skills', 'pest-testing');
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(
      join(skillDir, 'SKILL.md'),
      [
        '---',
        'name: pest-testing',
        'description: Write and run PHP Pest tests cleanly',
        '---',
        '# Pest Testing Guide',
        'SECRET_SKILL_BODY_LINE: Always run ./vendor/bin/pest --parallel.',
      ].join('\n'),
    );

    const skills = new SkillRegistry(loadSkills({ projectDir }));
    expect(skills.index()).toEqual([{ name: 'pest-testing', description: 'Write and run PHP Pest tests cleanly' }]);

    const tools = new ToolRegistry([...defaultTools(), createSkillTool(skills)]);
    const mock = new MockLanguageModel([
      toolCall('skill', { name: 'pest-testing' }),
      text('Loaded Pest testing skill.'),
    ]);
    const session = Session.create(
      { id: 'ses_sk', cwd: projectDir, createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
      { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: projectDir,
      tools,
      skills,
    });

    const turn = await runner.runTurn(
      session,
      { parts: [{ type: 'text', text: 'Write a Pest test' }] },
      new AbortController().signal,
    );
    expect(turn.state).toBe('done');

    // Step 1 prompt contains ONLY name + description, NOT the full body
    const step1 = JSON.stringify(mock.calls[0]?.prompt ?? []);
    expect(step1).toContain('pest-testing');
    expect(step1).toContain('Write and run PHP Pest tests cleanly');
    expect(step1).not.toContain('SECRET_SKILL_BODY_LINE');

    // Step 2 prompt receives the full SKILL.md via the `skill` tool output
    const step2 = JSON.stringify(mock.calls[1]?.prompt ?? []);
    expect(step2).toContain('SECRET_SKILL_BODY_LINE');
  });
});
