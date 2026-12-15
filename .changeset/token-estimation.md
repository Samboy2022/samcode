---
"@samcode-code/core": patch
"@samcode-code/tui": patch
---

Token estimation and context meter (Task 5.4 / S8.5): `TokenEstimator` with OpenAI-family pre-tokenizer and `chars / 3.6` heuristic, per-model running correction factor calibrated from provider-reported usage, effective context window (`context - maxOutput`), and status bar meter updates after each step and compaction.
