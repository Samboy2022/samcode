#!/usr/bin/env bash
set -euo pipefail
grep -q "4107" "${EVAL_RESULT_FILE}"
