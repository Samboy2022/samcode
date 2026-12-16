/**
 * `review` mode ([S14] §4, [S04] S12.4 AC1): runs the `review` agent on the PR diff and posts
 * one summary review + up to 20 inline comments via the GitHub API.
 */
import type { GitHubClient, InlineReviewComment } from './github.js';
import type { GitHubEventPayload } from './guard.js';

export const HARD_MAX_INLINE_COMMENTS = 20;

export interface ParsedReview {
  summary: string;
  comments: InlineReviewComment[];
}

export interface SamCodeRunJson {
  sessionId?: string;
  result: string;
  usage?: Record<string, unknown>;
  cost?: number;
  filesChanged?: string[];
  exitReason?: string;
}

export type RunSamCodeFn = (args: string[], stdin?: string) => Promise<SamCodeRunJson>;

/** Extract JSON `{ summary, comments }` from the model's output, capping inline comments at 20. */
export function parseReviewOutput(rawResult: string, maxInlineComments = HARD_MAX_INLINE_COMMENTS): ParsedReview {
  const cap = Math.max(0, Math.min(maxInlineComments, HARD_MAX_INLINE_COMMENTS));
  const trimmed = rawResult.trim();
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n```/i.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;

  try {
    const parsed = JSON.parse(candidate) as {
      summary?: unknown;
      comments?: unknown;
    };
    if (parsed && typeof parsed === 'object' && typeof parsed.summary === 'string') {
      const validComments: InlineReviewComment[] = [];
      if (Array.isArray(parsed.comments)) {
        for (const item of parsed.comments) {
          if (validComments.length >= cap) break;
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          if (
            typeof rec.path === 'string' &&
            rec.path.trim() !== '' &&
            typeof rec.line === 'number' &&
            Number.isInteger(rec.line) &&
            rec.line > 0 &&
            typeof rec.body === 'string' &&
            rec.body.trim() !== ''
          ) {
            const side = rec.side === 'LEFT' ? 'LEFT' : 'RIGHT';
            validComments.push({
              path: rec.path.trim(),
              line: rec.line,
              side,
              body: rec.body.trim(),
            });
          }
        }
      }
      return { summary: parsed.summary.trim(), comments: validComments };
    }
  } catch {
    // Fall back to plain summary text
  }

  return {
    summary: trimmed || 'SamCode review completed with no findings.',
    comments: [],
  };
}

export interface ReviewModeOptions {
  model: string;
  maxCost: string;
  maxSteps: string;
  maxInlineComments: number;
  payload: GitHubEventPayload;
  github: GitHubClient;
  runSamCode: RunSamCodeFn;
  getLocalDiff?: () => Promise<string>;
}

export interface ReviewModeResult {
  summary: string;
  commentsPosted: number;
  exitReason: string;
}

export async function runReviewMode(opts: ReviewModeOptions): Promise<ReviewModeResult> {
  const pullNumber = opts.payload.pull_request?.number;
  if (!pullNumber) {
    throw new Error('review mode requires a pull_request event with pull_request.number.');
  }

  let diff = '';
  if (opts.getLocalDiff) {
    diff = await opts.getLocalDiff();
  } else {
    diff = await opts.github.getPullRequestDiff(pullNumber);
  }

  const prompt = [
    `Review pull request #${pullNumber}: "${opts.payload.pull_request?.title ?? ''}".`,
    'Respond ONLY with a JSON object of the form:',
    '{"summary": "<concise Markdown review summary>", "comments": [{"path": "<relative file path>", "line": <positive integer line in new file>, "side": "RIGHT", "body": "<concise actionable comment>"}]}',
    `Include at most ${Math.min(opts.maxInlineComments, HARD_MAX_INLINE_COMMENTS)} inline comments focused on real bugs, security issues, or correctness risks.`,
  ].join('\n');

  const runOut = await opts.runSamCode(
    [
      'run',
      prompt,
      '-m',
      opts.model,
      '--agent',
      'review',
      '--json',
      '--max-cost',
      opts.maxCost,
      '--max-steps',
      opts.maxSteps,
    ],
    diff,
  );

  const parsed = parseReviewOutput(runOut.result, opts.maxInlineComments);
  const commitId = opts.payload.pull_request?.head?.sha;

  try {
    await opts.github.createPullRequestReview(pullNumber, {
      ...(commitId ? { commitId } : {}),
      body: parsed.summary,
      comments: parsed.comments,
    });
    return {
      summary: parsed.summary,
      commentsPosted: parsed.comments.length,
      exitReason: runOut.exitReason ?? 'done',
    };
  } catch {
    // If inline comments target lines outside the diff hunk, fall back to a summary-only comment.
    await opts.github.createIssueComment(pullNumber, parsed.summary);
    return {
      summary: parsed.summary,
      commentsPosted: 0,
      exitReason: runOut.exitReason ?? 'done',
    };
  }
}
