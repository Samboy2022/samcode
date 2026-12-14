---
"@samcode-code/core": patch
---

Sessions are stored as append-only JSONL files (`header`, `message`, `part.update`, `meta`, `usage`, `compaction`, `rewind` records, v1) with ULID ids, crash-tolerant replay and a rebuildable `index.json` (Task 2.7).
