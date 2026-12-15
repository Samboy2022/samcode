---
"@samcode-code/core": patch
---

Cross-provider message conversion and mid-session model switching (Task 5.6 / S2.5): `convertToModelMessages` drops reasoning parts across providers and keeps them for same-provider continuations, replaces images with `[image omitted: model has no vision]` for non-vision models, normalises tool-call IDs consistently to each provider's constraints (OpenAI 40-char, Mistral 9-char alphanumeric, Anthropic 64-char), and `CoreAPI.setModel` prunes old tool outputs then compacts when switching to a smaller context window.
