# GitHub Action (`samcode-code/action`)

Automate pull request reviews and `/samcode fix` issue resolution directly in GitHub Actions using any model provider.

## PR review workflow (`mode: review`)

```yaml
name: SamCode PR Review
on:
  pull_request:
    types: [opened, synchronize]

permissions:
  contents: read
  pull-requests: write

jobs:
  review:
    # Never run with secrets on pull requests from forks (security control T12)
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: samcode-code/action@v1
        with:
          model: anthropic/claude-sonnet-5-5
          anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
          mode: review
          max_cost: '0.50'
```

`review` runs the `review` agent over the pull request diff and posts one summary review plus up to 20 inline comments.

## Issue fix workflow (`mode: fix`)

Comment `/samcode fix` (optionally followed by instructions) on an issue to have SamCode create a branch, apply edits within `max_cost`, push the branch, and open a pull request:

```yaml
name: SamCode Fix
on:
  issue_comment:
    types: [created]

permissions:
  contents: write
  pull-requests: write
  issues: write

jobs:
  fix:
    if: |
      !github.event.issue.pull_request &&
      contains(github.event.comment.body, '/samcode fix') &&
      contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.comment.author_association)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: samcode-code/action@v1
        with:
          model: deepseek/deepseek-chat
          deepseek_api_key: ${{ secrets.DEEPSEEK_API_KEY }}
          mode: fix
          max_cost: '1.00'
```

## Least-privilege `GITHUB_TOKEN` permissions

| Mode | Required `permissions` |
|---|---|
| `review` | `contents: read`, `pull-requests: write` |
| `fix` | `contents: write`, `pull-requests: write`, `issues: write` |
| `custom` | `contents: read` (plus only what your prompt needs) |

## Security: fork PR guard

- **Never use `pull_request_target`** with SamCode: `pull_request_target` runs in the base repository's context with access to secrets. The Action explicitly refuses to run on `pull_request_target`.
- **No secrets on fork PRs**: the Action checks `pull_request.head.repo.full_name` and `head.repo.fork` and refuses to execute on fork PRs.
- **Trusted commenters only for `/samcode fix`**: `issue_comment` triggers are only accepted from `OWNER`, `MEMBER`, or `COLLABORATOR`.
