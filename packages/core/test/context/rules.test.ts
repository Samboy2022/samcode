import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentRunner,
  appendMemoryToRulesFile,
  initAgentsFile,
  isAlwaysApplyMdc,
  RulesLoader,
  Session,
  SessionManager,
  StubPermissionEngine,
} from '../../src/index.js';
import { MockLanguageModel, text, toolCall } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-rules-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Task 5.2 — RulesLoader and /init (S8.2)', () => {
  it('AC1: loads global → project root → cwd in canonical order and filters always-apply .mdc', () => {
    const configDir = tempDir();
    const projectDir = tempDir();
    const sub = join(projectDir, 'packages', 'app');
    mkdirSync(sub, { recursive: true });
    mkdirSync(join(projectDir, '.cursor', 'rules'), { recursive: true });
    mkdirSync(join(projectDir, '.github'), { recursive: true });

    writeFileSync(join(configDir, 'AGENTS.md'), 'GLOBAL_RULE');
    writeFileSync(join(projectDir, 'AGENTS.md'), 'ROOT_AGENTS');
    writeFileSync(join(projectDir, 'CLAUDE.md'), 'ROOT_CLAUDE');
    writeFileSync(join(projectDir, '.cursorrules'), 'ROOT_CURSOR');
    writeFileSync(
      join(projectDir, '.cursor', 'rules', 'always.mdc'),
      '---\ndescription: Always\nalwaysApply: true\n---\nMDC_ALWAYS',
    );
    writeFileSync(
      join(projectDir, '.cursor', 'rules', 'scoped.mdc'),
      '---\ndescription: Scoped\nglobs: "*.ts"\nalwaysApply: false\n---\nMDC_SCOPED',
    );
    writeFileSync(join(projectDir, '.github', 'copilot-instructions.md'), 'COPILOT_RULE');
    writeFileSync(join(sub, 'AGENTS.md'), 'SUB_AGENTS');

    expect(isAlwaysApplyMdc('---\nalwaysApply: true\n---\nhi')).toBe(true);
    expect(isAlwaysApplyMdc('---\nalwaysApply: false\n---\nhi')).toBe(false);

    const loader = new RulesLoader({ projectDir, cwd: sub, configDir, trusted: true });
    const loaded = loader.load();
    expect(loaded.truncated).toBe(false);
    expect(loaded.untrusted).toBe(false);

    const order = [
      'GLOBAL_RULE',
      'ROOT_AGENTS',
      'ROOT_CLAUDE',
      'ROOT_CURSOR',
      'MDC_ALWAYS',
      'COPILOT_RULE',
      'SUB_AGENTS',
    ];
    let last = -1;
    for (const marker of order) {
      const idx = loaded.text.indexOf(marker);
      expect(idx).toBeGreaterThan(last);
      last = idx;
    }
    expect(loaded.text).not.toContain('MDC_SCOPED');
  });

  it('AC1: expands @import up to depth 3, prevents cycles and blocks escapes outside project', () => {
    const outside = tempDir();
    writeFileSync(join(outside, 'secret.txt'), 'OUTSIDE_SECRET');

    const projectDir = tempDir();
    writeFileSync(join(projectDir, 'AGENTS.md'), 'L0\n@import d1.md\n@import ../outside/secret.txt\n');
    writeFileSync(join(projectDir, 'd1.md'), 'L1\n@import d2.md\n');
    writeFileSync(join(projectDir, 'd2.md'), 'L2\n@import d3.md\n');
    writeFileSync(join(projectDir, 'd3.md'), 'L3\n@import d4.md\n');
    writeFileSync(join(projectDir, 'd4.md'), 'L4_TOO_DEEP');

    const loaded = new RulesLoader({ projectDir }).load();
    expect(loaded.text).toContain('L0');
    expect(loaded.text).toContain('L1');
    expect(loaded.text).toContain('L2');
    expect(loaded.text).toContain('L3');
    expect(loaded.text).not.toContain('L4_TOO_DEEP');
    expect(loaded.text).not.toContain('OUTSIDE_SECRET');
    expect(loaded.text).toContain('outside root');
  });

  it('enforces 8k-token rules budget with truncation warning and labels untrusted folders', () => {
    const projectDir = tempDir();
    writeFileSync(join(projectDir, 'AGENTS.md'), 'x'.repeat(40_000));

    const loaded = new RulesLoader({ projectDir, trusted: false }).load();
    expect(loaded.truncated).toBe(true);
    expect(loaded.untrusted).toBe(true);
    expect(loaded.warning).toContain('8,000-token budget');
    expect(loaded.text).toContain('Untrusted folder');
    expect(loaded.text).toContain('truncated');
  });

  it('AC2: lazily loads nested AGENTS.md when a file inside that subfolder is read', async () => {
    const projectDir = tempDir();
    const nestedDir = join(projectDir, 'services', 'billing');
    mkdirSync(nestedDir, { recursive: true });
    writeFileSync(join(nestedDir, 'AGENTS.md'), 'BILLING_RULE: use integer kobo');
    writeFileSync(join(nestedDir, 'charge.ts'), 'export const charge = () => 1;\n');

    const rulesLoader = new RulesLoader({ projectDir });
    const mock = new MockLanguageModel([
      toolCall('read', { path: 'services/billing/charge.ts' }),
      text('Read charge.ts following billing rules.'),
    ]);
    const session = Session.create(
      { id: 'ses_nested', cwd: projectDir, createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
      { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: projectDir,
      rulesLoader,
    });

    const res = await runner.runTurn(
      session,
      { parts: [{ type: 'text', text: 'check charge.ts' }] },
      new AbortController().signal,
    );
    expect(res.state).toBe('done');
    expect(
      session.messages.some((m) => m.role === 'system_note' && JSON.stringify(m.parts).includes('nested rules')),
    ).toBe(true);
    // Second step prompt should include the lazily discovered nested AGENTS.md
    const secondPrompt = JSON.stringify(mock.calls[1]?.prompt ?? []);
    expect(secondPrompt).toContain('BILLING_RULE: use integer kobo');
  });

  it('AC3: /init runs explore sub-agent and writes starter AGENTS.md', async () => {
    const projectDir = tempDir();
    const sessionsDir = tempDir();
    writeFileSync(join(projectDir, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'vitest' } }));

    const sessions = new SessionManager({ dir: sessionsDir, cwd: projectDir, samcodeVersion: '0.1.0' });
    const mock = new MockLanguageModel([
      toolCall('read', { path: 'package.json' }),
      text('```markdown\n# AGENTS.md\n\n## Commands\n- `bun run test`\n```'),
    ]);
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: projectDir,
    });

    const result = await initAgentsFile({
      cwd: projectDir,
      runner,
      sessions,
      model: 'anthropic/claude-sonnet-5-5',
      parentSessionId: 'ses_parent',
    });

    expect(result.path).toBe(join(projectDir, 'AGENTS.md'));
    const written = readFileSync(result.path, 'utf8');
    expect(written).toContain('# AGENTS.md');
    expect(written).toContain('bun run test');
    const child = sessions.load(result.sessionId);
    expect(child.agent).toBe('explore');
    expect(child.parentId).toBe('ses_parent');
  });

  it('AC4: # memory appends lines to the chosen rules file', () => {
    const projectDir = tempDir();
    const file = join(projectDir, 'AGENTS.md');
    appendMemoryToRulesFile(file, 'Always use Pest for PHP tests');
    appendMemoryToRulesFile(file, 'Prefer strict TypeScript');
    const content = readFileSync(file, 'utf8');
    expect(content).toContain('- Always use Pest for PHP tests');
    expect(content).toContain('- Prefer strict TypeScript');
  });
});
