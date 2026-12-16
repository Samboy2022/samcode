/**
 * Entrypoint for the SamCode composite GitHub Action ([S14] §4, Task 7.3).
 */
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { type ExecGitFn, runFixMode } from './fix.js';
import { GitHubClient } from './github.js';
import { checkForkGuard, type GitHubEventPayload } from './guard.js';
import { HARD_MAX_INLINE_COMMENTS, type RunSamCodeFn, runReviewMode, type SamCodeRunJson } from './review.js';

export { type ExecGitFn, extractFixInstruction, type FixModeOptions, type FixModeResult, runFixMode } from './fix.js';
export { type CreatedPullRequest, GitHubClient, type GitHubClientOptions, type InlineReviewComment } from './github.js';
export {
  checkForkGuard,
  type GitHubEventPayload,
  type GuardResult,
  hasProviderSecrets,
  isForkPullRequest,
} from './guard.js';
export {
  HARD_MAX_INLINE_COMMENTS,
  type ParsedReview,
  parseReviewOutput,
  type ReviewModeOptions,
  type ReviewModeResult,
  type RunSamCodeFn,
  runReviewMode,
  type SamCodeRunJson,
} from './review.js';

const execFileAsync = promisify(execFile);

export interface ActionDependencies {
  cwd?: string;
  fetch?: typeof fetch;
  runSamCode?: RunSamCodeFn;
  execGit?: ExecGitFn;
  now?: () => number;
}

export interface ActionResult {
  skipped?: boolean;
  reason?: string;
  result: string;
  exitReason: string;
  branch?: string;
  prUrl?: string;
  commentsPosted?: number;
}

function defaultRunSamCode(bin: string, cwd: string, env: Record<string, string | undefined>): RunSamCodeFn {
  return (args: string[], stdin?: string) =>
    new Promise<SamCodeRunJson>((resolve, reject) => {
      const child = spawn(bin, args, {
        cwd,
        env: { ...process.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (d: string) => (stdout += d));
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (d: string) => (stderr += d));
      child.once('error', reject);
      child.once('close', (code) => {
        if (code !== 0 && !stdout.trim()) {
          reject(new Error(`samcode exited with code ${code ?? 'null'}: ${stderr}`));
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim()) as SamCodeRunJson);
        } catch {
          resolve({ result: stdout.trim(), exitReason: code === 0 ? 'done' : 'error' });
        }
      });
      if (stdin) {
        child.stdin.write(stdin);
      }
      child.stdin.end();
    });
}

function defaultExecGit(cwd: string): ExecGitFn {
  return async (args: string[]) => {
    const { stdout, stderr } = await execFileAsync('git', args, { cwd, maxBuffer: 20 * 1024 * 1024 });
    return { stdout, stderr };
  };
}

function writeGitHubOutputs(
  outputFile: string | undefined,
  outputs: Record<string, string | number | undefined>,
): void {
  if (!outputFile) return;
  const lines: string[] = [];
  for (const [key, val] of Object.entries(outputs)) {
    if (val === undefined) continue;
    const str = String(val);
    if (str.includes('\n')) {
      const delim = `SAMCODE_EOF_${Date.now()}`;
      lines.push(`${key}<<${delim}\n${str}\n${delim}`);
    } else {
      lines.push(`${key}=${str}`);
    }
  }
  if (lines.length > 0) {
    appendFileSync(outputFile, `${lines.join('\n')}\n`, 'utf8');
  }
}

export async function runAction(
  env: Record<string, string | undefined> = process.env,
  deps: ActionDependencies = {},
): Promise<ActionResult> {
  const cwd = deps.cwd ?? process.cwd();
  const eventName = env.GITHUB_EVENT_NAME ?? '';
  const eventPath = env.GITHUB_EVENT_PATH;
  const payload: GitHubEventPayload = eventPath
    ? (JSON.parse(readFileSync(eventPath, 'utf8')) as GitHubEventPayload)
    : {};

  // Mandatory fork / pull_request_target security guard ([S16] T12)
  const guard = checkForkGuard(eventName, payload, env);
  if (!guard.allowed) {
    throw new Error(guard.reason ?? 'Blocked by SamCode fork security guard.');
  }

  const mode = (env.INPUT_MODE ?? 'review').trim().toLowerCase();
  const model = env.INPUT_MODEL?.trim();
  if (!model) {
    throw new Error('Input "model" is required.');
  }
  const maxCost = env.INPUT_MAX_COST?.trim() || '1.00';
  const maxSteps = env.INPUT_MAX_STEPS?.trim() || '30';
  const maxInlineRaw = Number(env.INPUT_MAX_INLINE_COMMENTS ?? HARD_MAX_INLINE_COMMENTS);
  const maxInlineComments = Number.isFinite(maxInlineRaw)
    ? Math.min(Math.max(0, Math.floor(maxInlineRaw)), HARD_MAX_INLINE_COMMENTS)
    : HARD_MAX_INLINE_COMMENTS;

  const bin = env.SAMCODE_BIN?.trim() || 'samcode';
  const runSamCode = deps.runSamCode ?? defaultRunSamCode(bin, cwd, env);
  const execGit = deps.execGit ?? defaultExecGit(cwd);

  let out: ActionResult;

  if (mode === 'custom') {
    const customPrompt = env.INPUT_PROMPT?.trim();
    if (!customPrompt) {
      throw new Error('Input "prompt" is required when mode is "custom".');
    }
    const runOut = await runSamCode([
      'run',
      customPrompt,
      '-m',
      model,
      '--json',
      '--max-cost',
      maxCost,
      '--max-steps',
      maxSteps,
    ]);
    out = { result: runOut.result, exitReason: runOut.exitReason ?? 'done' };
  } else {
    const token = env.GITHUB_TOKEN?.trim();
    const repo = env.GITHUB_REPOSITORY?.trim() ?? payload.repository?.full_name;
    if (!token || !repo) {
      throw new Error('GITHUB_TOKEN and GITHUB_REPOSITORY are required for review and fix modes.');
    }
    const github = new GitHubClient({
      token,
      repo,
      ...(env.GITHUB_API_URL ? { apiBaseUrl: env.GITHUB_API_URL } : {}),
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });

    if (mode === 'review') {
      const review = await runReviewMode({
        model,
        maxCost,
        maxSteps,
        maxInlineComments,
        payload,
        github,
        runSamCode,
      });
      out = {
        result: review.summary,
        exitReason: review.exitReason,
        commentsPosted: review.commentsPosted,
      };
    } else if (mode === 'fix') {
      const fix = await runFixMode({
        model,
        maxCost,
        maxSteps,
        payload,
        github,
        runSamCode,
        execGit,
        ...(deps.now ? { now: deps.now } : {}),
      });
      out = {
        skipped: !fix.triggered,
        result: fix.summary,
        exitReason: fix.exitReason,
        ...(fix.branch ? { branch: fix.branch } : {}),
        ...(fix.prUrl ? { prUrl: fix.prUrl } : {}),
      };
    } else {
      throw new Error(`Unknown mode "${mode}". Expected "review", "fix", or "custom".`);
    }
  }

  writeGitHubOutputs(env.GITHUB_OUTPUT, {
    result: out.result,
    exit_reason: out.exitReason,
    branch: out.branch,
    pr_url: out.prUrl,
    comments_posted: out.commentsPosted,
  });
  return out;
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  runAction().catch((err: unknown) => {
    process.stderr.write(`samcode-action error: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
