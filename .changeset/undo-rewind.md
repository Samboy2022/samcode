---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

Undo and rewind (Task 5.8 / S9.2): `CoreAPI.undo` restores all files changed in the last turn (in reverse checkpoint order, deleting created files) and informs the model with a system note; `CoreAPI.rewind(messageId, { files, conversation })` supports files + conversation, conversation only, and files only with a `rewind` JSONL record; `RewindDialog` (wired to `/rewind` and `Esc Esc` on empty input) displays the three modes, prefills the input box on conversation rewind, and shows the limitations notice; `/undo` wired in TUI.
