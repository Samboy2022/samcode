---
"@samcode-code/core": minor
"@samcode-code/cli": minor
---

Permission modes (Task 3.7): each session has a mode — `default`, `acceptEdits` (edits inside the project run without asking), `plan` (no edits; only read-only git commands) or `auto` (everything runs except the hard-deny list). Set it with `SAMCODE_PERMISSION_MODE` or `permission.mode` in config. `auto` is refused in a folder that is not trusted, unless the sandbox is on. `git commit` and `git push` now ask by default, also in `acceptEdits`.
