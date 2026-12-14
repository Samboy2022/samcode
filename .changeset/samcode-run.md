---
"@samcode-code/cli": patch
"@samcode-code/core": patch
---

`samcode run "<prompt>"`: headless runs with text, `--json` or `--stream-json` output, `-m`, `-a`, `--max-steps`, `--max-cost`, `--permission-default allow|deny`, `--continue`/`--session`, piped stdin, and exit codes 0/1/3/130. The npm bundle is now minified and split into lazily loaded chunks (7.7 MB in total, 0.1 MB parsed at startup), and it starts on Node again: `jsonc-parser`'s UMD build had broken it (Task 2.10).
