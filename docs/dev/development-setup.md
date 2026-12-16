# Development setup

How to get the SamCode repository running on your machine, make a change and check it. If you only
want to *use* SamCode, see [installation](../user/installation.md) instead.

## 1. Requirements

| Tool | Version | Check |
|---|---|---|
| [Bun](https://bun.sh) | 1.4.2 or newer (pinned in `.bun-version`) | `bun --version` |
| Git | 2.30+ | `git --version` |
| Node.js | 22 or 24 LTS, **optional**: only to test the npm package | `node --version` |
| ripgrep | optional: tests and the app fall back without it | `rg --version` |

Install Bun:

```bash
curl -fsSL https://bun.sh/install | bash             # macOS / Linux
powershell -c "irm bun.sh/install.ps1 | iex"          # Windows (PowerShell)
```

On Windows, everything below works in PowerShell and Git Bash. Windows Terminal is recommended.

## 2. Get the code

If you plan to contribute, [fork the repository](https://github.com/samcode-org/samcode/fork) first
and clone your fork:

```bash
git clone https://github.com/<your-username>/samcode.git
cd samcode
git remote add upstream https://github.com/samcode-org/samcode.git
bun install
```

`bun install` installs all workspace packages at once. There's no other setup: no database, no
services, no `.env` needed.

## 3. Run SamCode from source

```bash
bun run dev
```

This starts the CLI and TUI from `packages/cli/src/index.ts` and restarts it when you save a file.
It stores sessions in `.samcode-dev/` inside the repository (ignored by git), so development never
touches your real sessions.

Pass arguments after `--`, e.g. `bun run dev -- -m openrouter/<model>` to pick a model.

For one-off commands that exit (help, headless runs), run the entry file directly, since watch mode
keeps waiting for changes after the command ends:

```bash
bun packages/cli/src/index.ts --help
bun packages/cli/src/index.ts run "list the files in this folder"    # headless, one prompt
```

### A model for development

- **Real model:** use `/login` inside SamCode, or set a key such as `OPENROUTER_API_KEY` in your shell.
  OpenRouter's free models cost nothing.
- **No key, no network:** the mock model replays a scripted reply. It's what the tests use:

  ```bash
  echo '["Hello from the mock model."]' > /tmp/script.json
  SAMCODE_TEST_MODEL=mock:/tmp/script.json bun run dev -- -m mock/m
  ```

  On Windows (PowerShell): `$env:SAMCODE_TEST_MODEL = "mock:$env:TEMP\script.json"`, then the same
  `bun run dev -- -m mock/m`.

  Each entry in the JSON array answers one request (the session title uses one too).
  `SAMCODE_TEST_STREAM_MS=20` slows the stream down so you can watch it render.

### Keep your own settings safe

`bun run dev` isolates sessions but reads your normal settings and keys. To try things against a
clean slate, point SamCode at throw-away folders:

```bash
export SAMCODE_CONFIG_DIR=$PWD/.samcode-dev/config
export SAMCODE_DATA_DIR=$PWD/.samcode-dev/data
```

## 4. Check your work

Run these before every pull request. CI runs the same ones on macOS, Linux and Windows.

```bash
bun run typecheck      # TypeScript, all packages
bun run lint           # Biome (format + lint) and package-boundary rules
bun run test           # unit + integration tests (mock model, no network)
bun run test:e2e       # end-to-end tests in a real pseudo-terminal
```

Useful variations:

```bash
bun run format                                    # fix formatting
bunx vitest run --project core                    # one package: core, tui or cli
bunx vitest run packages/core/test/context        # one folder or file
bunx vitest run -t "pins the input"               # tests whose name matches
bun run test:coverage                             # coverage report in coverage/
```

## 5. Build

```bash
bun run build          # npm package (dist/npm) + a binary for this OS (dist/bin)
bun run build:all      # all 8 platform binaries + archives + SHA256SUMS (dist/release)
./dist/bin/samcode-<os>-<arch> --version
```

## 6. Find your way around

```text
packages/core      the engine: agent loop, tools, permissions, providers, sessions, MCP, server
packages/tui       the terminal UI (Ink + React); talks to core only through CoreAPI
packages/cli       the `samcode` command: argument parsing, subcommands, starts the TUI
packages/sdk       TypeScript client for the HTTP/SSE server (`samcode serve`)
packages/plugin    public types for plugins
packages/models    bundled model catalogue
integrations/      GitHub Action
docs/user          user documentation          docs/dev   developer documentation
schema/            generated JSON schema for the config file
scripts/           build, schema and release scripts
```

| Looking for… | Go to |
|---|---|
| The agent loop | `packages/core/src/agent/runner.ts` |
| System prompts | `packages/core/src/agent/prompts/` |
| A tool (read, edit, bash, …) | `packages/core/src/tool/<name>/` |
| Permission checks | `packages/core/src/permission/` |
| Providers and models | `packages/core/src/provider/` |
| Config schema | `packages/core/src/config/schema.ts` (then `bun run gen:schema`) |
| TUI screens and components | `packages/tui/src/components/`, `packages/tui/src/dialogs/` |
| Themes | `packages/tui/src/theme/themes/` |
| End-to-end test harness | `packages/cli/e2e/pty.ts` |

Package boundaries are enforced by `bun run lint`: `core` never imports `tui`, and `tui` imports
only *types* from `core`.

## 7. Common problems

| Problem | Fix |
|---|---|
| `bun install` fails | Update Bun (`bun upgrade`), delete `node_modules`, run `bun install` again. |
| Type errors after pulling | Run `bun install`: dependencies may have changed. |
| `test:e2e` fails or hangs | These tests need a real pseudo-terminal. Run them from a normal terminal, not a restricted sandbox. |
| A schema test fails | You changed `config/schema.ts`: run `bun run gen:schema` and commit the result. |
| Your real `~/.config/samcode` changed | Use the throw-away folders from step 3. |

Next: read [CONTRIBUTING.md](../../CONTRIBUTING.md) for how to send your change.
