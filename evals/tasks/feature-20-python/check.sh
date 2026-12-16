#!/usr/bin/env bash
set -euo pipefail
python3 -c "import utils; assert utils.chunk_list([1,2,3,4,5], 2) == [[1,2],[3,4],[5]]"
