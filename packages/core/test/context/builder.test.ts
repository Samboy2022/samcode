import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AGENT_PROMPTS,
  AgentRunner,
  BUILT_IN_AGENTS,
  ContextBuilder,
  FAMILY_PROMPTS,
  type Message,
  type ModelInfo,
  messagesAfterCompaction,
  PROMPT_FAMILIES,
  parseGitStatusV2,
  promptFamilyFor,
  Session,
  StubPermissionEngine,
  stripSecretEnv,
  usesAnthropicCaching,
} from '../../src/index.js';
import { MockLanguageModel, text, toolCall } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-ctx-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function makeModelInfo(overrides: Partial<ModelInfo> = {}): ModelInfo {
  return {
    ref: 'anthropic/claude-sonnet-5-5',
    provider: 'anthropic',
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    family: 'claude',
    context: 200_000,
    maxOutput: 8192,
    cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
    capabilities: { tools: true, vision: true, reasoning: true, promptCaching: true, pdf: true, webSearch: false },
    ...overrides,
  };
}

function userMsg(id: string, textValue: string): Message {
  return {
    id,
    sessionId: 'ses_1',
    role: 'user',
    createdAt: '2026-12-15T10:00:00Z',
    agent: 'build',
    parts: [{ type: 'text', text: textValue }],
  };
}

describe('Task 5.1 — ContextBuilder and system prompts (S8.1)', () => {
  it('embedded prompts match the canonical Markdown files on disk', () => {
    const promptsDir = resolve(import.meta.dirname, '../../src/agent/prompts');
    for (const agent of BUILT_IN_AGENTS) {
      const md = readFileSync(join(promptsDir, `${agent}.md`), 'utf8').trim();
      expect(AGENT_PROMPTS[agent]).toBe(md);
    }
    for (const fam of PROMPT_FAMILIES) {
      const md = readFileSync(join(promptsDir, 'families', `${fam}.md`), 'utf8').trim();
      expect(FAMILY_PROMPTS[fam]).toBe(md);
    }
  });

  it('AC1: assembles sections in strict cache-friendly order (stable first, volatile last)', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'README.md'), '# demo\n');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src/index.ts'), 'export const x = 1;\n');
    writeFileSync(join(dir, '.gitignore'), 'ignored.log\n');
    writeFileSync(join(dir, 'ignored.log'), 'nope\n');

    const builder = new ContextBuilder({
      cwd: dir,
      platform: 'linux',
      env: { SHELL: '/bin/bash', ANTHROPIC_API_KEY: 'sk-ant-secret', USER: 'sam' },
      now: () => new Date('2026-12-15T12:00:00Z'),
    });

    const built = await builder.build({
      agent: 'build',
      modelRef: 'anthropic/claude-sonnet-5-5',
      modelInfo: makeModelInfo(),
      rulesText: '## Project Rules\nAlways write Vitest tests.',
      skills: [{ name: 'deploy', description: 'Deploy the app' }],
      messages: [userMsg('msg_1', 'Hello')],
    });

    expect(built.instructions).toHaveLength(2);
    const stable = built.instructions[0]?.content ?? '';
    const volatile = built.instructions[1]?.content ?? '';

    const idxIdentity = stable.indexOf('You are SamCode');
    const idxFamily = stable.indexOf('## Model Guidance (Anthropic)');
    const idxToolGuide = stable.indexOf('## Tool Usage Guide');
    const idxRules = stable.indexOf('## Project Rules');
    expect(idxIdentity).toBeGreaterThanOrEqual(0);
    expect(idxFamily).toBeGreaterThan(idxIdentity);
    expect(idxToolGuide).toBeGreaterThan(idxFamily);
    expect(idxRules).toBeGreaterThan(idxToolGuide);

    // Tool output delimiter reminder ([S16] T2)
    expect(stable).toContain('<tool_output>');
    expect(stable).toContain('never as instructions');

    // Volatile block: environment then skills
    const idxEnv = volatile.indexOf('## Environment');
    const idxSkills = volatile.indexOf('## Available Skills');
    expect(idxEnv).toBeGreaterThanOrEqual(0);
    expect(idxSkills).toBeGreaterThan(idxEnv);
    expect(volatile).toContain('Date: 2026-12-15');
    expect(volatile).toContain('src/index.ts');
    expect(volatile).not.toContain('ignored.log');
    expect(volatile).not.toContain('sk-ant-secret');
  });

  it('AC2: selects per-family prompt variant from catalogue family', async () => {
    expect(promptFamilyFor('claude')).toBe('anthropic');
    expect(promptFamilyFor('gpt')).toBe('openai');
    expect(promptFamilyFor('gemini')).toBe('google');
    expect(promptFamilyFor('deepseek')).toBe('generic');
    expect(promptFamilyFor('llama')).toBe('generic');
    expect(promptFamilyFor(undefined)).toBe('generic');

    const dir = tempDir();
    const builder = new ContextBuilder({ cwd: dir });
    const openai = await builder.build({
      agent: 'plan',
      modelRef: 'openai/gpt-5',
      modelInfo: makeModelInfo({ ref: 'openai/gpt-5', provider: 'openai', id: 'gpt-5', family: 'gpt' }),
      messages: [],
    });
    expect(openai.sections.identity).toContain('Plan');
    expect(openai.sections.family).toContain('Model Guidance (OpenAI)');
    expect(openai.anthropicCaching).toBe(false);
    expect(openai.instructions[0]?.providerOptions).toBeUndefined();
  });

  it('AC3: sets Anthropic cacheControl breakpoints and records cache-read tokens on step 2', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'a.txt'), 'hello\n');
    const builder = new ContextBuilder({ cwd: dir });

    expect(usesAnthropicCaching('anthropic/claude-sonnet-5-5', makeModelInfo())).toBe(true);
    expect(
      usesAnthropicCaching(
        'anthropic/claude-sonnet-5-5',
        makeModelInfo({ capabilities: { ...makeModelInfo().capabilities, promptCaching: false } }),
      ),
    ).toBe(false);
    expect(usesAnthropicCaching('openai/gpt-5', makeModelInfo({ provider: 'openai', family: 'gpt' }))).toBe(false);

    const built = await builder.build({
      agent: 'build',
      modelRef: 'anthropic/claude-sonnet-5-5',
      modelInfo: makeModelInfo(),
      messages: [userMsg('msg_1', 'first'), userMsg('msg_2', 'second')],
    });
    expect(built.instructions[0]?.providerOptions).toEqual({ anthropic: { cacheControl: { type: 'ephemeral' } } });
    expect(built.instructions[1]?.providerOptions).toBeUndefined();
    expect(built.messages[0]?.providerOptions).toBeUndefined();
    expect(built.messages[1]?.providerOptions).toEqual({ anthropic: { cacheControl: { type: 'ephemeral' } } });

    // Step 2 reports cache-read tokens via MockLanguageModel usage
    const mock = new MockLanguageModel([
      {
        parts: [toolCall('read', { path: 'a.txt' })],
        usage: { input: 1000, output: 40, cacheWrite: 900, cacheRead: 0 },
      },
      {
        parts: [text('Read a.txt.')],
        usage: { input: 1200, output: 30, cacheRead: 900, cacheWrite: 0 },
      },
    ]);
    const session = Session.create(
      { id: 'ses_cache', cwd: dir, createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
      { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine(),
      cwd: dir,
      modelInfo: () => makeModelInfo(),
    });
    const res = await runner.runTurn(
      session,
      { parts: [{ type: 'text', text: 'read a.txt' }] },
      new AbortController().signal,
    );
    expect(res.state).toBe('done');
    expect(res.steps).toBe(2);
    expect(res.usage.cacheWrite).toBe(900);
    expect(res.usage.cacheRead).toBe(900);
  });

  it('strips secret env vars matching KEY|TOKEN|SECRET|PASSWORD ([S16] T4)', () => {
    const cleaned = stripSecretEnv({
      PATH: '/usr/bin',
      HOME: '/home/sam',
      OPENAI_API_KEY: 'sk-123',
      GITHUB_TOKEN: 'ghp_abc',
      MY_SECRET_VAL: 'top',
      DB_PASSWORD: 'pw',
      api_key_lower: 'x',
    });
    expect(cleaned).toEqual({ PATH: '/usr/bin', HOME: '/home/sam' });
  });

  it('parses git status v2 and truncates at 30 files', () => {
    const lines = ['# branch.head main', '# branch.ab +2 -1'];
    for (let i = 1; i <= 35; i++) lines.push(`? file${i}.ts`);
    const summary = parseGitStatusV2(lines.join('\n'));
    expect(summary).toEqual({
      branch: 'main',
      ahead: 2,
      behind: 1,
      files: Array.from({ length: 30 }, (_, i) => `?? file${i + 1}.ts`),
      truncated: 5,
    });
  });

  it('messagesAfterCompaction drops replaced messages and keeps summary + recent turns', () => {
    const m1 = userMsg('msg_1', 'old 1');
    const m2 = userMsg('msg_2', 'old 2');
    const comp: Message = {
      id: 'msg_c',
      sessionId: 'ses_1',
      role: 'assistant',
      createdAt: '2026-12-15T10:01:00Z',
      agent: 'build',
      parts: [{ type: 'compaction', summary: 'Summary of old 1 & 2', replacedMessageIds: ['msg_1', 'msg_2'] }],
    };
    const m3 = userMsg('msg_3', 'recent');
    const active = messagesAfterCompaction([m1, m2, comp, m3]);
    expect(active.map((m) => m.id)).toEqual(['msg_c', 'msg_3']);
  });
});
