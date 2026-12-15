---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

`RulesLoader`, `/init`, `/memory`, and `#` memory prefix (Task 5.2 / S8.2): loads global and project rules (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, always-apply `.cursor/rules/*.mdc`, `.github/copilot-instructions.md`), expands `@import` up to depth 3 inside root, lazily loads nested `AGENTS.md` on `read`, enforces the 8k-token budget with `/status` warnings, labels untrusted folders, wires `/init` (via `explore` sub-agent), `/memory` (`$EDITOR`), and `# <note>`.
