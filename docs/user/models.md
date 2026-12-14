# Models

> Stub (Build Plan Task 2.5). Full page in the docs epic.

`samcode models [provider] [--refresh] [--json]` lists every model SamCode knows, with context size and
price (USD per 1M input / output tokens).

```
MODEL                                  CONTEXT  PRICE IN / OUT (per 1M)  NOTES
openrouter/deepseek/deepseek-v4-flash  1M       $0.09 / $0.18
anthropic/claude-sonnet-5-5            1M       $2.00 / $10.00
```

Where the list comes from (later wins for the same model):

1. the snapshot bundled with this release (`@samcode-code/models`, built from models.dev);
2. the remote catalogue, refreshed once a day **after** startup and cached in `<data>/cache/models.json`;
3. provider lists: OpenRouter `/models`, and Ollama `/api/tags` when Ollama is running;
4. your config: `provider.<id>.models.<model>` blocks (only the fields you set change).

A failed refresh is silent and keeps the cached list. `--refresh` fetches now.

Notes: `free` models cost nothing; `—` means the price is unknown; **chat only** models can't use tools,
so only the `ask` agent can use them.
