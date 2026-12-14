# Custom providers

> Stub (Build Plan Task 2.3). Full page in the docs epic.

Any OpenAI-compatible endpoint (vLLM, LiteLLM, LM Studio, a company gateway, a reseller) can be added
under `provider` in your **user** config, `~/.config/samcode/config.jsonc`:

```jsonc
"provider": {
  "my-gateway": {
    "type": "openai-compatible",
    "name": "Misnova Gateway",
    "baseURL": "https://ai.misnova.com/v1",
    "apiKey": "{env:MISNOVA_AI_KEY}",          // optional
    "headers": { "X-Team": "core" },           // optional, sent with every request
    "models": {
      "qwen3-coder": { "name": "Qwen3 Coder", "context": 262144, "maxOutput": 32768,
                        "cost": { "input": 0.4, "output": 1.6 }, "tools": true, "vision": false }
    }
  }
}
```

Then use `my-gateway/qwen3-coder` as the model.

- `{env:NAME}` inserts an environment variable; `{file:path}` inserts a file's contents (`~/` and paths
  relative to the config file work). Missing ones become empty and print a warning.
- Model defaults when a field is left out: context 128,000, max output 8,192, `tools: true`. Without
  `cost` the price shows as `—`.
- A block for a built-in provider without `type` overrides it: `"anthropic": { "baseURL": "…", "headers": {…}, "apiKey": "…" }`.
- The id `samcode` is reserved.
- `provider` in a project config (`.samcode/config.jsonc`) applies only after you trust the folder,
  so a cloned repo can't redirect your API keys. See the [configuration reference](configuration.md).
