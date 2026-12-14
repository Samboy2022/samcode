---
"@samcode-code/tui": minor
"@samcode-code/cli": minor
"@samcode-code/core": patch
---

Log in without leaving SamCode: `/login [provider]` lists the providers with their key status, then takes a pasted API key (shown masked, checked before it is saved) or, for OpenRouter, a browser login. `/logout [provider]` removes a saved key. A new key works from the next message, with no restart. `/help` now lists every command, and the "no API key" error points to `/login`.
