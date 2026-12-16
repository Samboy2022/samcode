/**
 * `fix` mode ([S14] §4, [S04] S12.4 AC2): triggered by an `issue_comment` containing `/samcode fix`,
 * creates a branch, runs SamCode headless with `--max-cost`, commits & pushes changes, and opens a PR.
 */
import type { GitHubClient } from './github.js';
import type { GitHubEventPayload } from './guard.js';
import type { RunSamCodeFn } from './review.js';

const FIX_TRIGGER_RE = /(?:^|\n)\s*\/samcode\s+fix\b([^\n]*)/i;

/** Extract the instruction following `/samcode fix`, or `undefined` if not triggered. */
export function extractFixInstruction(commentBody: string | undefined): string | undefined {
  if (!commentBody) return undefined;
  const match = FIX_TRIGGER_RE.exec(commentBody);
  if (!match) return undefined;
  return match[1]?.trim() ?? '';
}

export type ExecGitFn = (args: string[]) => Promise<{ stdout: string; stderr: string }>;

export interface FixModeOptions {
  model: string;
  maxCost: string;
  maxSteps: string;
  payload: GitHubEventPayload;
  github: GitHubClient;
  runSamCode: RunSamCodeFn;
  execGit: ExecGitFn;
  now?: () => number;
}

export interface FixModeResult {
  triggered: boolean;
  branch?: string;
  prUrl?: string;
  summary: string;
  exitReason: string;
}

export async function runFixMode(opts: FixModeOptions): Promise<FixModeResult> {
  const instruction = extractFixInstruction(opts.payload.comment?.body);
  if (instruction === undefined) {
    return {
      triggered: false,
      summary: 'Comment did not contain `/samcode fix`; skipping.',
      exitReason: 'skipped',
    };
  }

  const issueNumber = opts.payload.issue?.number;
  if (!issueNumber) {
    throw new Error('fix mode requires an issue_comment event with issue.number.');
  }

  const baseBranch = opts.payload.repository?.default_branch ?? 'main';
  const stamp = Math.floor((opts.now?.() ?? Date.now()) / 1000);
  const branch = `samcode/fix-${issueNumber}-${stamp}`;

  await opts.execGit(['checkout', '-b', branch]);

  const prompt = [
    `Fix GitHub issue #${issueNumber}: ${opts.payload.issue?.title ?? ''}`,
    opts.payload.issue?.body ? `\nIssue description:\n${opts.payload.issue.body}` : '',
    instruction ? `\nAdditional instruction from /samcode fix:\n${instruction}` : '',
    '\nMake minimal, well-tested changes to resolve the issue.',
  ]
    .filter(Boolean)
    .join('\n');

  const runOut = await opts.runSamCode([
    'run',
    prompt,
    '-m',
    opts.model,
    '--agent',
    'build',
    '--json',
    '--max-cost',
    opts.maxCost,
    '--max-steps',
    opts.maxSteps,
    '--allow',
    'edit',
    '--allow',
    'write',
    '--allow',
    'multi_edit',
    '--allow',
    'bash(git status*)',
    '--allow',
    'bash(git diff*)',
  ]);

  const status = await opts.execGit(['status', '--porcelain']);
  if (!status.stdout.trim()) {
    await opts.github.createIssueComment(
      issueNumber,
      `SamCode ran for \`/samcode fix\` (${runOut.exitReason ?? 'done'}) but made no file changes.\n\n${runOut.result}`,
    );
    return {
      triggered: true,
      branch,
      summary: runOut.result,
      exitReason: runOut.exitReason ?? 'done',
    };
  }

  await opts.execGit(['add', '-A']);
  await opts.execGit([
    '-c',
    'user.name=samcode[bot]',
    '-c',
    'user.email=samcode[bot]@users.noreply.github.com',
    'commit',
    '-m',
    `fix: resolve #${issueNumber}`,
  ]);
  await opts.execGit(['push', 'origin', branch]);

  const pr = await opts.github.createPullRequest({
    title: `fix: ${opts.payload.issue?.title ?? `issue #${issueNumber}`}`,
    body: `Automated fix for #${issueNumber} triggered by \`/samcode fix\`.\n\n### Summary\n${runOut.result}\n\nCloses #${issueNumber}`,
    head: branch,
    base: baseBranch,
  });

  await opts.github.createIssueComment(issueNumber, `Opened pull request #${pr.number}: ${pr.html_url}`);

  return {
    triggered: true,
    branch,
    prUrl: pr.html_url,
    summary: runOut.result,
    exitReason: runOut.exitReason ?? 'done',
  };
}
