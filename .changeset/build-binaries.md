---
"@samcode-code/cli": patch
---

Release builds: `bun run build` (npm bundle + binary for this OS) and `bun run build:all` (npm bundle for Node ≥ 22, 8 standalone binaries, archives and SHA256SUMS). Binaries never auto-load `.env`/`bunfig.toml` from the working folder (Task 1.4).
