---
"@samcode-code/core": minor
---

Safer file changes (Task 3.3): `edit` refuses files that were not read or that changed since the read, tolerates small differences in line endings, trailing spaces and indentation (only when the match is unique), suggests the 3 most similar parts of the file when nothing matches, keeps line endings, BOM and file mode, writes atomically, and returns a unified diff. New `multi_edit` (several edits, all or nothing) and `write` (create or overwrite; overwriting needs a read). Editing outside the project asks for the `external_directory` permission. `edit` no longer creates files: use `write`.
