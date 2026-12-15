---
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

The model picker has a Free group near the top (free models that can use tools), and typing "free" finds them. Picking a model while SAMCODE_MODEL is set (for example from a .env file) still saves your choice, and now warns that the variable will override it on the next start.
