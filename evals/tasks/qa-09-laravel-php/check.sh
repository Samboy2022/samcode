#!/usr/bin/env bash
set -euo pipefail
grep -q "4108" "${EVAL_RESULT_FILE}"
