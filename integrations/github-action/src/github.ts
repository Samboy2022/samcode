/**
 * Minimal GitHub REST API client using native `fetch` (zero external dependencies).
 */

export interface InlineReviewComment {
  path: string;
  line: number;
  side?: 'LEFT' | 'RIGHT';
  body: string;
}

export interface GitHubClientOptions {
  token: string;
  repo: string; // "owner/name"
  apiBaseUrl?: string;
  fetch?: typeof fetch;
}

export interface CreatedPullRequest {
  number: number;
  html_url: string;
}

export class GitHubClient {
  readonly #token: string;
  readonly #repo: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;

  constructor(options: GitHubClientOptions) {
    this.#token = options.token;
    this.#repo = options.repo;
    this.#baseUrl = (options.apiBaseUrl ?? 'https://api.github.com').replace(/\/$/, '');
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  async #request<T>(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.#token}`,
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'samcode-github-action',
    };
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await this.#fetch(`${this.#baseUrl}${path}`, init);
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub API ${method} ${path} failed (${res.status}): ${text}`);
    }
    if (accept.includes('diff')) {
      return (await res.text()) as T;
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async getPullRequestDiff(pullNumber: number): Promise<string> {
    return this.#request<string>(
      'GET',
      `/repos/${this.#repo}/pulls/${pullNumber}`,
      undefined,
      'application/vnd.github.v3.diff',
    );
  }

  async createPullRequestReview(
    pullNumber: number,
    opts: { commitId?: string; body: string; comments: InlineReviewComment[] },
  ): Promise<void> {
    await this.#request('POST', `/repos/${this.#repo}/pulls/${pullNumber}/reviews`, {
      ...(opts.commitId ? { commit_id: opts.commitId } : {}),
      body: opts.body,
      event: 'COMMENT',
      comments: opts.comments.map((c) => ({
        path: c.path,
        line: c.line,
        side: c.side ?? 'RIGHT',
        body: c.body,
      })),
    });
  }

  async createIssueComment(issueNumber: number, body: string): Promise<void> {
    await this.#request('POST', `/repos/${this.#repo}/issues/${issueNumber}/comments`, { body });
  }

  async createPullRequest(opts: {
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<CreatedPullRequest> {
    return this.#request<CreatedPullRequest>('POST', `/repos/${this.#repo}/pulls`, opts);
  }
}
