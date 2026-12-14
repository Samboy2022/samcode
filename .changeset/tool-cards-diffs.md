---
"@samcode-code/tui": minor
---

Tool calls read better: each card is one line with the key argument and a summary (`edit src/app.ts (+2 −1)`, `bash npm test exit 1 · 3.1s`). Edits show a diff with line numbers and the changed words highlighted, side by side in terminals 140 columns or wider. Running commands show their last 10 lines live. Press Ctrl+E to see the last tool call in full.
