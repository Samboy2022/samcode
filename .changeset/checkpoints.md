---
"@samcode-code/core": minor
"@samcode-code/cli": minor
---

Checkpoints (Task 3.9): before `edit`, `multi_edit` or `write` changes a file, SamCode saves the file in a private git repository under its data folder. Your own `.git` is never touched. Before `bash` runs in the build agent, it saves the whole project, but only when something changed since the last save. Ignored files, `node_modules`, `vendor` and files over 5 MB are skipped. Without git installed, files are copied instead. Each tool call records its checkpoint id; `/undo` and `/rewind` will use them. Old checkpoints are pruned after 50 turns or 7 days. Settings: `sessions.checkpoints.enabled`, `maxTurns`, `maxFileSizeMb`.
