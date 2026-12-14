# Providers

> Stub (Build Plan Task 2.2). Full page in the docs epic.

SamCode talks to models through one interface (Vercel AI SDK 7). Pick a model with a **model ref**,
`provider/model-id`, for example `anthropic/claude-sonnet-5-5` or `openrouter/deepseek/deepseek-chat`.

| Provider id | Key (env var) | Notes |
|---|---|---|
| `anthropic` | `ANTHROPIC_API_KEY` | |
| `openai` | `OPENAI_API_KEY` | Responses API |
| `google` | `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini (AI Studio) |
| `google-vertex` | Google Cloud credentials (ADC) | needs `GOOGLE_VERTEX_PROJECT`, `GOOGLE_VERTEX_LOCATION` |
| `openrouter` | `OPENROUTER_API_KEY` | hundreds of models, some free |
| `groq` | `GROQ_API_KEY` | |
| `deepseek` | `DEEPSEEK_API_KEY` | |
| `mistral` | `MISTRAL_API_KEY` | |
| `xai` | `XAI_API_KEY` | |
| `azure` | `AZURE_API_KEY` | needs `AZURE_RESOURCE_NAME` |
| `amazon-bedrock` | AWS credential chain | |
| `together` | `TOGETHER_AI_API_KEY` | |
| `fireworks` | `FIREWORKS_API_KEY` | |
| `cerebras` | `CEREBRAS_API_KEY` | |
| `ollama` | none | local, `http://localhost:11434/v1` |
| `lmstudio` | none | local, `http://localhost:1234/v1` |

Provider packages load only when you first use one of their models, so startup stays fast.
`disabledProviders` and `enabledProviders` in config hide providers. The id `samcode` is reserved for SamCode Cloud.

If the provider prefix is wrong you get `PROVIDER_UNKNOWN` with the list of available providers;
a missing key gives `AUTH_FAILED` with the env var to set.
