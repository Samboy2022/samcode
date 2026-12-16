# Contributing to SamCode

Thanks for helping build SamCode, the MIT-licensed terminal coding agent that works with any model.
Contributions of every size are welcome: bug reports, docs fixes, new themes, provider support,
tests and features.

New to open source? Start with an issue labelled
[`good first issue`](https://github.com/samcode-org/samcode/labels/good%20first%20issue) and read
this page once. It covers everything you need.

## Ways to contribute

| You want to… | Do this |
|---|---|
| Report a bug | [Open a bug report](https://github.com/samcode-org/samcode/issues/new/choose) with your OS, terminal, `samcode --version` and steps to reproduce. |
| Ask for a feature | Open a feature request first and describe the problem, not just the solution. Wait for a maintainer before you build anything large. |
| Ask for a provider | Use the provider request template. |
| Fix a typo or docs | Send a pull request directly; no issue needed. |
| Fix a bug | Send a pull request with a test that fails without your fix. |
| Report a security problem | **Don't open a public issue.** Follow [SECURITY.md](SECURITY.md). |

## Your first pull request, step by step

### 1. Set up the project

Follow [docs/dev/development-setup.md](docs/dev/development-setup.md): fork, clone, `bun install`,
`bun run dev`. It takes about five minutes.

### 2. Create a branch

Keep your fork's `main` in sync, then branch from it. Name the branch after the change:

```bash
git checkout main
git pull upstream main
git checkout -b fix/edit-tool-crlf        # or feat/…, docs/…, test/…, refactor/…
```

| Prefix | For |
|---|---|
| `feat/` | a new feature |
| `fix/` | a bug fix |
| `docs/` | documentation only |
| `test/` | tests only |
| `refactor/` | code changes that don't change behaviour |
| `chore/` | tooling, dependencies, CI |

### 3. Make your change

- Keep it focused: one pull request, one change.
- Follow the [code style](#code-style) and the rules in [AGENTS.md](AGENTS.md).
- Add or update tests. Every bug fix needs a test that fails without it.
- Update the docs in `docs/user/` when users will notice the change.

### 4. Check it

```bash
bun run typecheck && bun run lint && bun run test
bun run test:e2e      # if you touched the terminal UI or the CLI
```

### 5. Commit

Use [Conventional Commits](https://www.conventionalcommits.org/) and **sign off** every commit
(`-s` adds the line `Signed-off-by: Your Name <email>`). The sign-off is your agreement to the
[Developer Certificate of Origin](https://developercertificate.org/): you wrote the change or have
the right to submit it.

```bash
git add <files>
git commit -s -m "fix(core): keep CRLF line endings when editing a file"
```

Format: `type(scope): what changed`. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`,
`chore`. Scopes: `core`, `tui`, `cli`, `sdk`, `models`, `docs`, `ci`.

Forgot to sign off? `git commit --amend -s --no-edit` (last commit), or
`git rebase --signoff main` (all commits on your branch).

### 6. Add a changeset (user-facing changes only)

```bash
bun run changeset
```

Pick the packages you changed, choose `patch` (fix) or `minor` (feature), and write one or two
sentences **for users**. This text goes into the release notes. Skip it for docs-only, test-only and
internal changes.

### 7. Open the pull request

```bash
git push origin fix/edit-tool-crlf
```

Then open a pull request against `samcode-org/samcode:main` and fill in the template. Link the issue
with `Closes #123`.

### 8. Review

- CI must pass on macOS, Linux and Windows.
- One maintainer approval is needed. Security-sensitive code (`packages/core/src/permission/**`,
  `packages/core/src/tool/bash/**`) needs two; see [`.github/CODEOWNERS`](.github/CODEOWNERS).
- Answer review comments with new commits; don't force-push during review, so reviewers can see
  what changed.
- Pull requests are **squash-merged**, so the PR title becomes the commit message.

## Code style

- TypeScript strict, ESM. No default exports (except plugin entry points).
- Validate all external input (config, tool arguments, HTTP) with Zod.
- User-facing errors are `SamCodeError` with a `code` and a `hint` that says how to fix it.
- Pass an `AbortSignal` through anything async that can be cancelled.
- Keep files under 400 lines, and one tool per folder under `packages/core/src/tool/`.
- Never `console.log` in library code: use the redacting logger. Never log secrets.
- **Windows is first-class:** use `path` helpers and don't assume a POSIX shell.
- Formatting is automatic: `bun run format`.

### Rules that keep SamCode safe

1. Every tool call goes through `PermissionEngine.check()`. Never run a side effect without it, and
   never weaken the hard-deny list (`packages/core/src/permission/hard-deny.ts`) without a security
   review.
2. `core` never imports `tui`; the UI learns about state through events only.
3. Use the existing names for classes, events, config keys and statuses. Don't invent synonyms.
4. Config changes go through the Zod schema in `packages/core/src/config/schema.ts`, followed by
   `bun run gen:schema` (and a migration if a key is renamed).
5. Nothing on the startup path may use the network.

## Testing

- Loop behaviour: use `MockLanguageModel` scripts, never a real model.
- Terminal UI: component tests with `ink-testing-library`; whole-app behaviour with the
  pseudo-terminal harness in `packages/cli/e2e/pty.ts`.
- Wait for the expected output, not fixed delays: fixed sleeps make tests flaky on slow machines.
- Tests must not touch your real settings or keychain. Use temporary folders and set
  `SAMCODE_CONFIG_DIR`, `SAMCODE_DATA_DIR` and `HOME`.

## Using AI coding agents

You're welcome to use AI tools, including SamCode itself. [AGENTS.md](AGENTS.md) gives them the
project rules. You are responsible for every line you submit: read it, test it, and be ready to
explain it in review.

## Code of conduct

Be kind and assume good intent. Everyone taking part agrees to the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Licence

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
