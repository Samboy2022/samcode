# 13 — Sessions, Checkpoints & Git

Code: `packages/core/src/{session,storage,checkpoint}/`.

---

## 1. Session file format (`<session-id>.jsonl`, versioned)

First line is a header; every following line is one event record. Append-only; `fsync` after each step.
```jsonl
{"v":1,"kind":"header","id":"ses_01J…","cwd":"/home/sam/billsverse","createdAt":"2026-12-09T13:00:00Z","samcodeVersion":"1.0.0"}
{"v":1,"kind":"message","message":{"id":"msg_…","role":"user","parts":[{"type":"text","text":"Add Paystack…"}]}}
{"v":1,"kind":"part.update","messageId":"msg_…","index":2,"part":{"type":"tool_call","state":"completed",…}}
{"v":1,"kind":"meta","title":"Paystack checkout","model":"anthropic/claude-sonnet-5-5","agent":"build"}
{"v":1,"kind":"usage","messageId":"msg_…","usage":{"input":18200,"output":2100,"costUsd":0.084}}
{"v":1,"kind":"compaction","summaryMessageId":"msg_…","replaced":["msg_a","msg_b"]}
{"v":1,"kind":"rewind","toMessageId":"msg_…"}
```
- Streaming deltas are **not** written (only the completed part), keeping files small.
- Loading = replay records; corrupted last line (crash mid-write) is ignored with a warning.
- IDs: ULIDs with prefixes (`ses_`, `msg_`, `call_`, `ckp_`).
- `index.json` caches title/updatedAt/cost/model per session for fast pickers; rebuilt if missing.
- Retention: sessions older than `sessions.retentionDays` (default 90) are archived (gzipped) then deleted after another 30 days; `samcode sessions delete --older-than 30d`.

## 2. Titles
After the first assistant reply, the small model generates a ≤ 6-word title from the first user message; failure → first 50 chars of the message.

## 3. Resume & continue
- `samcode -c`: most recent session for this project root.
- `/resume` / `samcode -r`: picker (03 §6). Resuming re-validates the model (if no longer available → ask to pick one) and re-checks file snapshots (stale-read protection resets: the agent must re-read files before editing).
- Child sessions (sub-agents) are hidden from the picker; viewable inside the parent.

## 4. Export
- Markdown: title, metadata table, messages with tool calls as collapsible `<details>` blocks, diffs in ```diff fences; secrets redacted.
- JSON: the versioned record format (stable contract for future cloud sync — FR-15.3).

## 5. Checkpoints, undo, rewind
Mechanism in 08 §4. Semantics:
| Action | Files | Conversation |
|---|---|---|
| `/undo` | restore all paths changed during the last turn to their pre-turn state; delete created files | add a system note "User undid the last turn's changes" so the model knows |
| `/rewind` → both | restore files to state before selected user message | truncate after that message (records kept in log, flagged) and prefill input with that message for editing |
| `/rewind` → conversation only | unchanged | truncate |
| `/rewind` → files only | restore | add system note |
Limitations shown in the dialog: changes made by external programs or by `bash` in untracked/ignored paths may not be restorable; databases and network side effects are never undone.

## 6. Git integration
- Header shows branch and `●` when dirty (via `git status --porcelain=v2`, cached 2 s).
- Environment block in the prompt includes branch, ahead/behind, and a short status (max 30 files).
- Business rule: no commit/push/branch delete unless the user asked in the current turn. The `build` prompt states this; the permission engine also defaults `git commit*`, `git push*` to `ask` even in `acceptEdits` mode.
- `/commit` (P1): agent reads `git diff --staged` (or all changes), drafts a Conventional Commit message, shows it for edit, then commits. Co-author trailer optional (`git.coAuthor: true` adds `Co-authored-by: SamCode <bot@samcode.dev>`).
- Worktrees (P2): `samcode --worktree <name>` creates a git worktree for parallel sessions.
