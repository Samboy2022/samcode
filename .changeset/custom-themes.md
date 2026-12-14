---
"@samcode-code/tui": minor
"@samcode-code/cli": minor
---

Custom themes: put a JSON theme file in `~/.config/samcode/themes/` (`%APPDATA%\samcode\themes\` on Windows), start from any theme with `extends`, name your own colours in `defs`, and change only the tokens you want. Edits apply while SamCode runs. A broken file is explained in the conversation and in `/settings → Appearance`, and SamCode uses `samcode-dark` until it is fixed. Editors get autocomplete from the published `schema/theme.json`. See docs/user/themes.md.
