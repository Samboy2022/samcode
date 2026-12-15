---
"@samcode-code/core": patch
---

`MentionResolver` (Task 5.3 / S8.3): resolves `@file`, `@file#L10-40`, `@dir/`, and `@https://…` mentions and attachments in user messages; truncates files > 2,000 lines with a note; gates protected files (`.env*`, keys, outside paths) and URL fetches through `PermissionEngine.check()`; attaches images only for vision-capable models with a warning otherwise.
