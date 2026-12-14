---
"@samcode-code/tui": minor
"@samcode-code/cli": patch
---

New welcome box at the top of the TUI: a large SAMCODE logo in the brand colours, the version, and a summary of the session (model name and id, provider, reasoning effort, agent, project and branch) plus quick hints. Narrow terminals and `--plain` get a one-line logo; ASCII-only mode draws the logo with `#`.
