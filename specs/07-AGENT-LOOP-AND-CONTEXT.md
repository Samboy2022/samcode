# 07 — Agent Loop, Prompts & Context Management

Covers `AgentRunner`, `AgentRegistry`, `ContextBuilder`, `Compactor`, `RulesLoader`, `MentionResolver`, sub-agents,
todo list, and the system prompt structure. Code: `packages/core/src/{agent,context}/`.

---

## 1. The loop (one turn)

```ts
async function runTurn(session: Session, input: UserInput, signal: AbortSignal) {
  session.append(userMessage(input));                       // resolves @mentions, images
  await hooks.run('user_prompt', { session, input });       // may block or add context
  for (let step = 1; step <= cfg.maxSteps; step++) {
    if (session.contextUsage() > cfg.compaction.threshold) await compactor.compact(session);
    const req = contextBuilder.build(session);              // system + rules + env + tools + history
    const stream = streamText({ model, ...req, abortSignal: signal, maxRetries: 0 }); // we own retries
    const assistant = session.startAssistantMessage();
    for await (const part of stream.fullStream) assistant.apply(part); // text/reasoning/tool-call deltas → events
    const calls = assistant.toolCalls();
    costTracker.record(session, await stream.usage, model);
    if (calls.length === 0) break;                          // model finished
    const results = await dispatchTools(session, calls, signal);   // permission → checkpoint → execute
    session.appendToolResults(results);
    if (repetitionDetector.loopDetected(session)) { session.note('Stopped: repeated failing action'); break; }
    if (budget.exceeded(session)) { session.setTurnState('budget_exceeded'); break; }
    drainQueuedUserMessages(session);                       // FR-2.9
  }
  await hooks.run('stop', { session });
  if (!session.title) titleGenerator.generate(session);     // small model, async
}
```

We call the AI SDK's `streamText` **one step at a time** (no automatic multi-step), because we need to insert
permissions, checkpoints, hooks, compaction and queued messages between steps.

### 1.1 Tool dispatch
1. Validate input with the tool's Zod schema → on failure, return a tool error result (`Invalid input: …`) so the model can retry.
2. `PermissionEngine.check(call)` → allow / ask / deny (08 §3). Asks for several calls are shown **one at a time** in request order.
3. For file-changing tools: `CheckpointStore.snapshot(paths)` first.
4. `hooks.run('pre_tool')` (may block with a reason).
5. Execute with timeout and `AbortSignal`. Read-only tools from the same step run in parallel (max 8); others run sequentially in order.
6. Truncate output (> 30,000 chars or > 2,000 lines → keep head 40 % + tail 40 %, write full output to `/tmp/samcode/<call>.txt` and tell the model the path).
7. `hooks.run('post_tool')`.

### 1.2 Errors and retries
| Error | Handling |
|---|---|
| 429 / 529 / 5xx / network | retry 4× with exponential backoff + jitter (1 s, 2 s, 4 s, 8 s; honour `retry-after`), show `Retrying (2/4)…` |
| Context length exceeded | force compaction, retry once |
| Auth (401/403) | stop turn, show `SamCodeError AUTH_FAILED` with `/login` hint |
| Invalid tool call JSON | return error result to model (counts toward repetition detector) |
| Repeated failures after retries | try `fallbackModels` in order if configured, else stop with error |

### 1.3 Repetition detector
Stop and ask the user when: the same tool + same input fails 3 times in a turn, or 4 consecutive identical tool calls, or the step count passes 80 % of `maxSteps` with no file change and no new information (heuristic). Message: `I seem to be stuck repeating "<action>". How should I proceed?`

## 2. Agents

Agent definition (built-in or Markdown file):
```md
---
name: laravel-architect
description: Plans and builds Laravel features following our modular conventions
mode: primary            # primary (Tab-switchable) | subagent | all
model: anthropic/claude-sonnet-5-5
temperature: 0.2
tools: { bash: true, web_fetch: false }
permission:
  edit: ask
  bash: { "php artisan test*": allow, "composer require *": ask, "*": ask }
color: "#E8C07D"
---
You are a senior Laravel engineer. Use modules under app/Modules/... Always write Pest tests...
```

Built-ins (prompts in `core/src/agent/prompts/*.md`):

| Agent | Tools | Behaviour |
|---|---|---|
| `build` | all | default; implements, runs tests, verifies |
| `plan` | read, list, glob, grep, web_fetch, todo, ask_user, task(read-only subagents) | analyses and produces a numbered plan; ends with "Switch to build to implement" |
| `ask` | read-only | answers questions about the code, no changes |
| `debug` | all | hypothesis → instrument → reproduce → fix → verify loop |
| `review` | read-only + `bash` limited to `git diff/log/show` | reviews uncommitted changes or a branch; outputs findings by severity |
| `general` (subagent) | all except `task` | used by `task` for delegated work |
| `explore` (subagent) | read-only | fast codebase search, returns a summary |

## 3. System prompt structure (built by `ContextBuilder`)

Order matters for prompt caching: **stable content first**, volatile last.

1. **Core identity & rules** (per agent; ~1.5k tokens): who you are, be concise, read before edit, prefer `edit` over `write`, verify with tests, never commit unless asked, ask when ambiguous, safety rules.
2. **Model-family adjustments** (`prompts/families/{anthropic,openai,google,generic}.md`): e.g. some models need explicit "call tools, don't describe them"; patch-format preference for some OpenAI models.
3. **Tool usage guide** (short; full specs come via tool schemas).
4. **Rules files** (AGENTS.md etc., §4) — cache breakpoint after this block.
5. **Environment**: OS, shell, cwd, git branch + status summary, date, project file tree (top 2 levels, max 200 entries, respecting `.gitignore`).
6. **Skills index** (names + descriptions only, 12 §5).
7. **History** (messages after the last compaction).

Prompt caching: for Anthropic, add `cacheControl: { type: 'ephemeral' }` breakpoints after (4) and on the last user message; OpenAI/Gemini cache automatically by prefix, so keeping the prefix stable is what matters.

## 4. Rules files (`RulesLoader`)
- Search order: `~/.config/samcode/AGENTS.md` (global) → each directory from git root down to cwd: `AGENTS.md`, then compat files `CLAUDE.md`, `.cursorrules`, `.cursor/rules/*.mdc` (always-apply ones), `.github/copilot-instructions.md`.
- `@import other.md` lines inside rules are expanded (max depth 3, within project).
- Nested `AGENTS.md` in subfolders are loaded **lazily** when the agent reads a file inside that folder (added as a system note).
- Total rules budget: 8k tokens; beyond that, truncate with a warning in `/status`.

## 5. Compaction (`Compactor`)
Trigger: context usage ≥ `compaction.threshold` (default 0.85 of the model's window minus max output), or `/compact`.
1. Choose split point: keep the last `compaction.keepRecentTurns` (default 2) turns intact.
2. Send older messages to the **small model** with the compaction prompt: produce a structured summary — goal, decisions, files changed (paths + what), current state, open todos, errors seen, user preferences expressed.
3. Replace them with one `compaction` part; persist (original messages stay in the log for `/rewind` but are excluded from context).
4. Emit `compaction.completed` with tokens before/after.
Tool-output pruning first (cheaper): before full compaction, replace outputs of old `read`/`grep`/`bash` calls (older than the last 3 turns) with `[output pruned — re-run if needed]`. If that frees ≥ 20 %, skip summarising.

## 6. Mentions and attachments (`MentionResolver`)
- `@src/app.ts` → file part (full content if ≤ 2,000 lines, else first 2,000 + note); `@src/app.ts#L10-40` → range; `@src/` → directory listing; `@https://…` → fetched page (asks permission).
- Images: pasted from clipboard (Ctrl+V where the terminal passes it; else `@path.png`), drag-drop path; sent only to vision-capable models (else warn).
- Fuzzy file picker respects `.gitignore` and `ignore` config.

## 7. Sub-agents (`task` tool)
Input: `{ agent: string, description: string, prompt: string }`. Creates a child session (`parentId`), runs it with its own context and the sub-agent's tools/permissions (permissions **cannot exceed** the parent's), returns the final assistant text (max 4k tokens) as the tool result. Up to 3 sub-agents may run in parallel. UI shows them nested and collapsible. Cost rolls up.

## 8. Todo list
`todo_write({ todos: [{ id, content, status: 'pending' | 'in_progress' | 'completed' }] })` replaces the list; `todo_read()`. Rendered in TodoPanel. The build prompt instructs: use todos for tasks with 3+ steps; keep exactly one `in_progress`.

## 9. Token counting
Use provider-reported usage after each step as truth. For pre-flight estimates (context meter, compaction decision) use a fast estimator: `tiktoken`-compatible encoder for OpenAI-family, characters/3.6 heuristic otherwise, calibrated by comparing with the last reported usage (running correction factor per model).

## 10. Quality levers (to tune with evals, 15)
Tool descriptions wording; examples in prompts; edit tool strictness messages; per-family prompt variants; when to use `apply_patch` vs `edit` (config `edit.format: auto|replace|patch`, auto picks per model family from the catalogue's `preferredEditFormat`).
