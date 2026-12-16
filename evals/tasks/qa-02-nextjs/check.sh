#!/usr/bin/env bash
set -euo pipefail
grep -q "4101" "${EVAL_RESULT_FILE}"
