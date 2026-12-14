---
"@samcode-code/core": minor
"@samcode-code/cli": minor
---

Layered configuration (Task 4.1):
- SamCode now reads managed settings, `SAMCODE_*` environment variables, `<project>/.samcode/config.local.jsonc`, `<project>/.samcode/config.jsonc` (or `samcode.jsonc`) and `~/.config/samcode/config.jsonc`, in that order of precedence. In a folder you have not trusted, project files may only set display and model keys.
- New `samcode config get|set|edit|path [--scope user|project|local]`. `set` keeps your comments and refuses invalid values. `get` hides API keys and header values.
- Config errors now show the file, the line and the key.
- `protectedBranches` is a top-level key, as in the configuration reference. It is no longer accepted inside `permission`.
- The prototype's `~/.samcode/config.json` is moved into the new config once. The old file is kept as `config.json.bak`.
- JSON Schema at `schema/config.json` (`bun run gen:schema`) and a generated configuration reference in the docs.
