/**
 * Fork and untrusted-trigger security guard ([S14] §4, [S16] T12, Task 7.3).
 *
 * Rules:
 * 1. `pull_request_target` is always refused because it exposes repo secrets to untrusted PR code.
 * 2. Fork PRs (`head.repo.full_name !== base.repo.full_name` or `head.repo.fork === true`) are refused
 *    whenever any model provider secret is present in the environment.
 * 3. `issue_comment` triggers (`/samcode fix`) require a trusted author association
 *    (`OWNER`, `MEMBER`, or `COLLABORATOR`) so drive-by commenters cannot spend secrets or push branches.
 */

export interface GitHubEventPayload {
  action?: string;
  repository?: { full_name?: string; default_branch?: string };
  pull_request?: {
    number?: number;
    title?: string;
    body?: string | null;
    head?: { ref?: string; sha?: string; repo?: { full_name?: string; fork?: boolean } | null };
    base?: { ref?: string; sha?: string; repo?: { full_name?: string } | null };
  };
  issue?: {
    number?: number;
    title?: string;
    body?: string | null;
    pull_request?: unknown;
  };
  comment?: {
    id?: number;
    body?: string;
    author_association?: string;
    user?: { login?: string };
  };
}

export interface GuardResult {
  allowed: boolean;
  reason?: string;
}

const SECRET_ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'OPENROUTER_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'GOOGLE_API_KEY',
  'DEEPSEEK_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'XAI_API_KEY',
  'TOGETHER_API_KEY',
  'FIREWORKS_API_KEY',
  'CEREBRAS_API_KEY',
] as const;

const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

export function hasProviderSecrets(env: Record<string, string | undefined>): boolean {
  return SECRET_ENV_KEYS.some((key) => Boolean(env[key]?.trim()));
}

export function isForkPullRequest(payload: GitHubEventPayload): boolean {
  const pr = payload.pull_request;
  if (!pr) return false;
  const headFull = pr.head?.repo?.full_name?.toLowerCase();
  const baseFull = (pr.base?.repo?.full_name ?? payload.repository?.full_name)?.toLowerCase();
  if (pr.head?.repo?.fork === true) return true;
  if (headFull && baseFull && headFull !== baseFull) return true;
  // Deleted fork repo (`head.repo === null`) must be treated as a fork.
  if (pr.head && pr.head.repo === null) return true;
  return false;
}

export function checkForkGuard(
  eventName: string,
  payload: GitHubEventPayload,
  env: Record<string, string | undefined>,
): GuardResult {
  if (eventName === 'pull_request_target') {
    return {
      allowed: false,
      reason:
        'Refusing to run on pull_request_target: this event exposes repository secrets to untrusted fork code (see security control T12). Use pull_request instead.',
    };
  }

  if (isForkPullRequest(payload)) {
    if (hasProviderSecrets(env)) {
      return {
        allowed: false,
        reason:
          'Refusing to run on a pull request from a fork while provider API secrets are present (security control T12).',
      };
    }
    return {
      allowed: false,
      reason: 'Pull requests from forks are skipped by default for security (T12).',
    };
  }

  if (eventName === 'issue_comment') {
    const assoc = payload.comment?.author_association?.toUpperCase() ?? '';
    if (!TRUSTED_ASSOCIATIONS.has(assoc)) {
      return {
        allowed: false,
        reason: `Refusing to run on issue_comment from untrusted author association "${assoc || 'NONE'}" (requires OWNER, MEMBER, or COLLABORATOR).`,
      };
    }
  }

  return { allowed: true };
}
