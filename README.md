# SamCode

**The open-source coding agent for your terminal that works with any model.**

SamCode reads your project, edits files, runs commands and tests, and explains what it's doing, all
from your terminal. Bring any model: Claude, GPT, Gemini, DeepSeek, Grok, open models on OpenRouter
(including free ones), or a model running on your own machine.

[![CI](https://github.com/samcode-org/samcode/actions/workflows/ci.yml/badge.svg)](https://github.com/samcode-org/samcode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Status: pre-release.** SamCode works end to end but hasn't had its first release yet, so it's
> installed from source for now. See [installation](docs/user/installation.md).

## Features

- **Any model, your choice.** 16 providers built in: Anthropic, OpenAI, Google, Azure, Amazon
  Bedrock, Google Vertex, Mistral, xAI, DeepSeek, Groq, Cerebras, Together, Fireworks, OpenRouter,
  and local models through Ollama and LM Studio. Switch models mid-conversation with `/model`.
- **Understands your project.** Detects your languages, frameworks and build/test commands, reads
  `AGENTS.md` / `CLAUDE.md` rules, and explores the code before changing it.
- **Safe by default.** Every file edit and shell command goes through a permission check. You
  approve once, for the session, or always. Dangerous commands are always blocked, and untrusted
  folders run read-only.
- **Undo anything.** Every change is checkpointed: `/undo` the last turn or `/rewind` to any earlier
  point, files and conversation included.
- **Agents for the job.** `build` (writes code), `plan` (read-only planning), `ask`, `debug`,
  `review`, plus your own custom agents, slash commands and skills.
- **Extensible.** MCP servers, hooks, custom providers, and a local HTTP API with a TypeScript SDK.
- **Built for the terminal.** Fast streaming UI, syntax-highlighted diffs, 13 themes (including
  high-contrast), fullscreen mode, and a plain mode for screen readers.
- **Scriptable.** `samcode run "…"` for CI and scripts, plus a GitHub Action that reviews and fixes
  pull requests.
- **Cost-aware.** Live token and cost display, per-session budgets, and free-model support.
- **Cross-platform.** macOS, Linux and Windows, all first-class.

## Install

Until the first release, build from source (needs [Git](https://git-scm.com) and [Bun](https://bun.sh) 1.4.2+):

```bash
git clone https://github.com/samcode-org/samcode.git
cd samcode
bun install
bun run build          # creates dist/bin/samcode-<os>-<arch>
```

Then put the binary on your PATH. **Step-by-step instructions for macOS, Linux and Windows:**
[docs/user/installation.md](docs/user/installation.md).

## Quick start

```bash
cd your-project
samcode
```

On first run, SamCode asks whether you trust the folder, then helps you pick a provider and model.
Paste an API key, or log in to OpenRouter in your browser and use a free model. Then just ask:

```text
› explain how authentication works in this project
› add input validation to the signup form and run the tests
```

Press **Tab** to switch to the read-only `plan` agent (or start with `samcode --plan`) when you want
a plan before any code changes.

Handy commands: `/model` (switch model), `/agent`, `/login` (add a key), `/settings`, `/undo`,
`/rewind`, `/help`. Type `/` to see them all, and `@` to mention a file.

Headless, for scripts and CI:

```bash
samcode run "fix the failing test in src/date.test.ts" --max-cost 0.50
```

## Documentation

| Topic | |
|---|---|
| Getting started | [Installation](docs/user/installation.md) · [Authentication](docs/user/authentication.md) · [Models](docs/user/models.md) · [Providers](docs/user/providers.md) |
| Configuring | [Configuration reference](docs/user/configuration.md) · [Themes](docs/user/themes.md) · [Custom providers](docs/user/custom-providers.md) |
| Working with it | [Sessions](docs/user/sessions.md) · [Headless mode](docs/user/headless.md) |
| Extending | [MCP servers](docs/user/mcp-servers.md) · [Custom agents](docs/user/write-an-agent.md) · [Custom commands](docs/user/write-a-command.md) · [Hooks](docs/user/hooks-cookbook.md) |
| Integrations | [HTTP server API](docs/user/server-api.md) · [TypeScript SDK](docs/user/sdk.md) · [GitHub Action](docs/user/github-action.md) |
| Developing SamCode | [Development setup](docs/dev/development-setup.md) · [Contributing](CONTRIBUTING.md) · [Error codes](docs/dev/error-codes.md) |

## Contributing

Contributions are very welcome, from typo fixes to new providers. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) and the [development setup](docs/dev/development-setup.md), and
look for issues labelled
[`good first issue`](https://github.com/samcode-org/samcode/labels/good%20first%20issue).

Found a security problem? Please report it privately: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Theme palette credits: [THEMES-CREDITS.md](THEMES-CREDITS.md).
