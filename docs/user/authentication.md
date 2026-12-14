# Authentication

> Stub (Build Plan Task 2.4). Full page in the docs epic.

SamCode looks for a provider's key in this order, first match wins:

1. `--api-key` on the command line (not recommended: it ends up in shell history);
2. the provider's environment variable, e.g. `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
   `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY` (full list in `docs/user/providers.md`);
3. `apiKey` in your user config (`provider.<id>.apiKey`, `{env:NAME}` works);
4. a key saved with `samcode auth login`.

## Commands

- `samcode auth login [provider]`: paste the key (typing is hidden), SamCode checks it with one cheap
  request, then saves it. A rejected key is **never** saved. For OpenRouter you can log in with your
  browser instead (OAuth PKCE, nothing to paste). Keys can also be piped: `echo "$KEY" | samcode auth login groq`.
- `samcode auth logout <provider>`: delete the saved key.
- `samcode auth list`: which providers have a key and where it comes from (`env`, `config`,
  `keychain`, `file`). It never prints the key.

## Where saved keys go

The OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service), service
`samcode-code`, account = provider id. On Linux without a secret service, SamCode warns and uses
`<data>/auth.json` instead: AES-256-GCM with a key derived from this machine and user, file mode 0600.
That file is unreadable if copied to another machine, but anyone who can run programs as you can read
it, so prefer installing a keyring (e.g. `gnome-keyring`).

Cloud providers (`google-vertex`, `amazon-bedrock`) use their own credential chains (ADC / AWS profile);
`azure` uses `AZURE_API_KEY` + `AZURE_RESOURCE_NAME`; local servers (`ollama`, `lmstudio`) need nothing.
