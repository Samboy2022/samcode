import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkForkGuard, extractFixInstruction, parseReviewOutput, runAction } from '../src/index.js';

const temps: string[] = [];
function makeTempDir(prefix = 'samcode-action-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function createSandboxRepo(): { repoDir: string; originDir: string } {
  const root = makeTempDir('samcode-action-sandbox-');
  const originDir = join(root, 'origin.git');
  const repoDir = join(root, 'work');
  git(root, ['init', '--bare', originDir]);
  git(root, ['clone', originDir, repoDir]);
  git(repoDir, ['checkout', '-b', 'main']);
  writeFileSync(join(repoDir, 'app.ts'), 'export const answer = 41;\n');
  git(repoDir, ['add', '-A']);
  git(repoDir, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init']);
  git(repoDir, ['push', '-u', 'origin', 'main']);
  return { repoDir, originDir };
}

describe('GitHub Action (Task 7.3 / S12.4)', () => {
  it('AC3: blocks pull_request_target, fork PRs with secrets, and untrusted issue_comment authors', () => {
    const prTarget = checkForkGuard('pull_request_target', {}, { ANTHROPIC_API_KEY: 'sk-ant-123' });
    expect(prTarget.allowed).toBe(false);
    expect(prTarget.reason).toContain('pull_request_target');

    const forkPr = checkForkGuard(
      'pull_request',
      {
        repository: { full_name: 'samcode-code/samcode' },
        pull_request: {
          number: 7,
          head: { repo: { full_name: 'attacker/samcode', fork: true } },
          base: { repo: { full_name: 'samcode-code/samcode' } },
        },
      },
      { ANTHROPIC_API_KEY: 'sk-ant-123' },
    );
    expect(forkPr.allowed).toBe(false);
    expect(forkPr.reason).toContain('fork');

    const untrustedComment = checkForkGuard(
      'issue_comment',
      {
        comment: { body: '/samcode fix', author_association: 'NONE' },
      },
      { ANTHROPIC_API_KEY: 'sk-ant-123' },
    );
    expect(untrustedComment.allowed).toBe(false);

    const sameRepoPr = checkForkGuard(
      'pull_request',
      {
        repository: { full_name: 'samcode-code/samcode' },
        pull_request: {
          number: 8,
          head: { repo: { full_name: 'samcode-code/samcode', fork: false } },
          base: { repo: { full_name: 'samcode-code/samcode' } },
        },
      },
      { ANTHROPIC_API_KEY: 'sk-ant-123' },
    );
    expect(sameRepoPr.allowed).toBe(true);
  });

  it('AC1: review mode posts one summary review and caps inline comments at 20', async () => {
    const dir = makeTempDir();
    const eventPath = join(dir, 'event.json');
    const outputFile = join(dir, 'github_output.txt');
    writeFileSync(
      eventPath,
      JSON.stringify({
        repository: { full_name: 'acme/app', default_branch: 'main' },
        pull_request: {
          number: 42,
          title: 'Add auth middleware',
          head: { sha: 'abc123', repo: { full_name: 'acme/app', fork: false } },
          base: { repo: { full_name: 'acme/app' } },
        },
      }),
    );

    // 25 comments from model must be hard-capped to 20
    const manyComments = Array.from({ length: 25 }, (_, i) => ({
      path: 'src/auth.ts',
      line: i + 1,
      body: `Finding #${i + 1}`,
    }));

    const apiCalls: { url: string; method: string; body?: unknown }[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      apiCalls.push({ url, method, body });
      if (url.endsWith('/pulls/42') && method === 'GET') {
        return new Response('diff --git a/src/auth.ts b/src/auth.ts\n+export const x = 1;\n', { status: 200 });
      }
      if (url.endsWith('/pulls/42/reviews') && method === 'POST') {
        return new Response(JSON.stringify({ id: 999 }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const capturedArgs: string[][] = [];
    const result = await runAction(
      {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_REPOSITORY: 'acme/app',
        GITHUB_TOKEN: 'ghs_test_token',
        GITHUB_OUTPUT: outputFile,
        INPUT_MODE: 'review',
        INPUT_MODEL: 'anthropic/claude-sonnet-5-5',
        INPUT_MAX_COST: '0.50',
        INPUT_MAX_INLINE_COMMENTS: '99',
      },
      {
        cwd: dir,
        fetch: mockFetch,
        runSamCode: async (args) => {
          capturedArgs.push(args);
          return {
            result: JSON.stringify({
              summary: 'Found a few issues in auth middleware.',
              comments: manyComments,
            }),
            exitReason: 'done',
          };
        },
      },
    );

    expect(result.commentsPosted).toBe(20);
    expect(capturedArgs[0]).toContain('--agent');
    expect(capturedArgs[0]).toContain('review');
    expect(capturedArgs[0]).toContain('--max-cost');
    expect(capturedArgs[0]).toContain('0.50');

    const reviewCall = apiCalls.find((c) => c.url.endsWith('/pulls/42/reviews'));
    expect(reviewCall).toBeDefined();
    const reviewBody = reviewCall?.body as { body: string; comments: unknown[] };
    expect(reviewBody.body).toBe('Found a few issues in auth middleware.');
    expect(reviewBody.comments).toHaveLength(20);
    expect(readFileSync(outputFile, 'utf8')).toContain('comments_posted=20');
  });

  it('AC2: fix mode on /samcode fix creates branch, runs headless with --max-cost, pushes to sandbox origin, and opens PR', async () => {
    const { repoDir, originDir } = createSandboxRepo();
    const eventPath = join(repoDir, '.event.json');
    writeFileSync(
      eventPath,
      JSON.stringify({
        repository: { full_name: 'acme/app', default_branch: 'main' },
        issue: { number: 12, title: 'Answer should be 42', body: 'Change 41 to 42 in app.ts.' },
        comment: { body: '/samcode fix please update app.ts', author_association: 'OWNER' },
      }),
    );
    // Keep .event.json out of git status
    writeFileSync(join(repoDir, '.gitignore'), '.event.json\n');
    git(repoDir, ['add', '.gitignore']);
    git(repoDir, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'ignore event']);
    git(repoDir, ['push', 'origin', 'main']);

    const createdPrs: unknown[] = [];
    const issueComments: unknown[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      if (url.endsWith('/pulls') && init?.method === 'POST') {
        createdPrs.push(body);
        return new Response(JSON.stringify({ number: 101, html_url: 'https://github.com/acme/app/pull/101' }), {
          status: 201,
        });
      }
      if (url.endsWith('/issues/12/comments') && init?.method === 'POST') {
        issueComments.push(body);
        return new Response(JSON.stringify({ id: 55 }), { status: 201 });
      }
      return new Response('not found', { status: 404 });
    };

    const capturedArgs: string[][] = [];
    const result = await runAction(
      {
        GITHUB_EVENT_NAME: 'issue_comment',
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_REPOSITORY: 'acme/app',
        GITHUB_TOKEN: 'ghs_test_token',
        INPUT_MODE: 'fix',
        INPUT_MODEL: 'deepseek/deepseek-chat',
        INPUT_MAX_COST: '0.75',
      },
      {
        cwd: repoDir,
        fetch: mockFetch,
        now: () => 1_700_000_000_000,
        runSamCode: async (args) => {
          capturedArgs.push(args);
          // Simulate SamCode editing app.ts in the sandbox repo
          writeFileSync(join(repoDir, 'app.ts'), 'export const answer = 42;\n');
          return { result: 'Updated answer from 41 to 42.', exitReason: 'done' };
        },
      },
    );

    expect(result.branch).toBe('samcode/fix-12-1700000000');
    expect(result.prUrl).toBe('https://github.com/acme/app/pull/101');
    expect(capturedArgs[0]).toContain('--max-cost');
    expect(capturedArgs[0]).toContain('0.75');
    // Branch was actually pushed to the bare origin repo
    const remoteBranches = git(originDir, ['branch', '--list']);
    expect(remoteBranches).toContain('samcode/fix-12-1700000000');
    expect(createdPrs).toHaveLength(1);
    expect(issueComments).toHaveLength(1);
  });

  it('parses fenced review JSON and extracts /samcode fix instructions cleanly', () => {
    const fenced = parseReviewOutput(
      '```json\n{"summary":"LGTM","comments":[{"path":"a.ts","line":3,"body":"nit"}]}\n```',
    );
    expect(fenced).toEqual({
      summary: 'LGTM',
      comments: [{ path: 'a.ts', line: 3, side: 'RIGHT', body: 'nit' }],
    });
    expect(extractFixInstruction('Looks good')).toBeUndefined();
    expect(extractFixInstruction('Please fix\n/samcode fix add null check')).toBe('add null check');
  });
});
