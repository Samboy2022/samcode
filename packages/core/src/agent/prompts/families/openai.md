## Model Guidance (OpenAI)
- Call tools directly rather than describing which tool you would call.
- When editing files, provide exact, unique surrounding context in `old_string` so replacements match cleanly on the first attempt.
- Keep explanations concise and verify edits by running tests or checks.
