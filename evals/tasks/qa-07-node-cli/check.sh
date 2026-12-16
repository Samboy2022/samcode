#!/usr/bin/env bash
set -euo pipefail
grep -q "4106" "${EVAL_RESULT_FILE}"
