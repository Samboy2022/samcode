---
"@samcode-code/core": patch
"@samcode-code/cli": patch
---

`AuthStore` with OS keychain storage (encrypted-file fallback with a warning), key resolution flag → env → config → keychain, key verification before saving, OpenRouter OAuth PKCE browser login, `DeviceFlowAuth` interface, and `samcode auth login|logout|list` (Task 2.4). The prototype no longer loads an install-folder `.env`.
