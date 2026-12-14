---
"@samcode-code/core": minor
"@samcode-code/cli": patch
---

New `bash` tool (Task 3.4): runs commands in your shell (the new `shell` setting picks it; on Windows pwsh, powershell, git-bash or cmd), with a non-interactive environment, live output, colours stripped for the model, `cd` that persists between calls, a timeout (2 min default, 10 max) that stops the command and its child processes (SIGTERM, then SIGKILL after 3 s), and background mode with `bash_output` and `bash_kill`. Background commands stop when the session closes or SamCode exits.
