---
"@samcode-code/core": minor
"@samcode-code/cli": minor
---

Folder trust (Task 3.8): a trust decision is saved per folder in `trust.json` and covers its subfolders. In a folder that is not trusted (`samcode run` never asks, so an undecided folder is not trusted), project permission rules from `samcode.jsonc`, `.samcode/config.jsonc` and `.samcode/config.local.jsonc` can only make decisions stricter: their allows, `mode`, `trustedInstallHosts` and removals of protected branches are ignored. `auto` mode is refused there. The core API gains `getTrust`, `setTrust` and `revokeTrust` for the coming trust prompt and settings screen.
