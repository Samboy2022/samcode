---
"@samcode-code/core": minor
"@samcode-code/tui": minor
"@samcode-code/cli": minor
---

A more capable input box. ↑ and ↓ bring back earlier prompts (kept between runs) and Ctrl+R searches them. Ctrl+G edits the prompt in your `$EDITOR`. Type `@` to pick a project file, `!` to run a shell command without involving the agent (dangerous commands such as `rm -rf /` are still refused), and `@shot.png` or drag an image into the terminal to attach it for models that can see images. You can keep typing while the agent works: messages are queued and the agent picks them up after its current step. Esc twice clears the input and Ctrl+D on an empty input quits.

Core: `UserInput.queue` queues a message while a turn runs instead of failing with `TURN_IN_PROGRESS`; `runUserShell` and `walk` are exported.
