#!/usr/bin/env bash
set -euo pipefail
grep -q "4100" "${EVAL_RESULT_FILE}"
