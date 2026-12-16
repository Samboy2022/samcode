#!/usr/bin/env bash
set -euo pipefail
grep -q "4103" "${EVAL_RESULT_FILE}"
