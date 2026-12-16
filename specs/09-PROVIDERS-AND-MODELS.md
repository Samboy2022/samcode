# 09 — Providers, Models, Auth & Cost

Code: `packages/core/src/provider/`, `packages/models/`, `packages/core/src/cost/`.

---

## 1. Approach

Use **Vercel AI SDK 7** as the single model interface. It gives one API for text generation, structured output and tool calling, plus built-in providers for OpenAI, Anthropic, Google, Bedrock and many more. SamCode adds: a provider registry, auth storage, a model catalogue with prices, per-family prompt variants, retries/fallbacks, cost tracking, and message-history conversion when the user switches models.

## 2. Supported providers at launch

| Provider id | Package | Auth | Notes |
|---|---|---|---|
| `anthropic` | `@ai-sdk/anthropic` | API key | Prompt caching breakpoints, extended thinking, native web search tool |
| `openai` | `@ai-sdk/openai` | API key | Responses API; reasoning effort; prefers `apply_patch` edits for some models |
| `google` | `@ai-sdk/google` | API key (AI Studio) | Gemini; thinking budget; search grounding |
| `google-vertex` | `@ai-sdk/google-vertex` | ADC / service account | Enterprise |
| `openrouter` | `@openrouter/ai-sdk-provider` | API key or **OAuth PKCE login** | Hundreds of models incl. free ones; good default for students |
| `groq` | `@ai-sdk/groq` | key | Fast inference |
| `deepseek` | `@ai-sdk/deepseek` | key | Cheap, strong coding models |
| `mistral` | `@ai-sdk/mistral` | key | Codestral |
| `xai` | `@ai-sdk/xai` | key | Grok |
| `azure` | `@ai-sdk/azure` | key + resource | |
| `amazon-bedrock` | `@ai-sdk/amazon-bedrock` | AWS credentials chain | |
| `together`, `fireworks`, `cerebras` | respective `@ai-sdk/*` | key | |
| `ollama` | OpenAI-compatible (`http://localhost:11434/v1`) | none | Local; model list from `/api/tags` |
| `lmstudio` | OpenAI-compatible (`http://localhost:1234/v1`) | none | Local |
| `openai-compatible` (custom) | `@ai-sdk/openai-compatible` | key optional | Any URL: vLLM, LiteLLM, company gateways, Nigerian resellers |
| `samcode` (future) | same adapter, gateway URL | SamCode Cloud token | Reserved id (18) |

Provider packages are **lazy-loaded** (dynamic import) the first time a model from that provider is used.

### 2.1 Custom provider config
```jsonc
"provider": {
  "my-gateway": {
    "type": "openai-compatible",
    "name": "Misnova Gateway",
    "baseURL": "https://ai.misnova.com/v1",
    "apiKey": "{env:MISNOVA_AI_KEY}",
    "headers": { "X-Team": "core" },
    "models": {
      "qwen3-coder": { "name": "Qwen3 Coder", "context": 262144, "maxOutput": 32768,
                        "cost": { "input": 0.4, "output": 1.6 }, "tools": true, "vision": false }
    }
  }
}
```
`{env:NAME}` and `{file:path}` substitutions are supported in config values.

## 3. Model catalogue (`ModelCatalog`)

```ts
interface ModelInfo {
  ref: ModelRef; provider: string; id: string; name: string; family: 'claude' | 'gpt' | 'gemini' | 'llama' | 'qwen' | 'deepseek' | 'other';
  context: number; maxOutput: number;
  cost: { input: number; output: number; cacheRead?: number; cacheWrite?: number }; // USD per 1M tokens
  capabilities: { tools: boolean; vision: boolean; reasoning: boolean; promptCaching: boolean; pdf: boolean; webSearch: boolean };
  preferredEditFormat?: 'replace' | 'patch';
  releaseDate?: string; deprecated?: boolean; free?: boolean;
}
```
Sources (merged, later wins): bundled snapshot in `@samcode-code/models` (updated each release) → remote catalogue (`models.dev`-style JSON fetched daily, cached; failure is silent) → provider list endpoints (OpenRouter `/models`, Ollama `/api/tags`) → user config overrides.
Models **without tool support** are shown greyed with "chat only" and allowed only in `ask` agent.

## 4. Auth (`AuthStore`)
- Storage: OS keychain via `@napi-rs/keyring` (service `samcode-code`, account `<provider>`). Fallback (headless Linux without secret service): `~/.local/share/samcode/auth.json` encrypted with a machine-derived key + file mode 0600, with a warning.
- Resolution order per provider: CLI flag `--api-key` (not recommended) → env var (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY`, …) → config `apiKey` → keychain.
- `samcode auth login [provider]`: paste key (masked input) with a test call (`/models` list or 1-token completion) before saving; OpenRouter uses OAuth PKCE in the browser with a localhost callback.
- `samcode auth list` shows providers with ✓/✗ and source (env/keychain/config), never the key.
- Future `samcode auth login samcode`: OAuth device-code flow against SamCode Cloud (interface `DeviceFlowAuth` defined now, implemented in 18).

## 5. Message conversion & model switching
Internal messages (05 §5) are provider-neutral. `toModelMessages(session, model)`:
- Drops `reasoning` parts when switching to a different provider (signatures are provider-specific); keeps them for same-provider continuations where required (e.g. Anthropic thinking blocks with signatures).
- Images removed (replaced by `[image omitted: model has no vision]`) for non-vision models.
- Tool call ids normalised to the target provider's format constraints (e.g. length/charset).
- Very old tool outputs pruned first if the new model has a smaller context (then compaction).

## 6. Reasoning / thinking controls
Config `reasoning: { effort: 'low'|'medium'|'high'|'off', budgetTokens? }` per agent or session (`/think high`). Mapped to: Anthropic thinking budget, OpenAI `reasoningEffort`, Gemini `thinkingConfig.thinkingBudget`, OpenRouter `reasoning` param. Unsupported → ignored with a one-time notice.

## 7. Retries and fallback
Retry policy in 07 §1.2. `fallbackModels: ["openrouter/anthropic/claude-sonnet-5-5", "deepseek/deepseek-chat"]` used after retries fail; the TUI shows `Switched to fallback model X`.

## 8. Cost tracking (`CostTracker`)
- Per step: `usage` from provider (input, output, cacheRead, cacheWrite, reasoning) × catalogue prices → `costUsd`. Unknown price → shown as `—` with tokens only.
- Aggregates: turn, session, day (stored in `~/.local/state/samcode/usage-YYYY-MM.jsonl`), by model.
- Budgets: `budget.session`, `budget.daily` in USD; warn at 80 %, stop at 100 % (turn state `budget_exceeded`), user may raise inline.
- Display currency: `currency: { code: "NGN", rate: 1550, source: "manual" }` (rate is user-provided; no network FX call in v1). Format with `Intl.NumberFormat`.
- `/cost` dialog: session breakdown by model and by turn; today; this month.

## 9. Per-family quirks registry
`provider/quirks.ts` holds tested adjustments, e.g.: max parallel tool calls, whether `tool_choice: 'required'` works, JSON schema features unsupported (strip `$ref`, `oneOf` for some providers), temperature constraints for reasoning models, maximum tool name length. Each quirk has an eval or test that proves it.

## 10. Provider smoke tests
Nightly CI job (15 §7) runs a 3-step tool-use task against one cheap model per provider family (keys from repo secrets), and opens an issue on failure.
