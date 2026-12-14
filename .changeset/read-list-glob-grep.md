---
"@samcode-code/core": minor
"@samcode-code/cli": patch
---

New exploration tools (Task 3.2): `read` now numbers lines like `cat -n` with offset/limit (2,000 lines by default), cuts long lines, refuses binary files with their type, sends images to vision models, reads PDFs (≤ 50 pages per call) and Jupyter notebooks, and records a read snapshot for stale-read protection. New `list`, `glob` and `grep` tools respect `.gitignore` and the new `ignore` setting. `grep` uses ripgrep (from PATH, or downloaded once into the cache with a pinned checksum) and falls back to a built-in search.
