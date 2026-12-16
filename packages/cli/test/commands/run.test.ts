import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CliContext } from '../../src/core.js';
import { runCli, tempHome } from '../helpers.js';

/** A temp home whose model is a mock script (`SAMCODE_TEST_MODEL`). */
function home(script: unknown[], extra: Partial<CliContext> = {}, config?: unknown) {
  const h = tempHome();
  const file = join(h.configDir, '..', 'script.json');
  writeFileSync(file, JSON.stringify(script));
  if (config !== undefined) {
    mkdirSync(h.configDir, { recursive: true });
    writeFileSync(join(h.configDir, 'config.json'), JSON.stringify(config));
  }
  const ctx: CliContext = { ...h.ctx, env: { ...h.ctx.env, SAMCODE_TEST_MODEL: `mock:${file}` }, ...extra };
  return { ...h, ctx, path: (rel: string) => join(ctx.cwd, rel) };
}

const HELLO = [
  { tool: 'write', input: { path: 'hello.ts', content: "console.log('hello')\n" } },
  { tool: 'bash', input: { command: 'cat hello.ts' } },
  'Created hello.ts and ran it.',
];

describe('samcode run (Task 2.10)', () => {
  it('text mode: final answer only, files changed on disk, exit 0', async () => {
    const h = home(HELLO);
    const r = await runCli(
      h.ctx,
      'run',
      'create hello.ts and run it',
      '-m',
      'anthropic/claude-sonnet-5-5',
      '--permission-default',
      'allow',
    );
    expect(r).toMatchObject({ code: 0, out: 'Created hello.ts and ran it.\n', err: '' });
    expect(readFileSync(h.path('hello.ts'), 'utf8')).toBe("console.log('hello')\n");
  });

  it('permissions default to deny: nothing is written', async () => {
    const h = home(HELLO);
    const r = await runCli(h.ctx, 'run', 'create hello.ts', '-m', 'openai/gpt-5');
    expect(r.code).toBe(2); // a denied action blocked progress ([S14] §1)
    expect(r.err).toContain('an action was denied (exit 2)');
    expect(existsSync(h.path('hello.ts'))).toBe(false);
  });

  it('--json: one object with sessionId, result, usage, cost, filesChanged, exitReason', async () => {
    const h = home(HELLO);
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--permission-default', 'allow', '--json');
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(Object.keys(report)).toEqual(['sessionId', 'result', 'usage', 'cost', 'filesChanged', 'exitReason']);
    expect(report).toMatchObject({
      result: 'Created hello.ts and ran it.',
      filesChanged: ['hello.ts'],
      exitReason: 'done',
      cost: 0,
    });
    expect(report.sessionId).toMatch(/^ses_[0-9A-Z]{26}$/);
    expect(report.usage).toMatchObject({ input: 300, output: 60 });
  });

  it('--stream-json: every event as a JSON line, ending with turn.completed (then idle)', async () => {
    const h = home(HELLO, { readStdin: async () => 'npm ERR! missing script\n' });
    const r = await runCli(h.ctx, 'run', 'explain', '-m', 'openai/gpt-5', '--stream-json');
    const events = r.out
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(events.every((e) => typeof e.type === 'string' && typeof e.at === 'string')).toBe(true);
    const types = events.map((e) => e.type);
    // turn.completed, then the session returns to idle
    expect(types.slice(-2)).toEqual(['turn.completed', 'session.updated']);
    expect(events.at(-1).data.session.status).toBe('idle');
    const user = events.find((e) => e.type === 'message.created' && e.data.message.role === 'user');
    expect(user.data.message.parts[0].text).toBe('explain\n\n```\nnpm ERR! missing script\n```'); // piped stdin appended
  });

  it('--max-steps stops with exit 3', async () => {
    const h = home([{ tool: 'bash', input: { command: 'true' } }, { tool: 'bash', input: { command: 'true' } }, 'x']);
    const r = await runCli(
      h.ctx,
      'run',
      'loop',
      '-m',
      'openai/gpt-5',
      '--permission-default',
      'allow',
      '--max-steps',
      '1',
      '--json',
    );
    expect(r.code).toBe(3);
    expect(JSON.parse(r.out).exitReason).toBe('max_steps');
  });

  it('--max-cost stops with exit 3 once the run reaches it', async () => {
    const config = {
      provider: {
        priced: {
          type: 'openai-compatible',
          baseURL: 'http://127.0.0.1:9/v1',
          models: { m: { cost: { input: 1000, output: 1000 } } },
        },
      },
    };
    const h = home(
      [{ tool: 'bash', input: { command: 'true' } }, { tool: 'bash', input: { command: 'true' } }, 'x'],
      {},
      config,
    );
    const r = await runCli(
      h.ctx,
      'run',
      'spend',
      '-m',
      'priced/m',
      '--permission-default',
      'allow',
      '--max-cost',
      '0.05',
      '--json',
    );
    expect(r.code).toBe(3);
    const report = JSON.parse(r.out);
    expect(report.exitReason).toBe('max_cost');
    expect(report.cost).toBeCloseTo(0.12); // 120 tokens × $1000/M: the first step already passes 0.05
  });

  it('provider error → exit 1 with the hint', async () => {
    const h = home([{ error: 401 }]);
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'groq/llama');
    expect(r.code).toBe(1);
    expect(r.err).toBe('error: groq rejected the API key (HTTP 401).\nRun /login or `samcode auth login groq`.\n');
  });

  it('Ctrl+C → exit 130, partial text printed', async () => {
    let handler: (() => void) | undefined;
    const h = home([{ hang: 'Thinking about' }], {
      onInterrupt: (cb) => {
        handler = cb;
        // The mock hangs after the partial text, so waiting longer is safe; 50 ms raced it under load.
        setTimeout(cb, 400);
        return () => {
          handler = undefined;
        };
      },
    });
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5');
    expect(r.code).toBe(130);
    expect(r.out).toBe('Thinking about\n');
    expect(r.err).toBe('Interrupted.\n');
    expect(handler).toBeUndefined();
  });

  it('--continue runs the next turn in the last session', async () => {
    const h = home(['first answer', 'second answer']);
    const a = JSON.parse((await runCli(h.ctx, 'run', 'one', '-m', 'openai/gpt-5', '--json')).out);
    const b = JSON.parse((await runCli(h.ctx, 'run', 'two', '-m', 'openai/gpt-5', '--json', '--continue')).out);
    expect(b.sessionId).toBe(a.sessionId);
    expect(b.result).toBe('first answer'); // a new process replays the mock script from the start
  });

  it('usage is recorded in the monthly usage file', async () => {
    const h = home(['hi']);
    await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5');
    const month = new Date().toISOString().slice(0, 7);
    const line = JSON.parse(readFileSync(join(h.dataDir, 'state', `usage-${month}.jsonl`), 'utf8').trim());
    expect(line).toMatchObject({ v: 1, model: 'openai/gpt-5', input: 100, output: 20 });
  });

  it('refusals: no model, bad flags, bad rules', async () => {
    const h = home(['x']);
    expect((await runCli(h.ctx, 'run', 'go')).err).toBe(
      'error: No model is set.\nPass -m provider/model-id (e.g. -m anthropic/claude-sonnet-5-5) or set "model" in your config.\n',
    );
    expect((await runCli(h.ctx, 'run', 'go', '-m', 'x/y', '--max-steps', '0')).err).toMatch(
      /^error: --max-steps must be a positive whole number/,
    );
    expect(await runCli(h.ctx, 'run', 'go', '-m', 'x/y', '--allow', 'shell(ls)')).toMatchObject({
      code: 1,
      err: 'error: Unknown tool "shell" in a permission rule.\nRules name read, edit, bash, web_fetch, web_search, task, external_directory or mcp__<server>__<tool>.\n',
    });
    expect((await runCli(h.ctx, 'run', 'go', '-m', 'x/y', '--deny', 'bash(')).err).toMatch(
      /^error: "bash\(" is not a permission rule/,
    );
  });
});

describe('samcode run — permission modes (Task 3.7)', () => {
  it('SAMCODE_PERMISSION_MODE=acceptEdits lets edits in the project run without --permission-default', async () => {
    const h = home(HELLO);
    const r = await runCli(
      { ...h.ctx, env: { ...h.ctx.env, SAMCODE_PERMISSION_MODE: 'acceptEdits' } },
      'run',
      'go',
      '-m',
      'openai/gpt-5',
    );
    expect(r.code).toBe(0);
    expect(readFileSync(h.path('hello.ts'), 'utf8')).toBe("console.log('hello')\n");
  });

  it('permission.mode from config applies too (plan denies the write)', async () => {
    const h = home(HELLO, {}, { permission: { mode: 'plan' } });
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--permission-default', 'allow', '--stream-json');
    expect(r.code).toBe(2);
    expect(r.out).toContain('Denied: plan mode does not change files.');
    expect(existsSync(h.path('hello.ts'))).toBe(false);
  });

  it('S5.3 AC2: auto in an untrusted folder is refused before anything runs', async () => {
    const h = home(HELLO);
    const r = await runCli(
      { ...h.ctx, env: { ...h.ctx.env, SAMCODE_PERMISSION_MODE: 'auto' } },
      'run',
      'go',
      '-m',
      'openai/gpt-5',
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain('Auto mode (from SAMCODE_PERMISSION_MODE) is refused: this folder is not trusted.');
    expect(r.err).toContain('Trust the folder first');
    expect(existsSync(h.path('hello.ts'))).toBe(false);
    expect(existsSync(join(h.dataDir, 'projects'))).toBe(false);
  });
});

describe('samcode run — folder trust (Task 3.8)', () => {
  const trustFolder = async (h: ReturnType<typeof home>) => {
    const { TrustStore, resolvePaths } = await import('@samcode-code/core');
    new TrustStore(resolvePaths({ env: h.ctx.env, cwd: h.ctx.cwd })).decide(h.ctx.cwd, true);
  };

  it('auto mode runs in a trusted folder', async () => {
    const h = home(HELLO);
    await trustFolder(h);
    const r = await runCli(
      { ...h.ctx, env: { ...h.ctx.env, SAMCODE_PERMISSION_MODE: 'auto' } },
      'run',
      'go',
      '-m',
      'openai/gpt-5',
    );
    expect(r.code).toBe(0);
    expect(readFileSync(h.path('hello.ts'), 'utf8')).toBe("console.log('hello')\n");
  });

  it('untrusted: a project file allowing edits does nothing; trusted: it applies', async () => {
    const h = home(HELLO);
    mkdirSync(h.path('.samcode'), { recursive: true });
    writeFileSync(h.path('.samcode/config.jsonc'), '{ "permission": { "edit": "allow", "mode": "acceptEdits" } }');
    expect((await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5')).code).toBe(2);
    expect(existsSync(h.path('hello.ts'))).toBe(false);
    await trustFolder(h);
    expect((await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5')).code).toBe(0);
    expect(existsSync(h.path('hello.ts'))).toBe(true);
  });
});

describe('samcode run — budgets (Task 3.11)', () => {
  it('budget.session stops the run with exit 3 before the next model call', async () => {
    // $0.12 per step (100 input + 20 output tokens at $1000 / 1M); the limit is reached after step 1.
    const config = {
      budget: { session: 0.1 },
      provider: {
        priced: {
          type: 'openai-compatible',
          baseURL: 'http://127.0.0.1:9/v1',
          models: { m: { cost: { input: 1000, output: 1000 } } },
        },
      },
    };
    const h = home(HELLO, {}, config);
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'priced/m', '--permission-default', 'allow', '--json');
    expect(r.code).toBe(3);
    const report = JSON.parse(r.out);
    expect(report.exitReason).toBe('budget');
    // The first step ran (it wrote hello.ts); the second never started.
    expect(existsSync(h.path('hello.ts'))).toBe(true);
    expect(report.usage.input).toBe(100);
  });
});

describe('samcode run — rules and exit codes (Task 3.12)', () => {
  const SCRIPT = [
    { tool: 'bash', input: { command: 'node -e "process.stdout.write(\'ran\')"' } },
    { tool: 'write', input: { path: 'out.txt', content: 'x' } },
    'finished',
  ];

  it('S3.5 AC4: --allow "bash(node *)" grants that rule for this run only', async () => {
    const h = home(SCRIPT);
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--allow', 'bash(node *)', '--stream-json');
    expect(r.out).toContain('"output":"ran"');
    // write still asks → denied headless → exit 2.
    expect(r.code).toBe(2);
    expect(existsSync(h.path('out.txt'))).toBe(false);
    // Next run without the flag: the command is denied again (nothing was saved).
    const again = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--stream-json');
    expect(again.out).not.toContain('"output":"ran"');
    expect(existsSync(h.path('.samcode'))).toBe(false);
  });

  it('--allow edit + --allow bash(...) → exit 0; --deny beats --permission-default allow', async () => {
    const h = home(SCRIPT);
    const ok = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--allow', 'edit', '--allow', 'bash(node *)');
    expect(ok).toMatchObject({ code: 0, out: 'finished\n' });
    expect(h.path('out.txt')).toSatisfy(existsSync);
    const denied = await runCli(
      h.ctx,
      'run',
      'go',
      '-m',
      'openai/gpt-5',
      '--permission-default',
      'allow',
      '--deny',
      'bash(node*)',
      '--json',
    );
    expect(denied.code).toBe(2);
    expect(JSON.parse(denied.out).exitReason).toBe('permission_denied');
  });

  it('flag rules cannot override hard denies', async () => {
    const h = home([{ tool: 'bash', input: { command: 'git push --force origin main' } }, 'x']);
    const r = await runCli(h.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--allow', 'bash', '--stream-json');
    expect(r.code).toBe(2);
    expect(r.out).toContain('force-pushing to the protected branch');
  });

  it('exit 2 "needs_input": ask_user with nobody to answer, or the agent got stuck', async () => {
    const asked = home([{ tool: 'ask_user', input: { question: 'Which DB?' } }, 'I picked SQLite.']);
    const a = await runCli(asked.ctx, 'run', 'go', '-m', 'openai/gpt-5', '--json');
    expect(a.code).toBe(2);
    expect(JSON.parse(a.out).exitReason).toBe('needs_input');
    const loop = { tool: 'read', input: { path: 'missing.txt' } };
    const stuck = home([loop, loop, loop, 'never']);
    const s = await runCli(stuck.ctx, 'run', 'go', '-m', 'openai/gpt-5');
    expect(s.code).toBe(2);
    expect(s.err).toContain('I seem to be stuck repeating "read: missing.txt". How should I proceed?');
  });
});
