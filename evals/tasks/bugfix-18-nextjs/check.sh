#!/usr/bin/env bash
set -euo pipefail
grep -q 'ok: true' app/api/health/route.ts && grep -q 'status: 200' app/api/health/route.ts
