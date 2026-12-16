# Prototype behaviour — manual regression script

> **What this is:** everything the prototype (`src/`, tag `prototype-v0`) can do today, with a pass/fail result from a real run.
> **Why:** Task 4.2 uses this as its regression check. Nothing the prototype could do may be lost in the rewrite.
> **Recorded:** 2026-12-10 · claude-code · macOS (Darwin 27), Node v22.23.2, tsx, OpenRouter
> **Model used:** `openrouter` → `deepseek/deepseek-v4-flash` (cheap). Free-model check: `nvidia/nemotron-3-ultra-550b-a55b:free`.

## How it was run

Each check ran in a real PTY (`expect`) against `tsx src/cli.tsx`, in an empty scratch folder so the repo was not touched. Results come from the captured terminal output. Afterwards `~/.samcode/config.json` was put back to its original value.

To repeat a check by hand: `npm install && npm run dev` (or `node_modules/.bin/tsx <repo>/src/cli.tsx` from another folder), then follow the **Steps** column.

## Checks

| # | Feature | Steps | Expected | Result |
|---|---|---|---|---|
| 1 | Startup | Launch | Rounded header `✻ SamCode · your coding agent · <cwd>`, input box with placeholder, footer `<model> · <provider> · /model to switch` | ✅ PASS |
| 2 | `npm run dev` from repo | `npm run dev` in repo root | Same as #1 | ✅ PASS |
| 3 | Streaming text | Send any prompt | Assistant text appears bit by bit in the live region and is moved into the static history when done; spinner `Thinking…` while waiting | ✅ PASS (partial text `What` → full sentence seen) |
| 4 | `read_file` | "Use read_file to read hello.txt…" | Yellow `⏺ read_file hello.txt` line; **no** approval asked; model answers with the content | ✅ PASS |
| 5 | `edit_file` create + approval | "Create hello.txt with content hi (edit_file, empty old_text)" | Yellow box `Create hello.txt` with a green `+ hi` diff and `Apply this edit? [y/n]`; `y` → `✓ Applied: Create hello.txt` + diff; file written | ✅ PASS (file contains `hi`) |
| 6 | `edit_file` edit, diff, reject | "Use edit_file on hello.txt to replace hi with bye", answer `n` | Box `Edit hello.txt` with hunk `@@ -1,1 +1,1 @@`, red `- hi`, green `+ bye`; `n` → `✗ Rejected: Edit hello.txt`; model is told and asks what to do instead; file unchanged | ✅ PASS |
| 7 | `run_command` approval | "Run the shell command: ls hello.txt", answer `y` | Box `Run: ls hello.txt` + `Allow this command? [y/n]`; `y` → `✓ Run: ls hello.txt`; output goes back to the model | ✅ PASS |
| 8 | `/model` picker: open, move, Esc | `/model`, ↓, ↑, Esc | Magenta box `Select a model`, prices, `✓ current`, `ID:` line follows the cursor; Esc closes with no change | ✅ PASS |
| 9 | `/model` picker: choose | `/model`, ↓ ↓, Enter | `✓ Model set to deepseek/deepseek-v3.2`; footer updates | ✅ PASS |
| 10 | `/model <id>` | `/model deepseek/deepseek-v4-flash` | `✓ Model set to deepseek/deepseek-v4-flash` | ✅ PASS |
| 11 | `/clear` | `/clear` | `Conversation cleared.` (history emptied) | ✅ PASS |
| 12 | `/help` | `/help` | Lists `/model`, `/model <id>`, `/clear`, `/help` | ✅ PASS |
| 13 | Unknown command | `/nope` | `✗ Unknown command /nope. Try /help` | ✅ PASS |
| 14 | Model saved between runs | `/model z-ai/glm-5.3-flash`, quit, relaunch | Footer shows `z-ai/glm-5.3-flash` (saved in `~/.samcode/config.json` under `model:OpenRouter`) | ✅ PASS |
| 15 | `--model` flag wins | Launch with `--model qwen/qwen3-coder-next` | Footer shows `qwen/qwen3-coder-next` although another model is saved | ✅ PASS |
| 16 | 429 hint | Provider returns HTTP 429 | `✗ 429 …` then `This model is rate-limited (common for free models). Try again shortly or /model to switch.` | ✅ PASS (see note) |
| 17 | Free model works | `--model nvidia/nemotron-3-ultra-550b-a55b:free`, "Reply OK" | Model answers | ✅ PASS (no 429 hit) |

**Note on #16:** a real free model did not return 429 during the test (#17), so the hint was checked against a local stub server that always returns 429. Command: `OPENROUTER_API_KEY= ANTHROPIC_API_KEY=dummy ANTHROPIC_BASE_URL=http://127.0.0.1:18429 tsx src/cli.tsx --model claude-haiku-5-5`. This uses the prototype's Anthropic path. The hint code is shared by both providers (`err.status === 429` in `src/cli.tsx`).

## Known bugs and limits (from code review of `src/`, confirmed where noted)

| # | Problem | Where | Fixed by |
|---|---|---|---|
| K1 | `run_command` uses `execSync`, so the whole UI (spinner, input) freezes until the command ends (up to the 2-min timeout). No streaming output, no kill. | `src/agent.ts` `runTool` | Task 3.4 (S4.4) |
| K2 | No Esc / Ctrl-C interrupt for a running turn. Ctrl-C quits the whole app. | `src/cli.tsx` | Task 2.9 (S3.3) |
| K3 | No step limit: `runAgent` loops `while (true)` while the model asks for tools. | `src/agent.ts` `runAgent` | Task 2.8, 3.11 |
| K4 | History lives only in memory and is lost on exit. No resume. | `src/cli.tsx` `history` ref | Task 2.7, 5.7 |
| K5 | `edit_file` writes are not atomic, there's no stale-read check, and CRLF/BOM aren't kept. | `src/agent.ts` | Task 3.3 (S4.2) |
| K6 | API key loaded from `.env` in the **install folder**. This goes against [S16] T4. | `src/agent.ts` line 9 | Task 2.4 (delete) |
| K7 | Model refs have no provider prefix (`deepseek/…`, not `openrouter/deepseek/…`). | `src/config.ts` | Task 2.5, D7 |
| K8 | No cost or token tracking (prices are display-only strings). | `src/config.ts` | Task 2.9 (S3.6) |
| K9 | If text and Enter arrive in **one** terminal write (e.g. a pasted line ending in a newline), Enter is treated as pasted text and the line is **not** submitted. Seen during this test run. | `ink-text-input` | Task 4.8 (S6.4, paste handling) |
| K10 | `read_file` has no size limit and no secret-file guard (`.env*`, `*.pem`). | `src/agent.ts` | Task 3.2, [S16] T5 |

## Regression rule for Task 4.2

Every row in **Checks** must still pass in the new TUI (names and wording may follow [S03]/[S11], but the behaviour must exist). Check K9 again too: pasted multi-line input must be handled on purpose.

## Results on the new TUI (Task 4.2, 2026-12-14)

Run in a PTY (Python `pty`, 100×30) with `SAMCODE_TEST_MODEL=mock:<script>` and temporary `SAMCODE_CONFIG_DIR`, `SAMCODE_DATA_DIR` and `HOME`. Wording follows [S03]/[S11]; tool names follow [S06] (`read`, `write`, `edit`, `bash`).

| # | Result |
|---|---|
| 1 | ✅ Header `✦ samcode · <project> · <branch>` + agent badge, cwd and model line, input box with placeholder, status bar `build · <model>` |
| 2 | ✅ `bun run dev` launches the same TUI (with `SAMCODE_DATA_DIR=.samcode-dev`) |
| 3 | ✅ Streaming text in the live region, moved to `<Static>` when done; `Thinking…` spinner (AC1 test) |
| 4 | ✅ `✓ read hello.txt`, no permission asked |
| 5 | ✅ `⚠ Allow write?` with the green `+` diff and 5 answers; `1` → file written |
| 6 | ✅ `edit` with `@@` hunk; `4` (Deny) → `✗ edit hello.txt denied`, file unchanged |
| 7 | ✅ `bash ls hello.txt` → `✓ … exit 0` (read-only commands are allowed without asking, [S08] §4); asks for other commands as in #5 |
| 8 | ✅ `/model` picker: prices, filter, `ID:` line, Esc closes |
| 9 | ✅ Picker Enter → `✓ Model set to …`, status bar updates (unit test) |
| 10 | ✅ `/model openai/gpt-5.2` → `✓ Model set to openai/gpt-5.2` |
| 11 | ✅ `/clear` (alias of `/new`) → `✓ Conversation cleared. New session …` |
| 12 | ✅ `/help` lists the commands and keys |
| 13 | ✅ `/nope` → `✗ Unknown command /nope. Try /help` |
| 14 | ✅ Model saved to the user config; relaunch without `-m` shows it |
| 15 | ✅ `-m` wins over the saved model |
| 16 | ✅ 429: `Retrying (n/4)…` warnings, then `✗ <model> failed: Rate limit exceeded` + hint to retry, `/model` or `fallbackModels` |
| 17 | ⏳ Not run: needs a real free model (network, owner approval). Phase 4 was closed on 2026-12-15 at the owner's request with this check still to do |
| K9 | ✅ Fixed: bracketed paste never submits (unit test) |
