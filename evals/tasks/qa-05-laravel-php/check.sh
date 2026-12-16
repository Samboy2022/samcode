#!/usr/bin/env bash
set -euo pipefail
grep -q "4104" "${EVAL_RESULT_FILE}"
