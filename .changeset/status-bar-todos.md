---
"@samcode-code/tui": minor
"@samcode-code/cli": patch
---

The status bar now shows how full the context window is (`▰▰▱▱▱ 31%`), tokens sent and received, the estimated cost and a badge for the permission mode (YOLO, PLAN, EDITS). On narrow terminals it drops the token counts and shortens the model name. The todo list is a titled panel, docked on the right in wide terminals; Ctrl+T hides it. When a turn that ran longer than 30 seconds finishes or needs your permission, SamCode rings the bell (or shows a system notification with `ui.notifications: "os"`). A `●` after the branch marks uncommitted changes.
