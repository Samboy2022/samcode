---
"@samcode-code/core": minor
"@samcode-code/tui": minor
"@samcode-code/cli": minor
---

`/settings` opens a settings screen: groups on the left (General, Appearance, Permissions, Providers, Context, Keybindings, MCP, Privacy, Advanced), fields on the right. Tab chooses the file a change goes to (User, Project or Project local), comments in your config files are kept, invalid values are refused with the reason shown, changes that let SamCode do more without asking are confirmed first, and settings fixed by your organisation show a 🔒. The Permissions group lists the folders you trusted or distrusted, and you can forget a decision there. Theme changes preview as you move and apply right away.

Core: `TrustStore.list()` returns every folder decision.
