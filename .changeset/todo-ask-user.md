---
"@samcode-code/core": minor
---

New tools (Task 3.10): `todo_write` and `todo_read` keep the agent's task list. Each change emits `todo.updated` for the todo panel. `ask_user` lets the agent ask you a question, optionally with choices or several answers. The question arrives as `question.asked` and is answered with `CoreAPI.answerQuestion`. In headless runs the tool says no user is available. Questions and permission asks are shown one at a time. The error code `PERMISSION_REQUEST_NOT_FOUND` is now `REQUEST_NOT_FOUND`, since it covers both.
