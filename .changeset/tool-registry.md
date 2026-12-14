---
"@samcode-code/core": patch
---

`ToolRegistry` checks every tool against the [S08] §1 contract, converts Zod input to provider JSON schemas (with per-model schema quirks), and exposes renderer metadata (`render()` → key argument + summary line) (Task 3.1).
