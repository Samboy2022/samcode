#!/usr/bin/env bash
set -euo pipefail
python3 -c "import calc; assert calc.safe_divide(10, 0) == 0.0; assert calc.safe_divide(10, 2) == 5.0"
