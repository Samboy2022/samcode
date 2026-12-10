# Contributing to SamCode

Thanks for helping build SamCode: an MIT-licensed terminal coding agent that works with any model.

> **Mandatory:** read [`BUILD-PLAN.md`](BUILD-PLAN.md) §1 before you start. It applies to humans and AI agents alike. Every task names the specs you must read first, and you must tick the checklist as you finish work.

## Getting started

### Requirements

| Tool | Version |
|---|---|
| [Bun](https://bun.sh) | 1.4.2 (pinned in `package.json#packageManager` and `.bun-version`) |
| Node.js | 22 LTS or 24 LTS (to test the npm install path) |
| Git | 2.40+ |
| ripgrep | any (used by tests later; the app downloads it if missing) |

### Bootstrap

```bash
git clone https://github.com/Samboy2022/samcode.git && cd samcode
bun install
bun run dev              # runs packages/cli from source with hot reload
bun run test             # vitest (unit + integration)
bun run typecheck && bun run lint
bun run build            # npm bundle + binary for this OS → dist/
./dist/bin/samcode-<os>-<arch> --version
```

`bun run dev` sets `SAMCODE_DATA_DIR=.samcode-dev`, so development never touches your real sessions.

> **Until Phase 4:** the default `samcode` command (and `bun run dev`) launches the frozen prototype UI in `packages/legacy/`. Don't add features there. New work goes into `core`/`tui`.

### Scripts

| Script | What it does |
|---|---|
| `bun run dev` | CLI from source with `--watch` |
| `bun run test` / `test:coverage` | Vitest across all packages (with coverage report in `coverage/`) |
| `bun run typecheck` | `tsc` per package via Turborepo |
| `bun run lint` | Biome (format + lint) **and** dependency-cruiser package boundaries |
| `bun run format` | Biome auto-format |
| `bun run build` | Turborepo builds + npm bundle + binary for the current OS |
| `bun run build:all` | npm bundle + all 8 binaries + archives + `SHA256SUMS` |
| `bun run check:size` | Bundle/binary size budget |
| `bun run changeset` | Record a user-facing change |

### Repository layout

```text
packages/core    engine (no UI code)          packages/tui     Ink UI (talks to core via CoreAPI only)
packages/cli     the `samcode` binary          packages/sdk     HTTP/SSE client
packages/plugin  plugin types                  packages/models  bundled model catalogue
packages/legacy  TEMPORARY prototype UI        specs/           the specification pack (source of truth)
scripts/         build & release scripts       docs/dev/        developer docs
```

Boundaries (enforced by `bun run lint`): `core` never imports `tui`; `tui` imports `core` **types only**; only `cli` launches `legacy`.

## Contribution flow

1. **Issue first for features** (label `proposal`). Bugs can go straight to a PR.
2. Pick a task in `BUILD-PLAN.md` whose **Depends on** tasks are all ticked.
3. Read the task's 📚 specs, then write your **spec read receipt** (see below).
4. Branch from `main`, use [Conventional Commits](https://www.conventionalcommits.org/) (`feat(core): …`, `fix(tui): …`).
5. Sign off every commit (`git commit -s`, [DCO](https://developercertificate.org/)).
6. Open a PR using the template. PRs are **squash-merged**.

### Spec read receipt (required)

```text
Spec read receipt — Task 3.4 (S5.1 PermissionEngine)
Read: S00, SAG, S05 §3–§7, S02 FR-4, S08 §3, S10 §4, S16 §2–§3, S15 §3
Prototype files checked: packages/legacy/src/agent.ts (confirm flow)
```

A PR without a read receipt is sent back without review.

### PR checklist

- [ ] Spec read receipt in the description
- [ ] Sub-tasks ticked in `BUILD-PLAN.md` (`- [x] … — <date> · <you>`) + a Progress log line
- [ ] Tests for every acceptance criterion (and for every bug fix)
- [ ] `bun run typecheck && bun run lint && bun run test` green
- [ ] Changeset added (`bun run changeset`) for user-facing changes
- [ ] Docs updated (or a docs TODO issue)
- [ ] Eval comparison for prompt/tool-description changes (`bun run evals -- --suite quick`, from Phase 8)
- [ ] Screenshots/recording for UI changes

### Reviews

One maintainer approval. Security-sensitive paths (`packages/core/src/permission/**`, `packages/core/src/tool/bash/**`) need two (see `.github/CODEOWNERS`).

## Code style

TypeScript strict + ESM, no default exports (except plugin entry points), Zod for all external input, `SamCodeError` with `code`/`hint` for user-facing errors, `AbortSignal` through anything cancellable, files under 400 lines, never `console.log` in library code (use the redacting logger). Windows is first-class: use `path` helpers, no POSIX-only assumptions. Full rules: [`AGENTS.md`](AGENTS.md).

## Licence

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
