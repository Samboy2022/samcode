#!/usr/bin/env bash
set -euo pipefail
grep -q "4102" "${EVAL_RESULT_FILE}"
