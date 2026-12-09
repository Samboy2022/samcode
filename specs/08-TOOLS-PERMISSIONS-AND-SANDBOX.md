# 08 — Tools, Permissions & Sandbox

Code: `packages/core/src/tool/<name>/`, `packages/core/src/permission/`, `packages/core/src/checkpoint/`.

---

## 1. Tool contract

```ts
interface ToolDef<I extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;                         // snake_case, stable
  description: string;                  // model-facing; tuned by evals
  input: I;                             // zod schema → JSON schema for the provider
  category: 'read' | 'edit' | 'execute' | 'network' | 'meta' | 'mcp';
  readOnly: boolean;                    // true ⇒ may run in parallel
  permissionKey(input: z.infer<I>): PermissionSubject;   // what the rules match against
  affectedPaths?(input: z.infer<I>): string[];          // for checkpoints & stale-read checks
  execute(input: z.infer<I>, ctx: ToolContext): Promise<ToolResult>;
}
interface ToolContext { session: Session; cwd: string; signal: AbortSignal; onOutput(chunk: string): void; ask(q: Question): Promise<string>; }
interface ToolResult { output: string; meta?: Record<string, unknown>; isError?: boolean; }
```

## 2. Built-in tools

| Tool | Input (main fields) | Behaviour & limits |
|---|---|---|
| `read` | `path`, `offset?`, `limit?` (default 2,000 lines) | Returns `cat -n` style numbered lines; lines > 2,000 chars truncated; images → image part (vision models); PDFs → extracted text (pdf.js) ≤ 50 pages per call; `.ipynb` → cells; binary → refuse with type info. Records `readSnapshot(path, mtime, hash)` for stale-read protection. |
| `list` | `path`, `ignore?` | Tree, max 500 entries, `.gitignore` aware |
| `glob` | `pattern`, `path?` | Sorted by mtime desc, max 200 results |
| `grep` | `pattern` (regex), `path?`, `glob?`, `type?`, `output_mode: files|content|count`, `-i`, `-n`, `context` | ripgrep; max 200 matches / 30k chars |
| `write` | `path`, `content` | Create or overwrite. Overwrite requires prior `read` of the current version. Creates parent dirs. |
| `edit` | `path`, `old_string`, `new_string`, `replace_all?` | See §2.1 |
| `multi_edit` | `path`, `edits: [{old_string,new_string,replace_all?}]` | Applied in order in memory; all-or-nothing |
| `apply_patch` | `patch` (unified diff or the `*** Begin Patch` format) | Multi-file; fuzzy hunk matching (±3 lines context drift); all-or-nothing |
| `bash` | `command`, `timeout_ms?` (≤ 600,000), `background?`, `description` | §2.2 |
| `bash_output` / `bash_kill` | `id` | Read new output / stop a background process |
| `web_fetch` | `url`, `prompt?` | HTTP GET → readable Markdown (Readability + turndown), max 100 KB; optional summarise with small model; per-domain permission |
| `web_search` | `query` | Provider-native search tool when the model supports it; else configured backend (Brave/Tavily/SearXNG) via plugin; else unavailable |
| `todo_write` / `todo_read` | todos | 07 §8 |
| `task` | `agent`, `description`, `prompt` | Sub-agent, 07 §7 |
| `ask_user` | `question`, `options?`, `multi?` | Dialog; headless → returns "no user available" |
| `lsp_diagnostics` (P1) | `path` | Starts the configured LSP server lazily; returns errors/warnings |
| `skill` (P1) | `name` | Loads a skill's `SKILL.md` into context (12 §5) |

### 2.1 Edit algorithm (`edit`)
1. Resolve path; require it to be inside the project (or allowed extra dirs).
2. **Stale-read check:** file must have been `read` in this session and its current mtime+hash must equal the snapshot; else error `File changed since last read (or never read). Read it again before editing.`
3. Count occurrences of `old_string` exactly (no normalisation).
   - 0 → try **fallback matchers** in order, accepting only if exactly one match: (a) line-ending normalisation (CRLF/LF), (b) trailing-whitespace-insensitive per line, (c) indentation-flexible (same text, different leading whitespace — re-indent `new_string` by the delta). If still 0 → error listing the 3 most similar snippets (by Levenshtein on lines) to help the model.
   - \>1 and not `replace_all` → error `old_string matches N times; include more surrounding context or use replace_all.`
4. Apply; preserve file's original line endings and BOM; write atomically (temp file + rename).
5. Return a unified diff (also used by the TUI), and update the read snapshot so subsequent edits don't need a re-read.
6. If LSP is enabled, append new diagnostics for that file (max 20) to the result.

### 2.2 Bash execution
- Shell: user's `$SHELL` on Unix (`bash`/`zsh` `-lc` disabled by default for speed; `-c`), configurable; Windows: `pwsh` if present, else `powershell`; `shell.windows: "git-bash"` option.
- One **persistent working directory** per session: `cd` in a command persists (we append `; pwd` sentinel and parse it). Env vars do not persist (documented).
- Streams combined stdout/stderr to `tool.output` events; strips ANSI for the model copy, keeps colours for the TUI.
- Output cap 30k chars to the model (head/tail), full output saved to a temp file.
- Timeout → kill process group (SIGTERM, then SIGKILL after 3 s); result says it timed out.
- Interactive commands: stdin closed (`/dev/null`), `CI=1`, `GIT_PAGER=cat`, `PAGER=cat`, `GIT_EDITOR=true`, `npm_config_yes=true` set to avoid hangs.
- Background: returns `{ id }`; output buffered (ring 1 MB); processes killed at session end unless the user chose "keep running".

## 3. Permission engine

### 3.1 Subjects and rules
`permissionKey` produces a subject: `{ tool: 'bash', value: 'npm test' }`, `{ tool: 'edit', value: 'src/app.ts' }`, `{ tool: 'web_fetch', value: 'docs.laravel.com' }`, `{ tool: 'mcp__github__create_issue', value: '' }`.

Rules (config `permission`):
```jsonc
"permission": {
  "mode": "default",                // default | acceptEdits | plan | auto (yolo)
  "edit": "ask",                    // allow | ask | deny, or pattern map
  "bash": { "git status": "allow", "git diff*": "allow", "npm test*": "allow", "rm -rf*": "deny", "*": "ask" },
  "web_fetch": { "*.laravel.com": "allow", "*": "ask" },
  "read": { "**/.env*": "deny", "**/*.pem": "deny", "*": "allow" },
  "external_directory": "ask",
  "mcp__github__*": "ask"
}
```
- Patterns: glob for paths/domains; for bash, **prefix/glob over the normalised command**.
- **Compound commands** (`a && b`, `a | b`, `a; b`, `$(…)`, backticks) are split with a shell parser (`shell-quote` + own handling); each simple command must be allowed; the strictest result wins. Redirections to files count as edits of those paths.
- Specificity: longest matching pattern wins; at equal specificity `deny` > `ask` > `allow`.
- Layers (FR-4.1) merge: higher layers override lower ones per subject pattern; **hard denies** (§3.3) and **managed** settings are final.

### 3.2 Ask flow
`permission.asked` event → TUI `PermissionDialog`. Answers:
| Answer | Effect |
|---|---|
| Allow once | this call only |
| Allow for session | adds session grant for a suggested pattern (e.g. `npm test*`, or the file's directory for edits); user may edit the pattern |
| Always allow in project | writes rule to `.samcode/config.local.jsonc` (git-ignored) |
| Deny | tool result `Denied by user.` |
| Deny with feedback | tool result includes the user's text, e.g. `Use pnpm instead.` |
Headless: asks resolve per `--permission-default deny|allow` (default deny) and exit code 2 if a required action was denied.

### 3.3 Hard-deny list (final)
`rm -rf /`, `rm -rf ~`/`$HOME`, `rm -rf *` at filesystem root, `:(){ :|:& };:`, `mkfs*`, `dd if=* of=/dev/*`, `chmod -R 777 /`, `> /dev/sda*`, `curl|wget … | (sh|bash|zsh|python)` unless host on `permission.trustedInstallHosts`, `git push --force*` to `main|master|production|release/*` (configurable list), writes to `~/.ssh/`, `~/.aws/`, `~/.config/samcode/auth*`.

### 3.4 Modes
| Mode | Edits | Bash | Notes |
|---|---|---|---|
| `default` | ask | ask (safe list allowed) | |
| `acceptEdits` | allow (inside project) | ask | Shift+Tab toggles |
| `plan` | deny | deny (except read-only git) | used by `plan` agent |
| `auto` (`--yolo`) | allow | allow | hard denies still apply; red badge; refuses to start in untrusted folders |

### 3.5 Folder trust
On first run in a folder: "Do you trust the files in this folder?" Untrusted → project config loaded in restricted mode (no hooks, no MCP auto-start, no permission relaxations from project files, rules files still read but shown as untrusted). Stored in `trust.json`.

## 4. Checkpoints (`CheckpointStore`)
- Shadow **bare git repo** per project under `~/.local/share/samcode/projects/<hash>/checkpoints`, using `GIT_DIR` + `GIT_WORK_TREE=<project>` so the user's `.git` is untouched. Requires `git` binary; if missing, fallback = copy files to `checkpoints/files/<id>/`.
- Before a file-changing tool call: `git add -A -- <paths>` + `write-tree` → tree id stored on the tool part (`checkpointId`). Only affected paths are staged (fast).
- `bash` can change anything: before bash in `build` mode, snapshot the whole tracked worktree lazily (stat-based change detection; skip if no files changed since last checkpoint; exclude `node_modules`, `vendor`, `.git`, ignored files, files > 5 MB).
- `/undo` restores paths changed in the last turn to their checkpoint state (and deletes files that were created). `/rewind` lists user messages; choose one → restore files to the state before it and/or truncate the conversation.
- Retention: last 50 turns or 7 days per project (configurable); `git gc` weekly.

## 5. Sandbox (P1)
Config `sandbox: { enabled, network: 'allow'|'deny'|'ask', writablePaths: [...] }`.
| OS | Mechanism |
|---|---|
| macOS | `sandbox-exec` with a generated profile: write only project dir + tmp; network per setting |
| Linux | `bubblewrap` (`bwrap`) with bind mounts: project rw, home ro, tmp rw; `--unshare-net` when network denied |
| Windows / missing tools | Docker (`docker run --rm -v project:/work`) if configured; else sandbox unavailable warning |
When the sandbox is on, `auto` mode is allowed in untrusted folders.
