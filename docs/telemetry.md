# Telemetry Schema & Privacy Promise

SamCode telemetry is **strictly opt-in and off by default**.

## Disabling telemetry

- Run `samcode config set telemetry false` (stops immediately).
- Or set `SAMCODE_TELEMETRY=0` in your environment.

## Events collected (only when opted in)

1. **`app_started`**: `{ version, os, arch, runtime, installMethod }`
2. **`session_completed`**: `{ turns, steps, toolsUsedCounts, providerId, modelFamily, durationBucket, costBucket, exitReason }`
3. **`error`**: `{ code, component }`
4. **`feature_used`**: `{ name }`

Each event includes a random, resettable UUID (`installId` stored in `~/.local/state/samcode/telemetry.json`) and an ISO-8601 UTC timestamp.

## What is NEVER collected

- Prompts, messages, or model outputs
- Source code, diffs, file paths, or repository names
- API keys, tokens, or credentials
- IP addresses (stripped at the ingest worker)
