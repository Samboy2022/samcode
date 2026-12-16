---
"@samcode-code/tui": minor
"@samcode-code/core": patch
---

New opt-in fullscreen mode (`ui.fullscreen: true`, or Settings → Appearance → Fullscreen): the input box and status bar stay pinned at the bottom while the conversation scrolls above them with the mouse wheel, PgUp/PgDn, Ctrl+Home and Ctrl+End. Scrolled up, the view stays where you are reading while a reply streams; sending a message jumps back to the latest output. To select text, hold Shift (Option in iTerm2) while dragging.
