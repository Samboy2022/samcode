# 15 — Testing Strategy & Agent Evals

A coding agent needs two kinds of quality checks: **software tests** (does the code work?) and **evals** (does the agent solve real tasks well with real models?).

---

## 1. Test layers

| Layer | Tool | What |
|---|---|---|
| Unit | Vitest | permission matcher, bash command splitter, edit algorithm, config merge, catalogue merge, cost maths, message conversion, compaction split, session replay |
| Integration (core) | Vitest + **mock model** | full agent loop with scripted model responses (`MockLanguageModel` emitting tool calls), real tools on temp dirs, checkpoints, hooks, MCP test server |
| TUI | `ink-testing-library` | components render snapshots per theme; dialogs keyboard flows |
| E2E (PTY) | `node-pty` + `@xterm/headless` harness | launch real binary, type keys, assert screen text: first-run wizard, permission dialog, undo, resume |
| Cross-platform | GitHub Actions matrix: ubuntu, macos, windows (pwsh + git-bash) | unit + integration + smoke E2E |
| Provider smoke | nightly, real keys | 1 cheap model per provider family (09 §10) |
| Evals | `evals/` harness | §5 |

## 2. Mock model
`MockLanguageModel` implements the AI SDK model interface and plays a **script**:
```ts
script([
  toolCall('read', { path: 'src/a.ts' }),
  toolCall('edit', { path: 'src/a.ts', old_string: 'foo', new_string: 'bar' }),
  text('Done.'),
]);
```
Also simulates: streaming chunks, 429 then success, context-length error, malformed tool JSON, reasoning parts. All loop behaviours (FR-2.x) are tested deterministically with it.

## 3. Golden tests
- Edit fallbacks: fixture files × edit inputs → expected output or expected error text (including "similar snippets" suggestions).
- Bash splitter: 200 command lines → list of simple commands + redirections.
- Permission resolution: table of (rules layers, subject) → expected decision.
- Theme rendering: snapshot of the main screen per theme at 80×24 and 140×40.

## 4. Coverage & gates
`core` ≥ 80 % lines; PR gates: lint (Biome), typecheck, unit + integration on 3 OSes, binary build for linux-x64, E2E smoke. Main: full E2E. Nightly: provider smoke + evals subset.

## 5. Agent evals (`evals/`)
- **Task format:** a folder with `repo/` (starting state, small real projects: Laravel API, Next.js app, Node CLI, Python script), `task.md` (the prompt), `check.sh` (hidden tests that decide pass/fail), `meta.json` (difficulty, tags, max steps/cost).
- **Suite v1:** 60 tasks — bug fixes (20), small features (20), refactors (10), "understand and answer" (10, graded by exact-answer checks). Include PHP/Laravel tasks deliberately (our niche).
- **Runner:** `bun evals/run.ts --model anthropic/claude-sonnet-5-5 --suite core --concurrency 4` → copies each repo to a temp dir, runs `samcode run --json --permission-default allow` inside Docker (network allowed only to the provider), runs `check.sh`, records pass/fail, steps, tokens, cost, wall time, edit failures.
- **Report:** Markdown + JSON per run; compare against the last baseline; regressions > 5 points block a release.
- **Use evals to tune:** prompts per family, tool descriptions, edit fallback rules, compaction prompt. Every prompt change PR must include an eval comparison on at least the 20-task "quick" subset.
- Public results table on the docs site (by model: pass rate, average cost) — a useful marketing asset ("best agent for cheap models").

## 6. Performance tests
Startup time (binary/Node) on CI hardware; render time for a 500-message session; memory after 200 messages; grep on a 50k-file repo. Regressions > 15 % fail nightly.

## 7. Manual QA checklist (each release)
Terminals list (02 NFR-6) × themes dark/light; Windows pwsh + git-bash; first-run wizard; Ollama local model; OpenRouter free model; MCP remote OAuth; undo/rewind; YOLO refused in untrusted folder; upgrade from previous version keeps sessions and config.
