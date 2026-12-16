#!/usr/bin/env bash
set -euo pipefail
grep -q "4105" "${EVAL_RESULT_FILE}"
