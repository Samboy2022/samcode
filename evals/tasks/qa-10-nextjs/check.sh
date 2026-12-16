#!/usr/bin/env bash
set -euo pipefail
grep -q "4109" "${EVAL_RESULT_FILE}"
