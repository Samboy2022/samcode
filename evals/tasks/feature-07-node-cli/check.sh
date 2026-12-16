#!/usr/bin/env bash
set -euo pipefail
node -e "import('./src/args.mjs').then(m => { if (m.parseFlag(['--port', '8080'], 'port') !== '8080') process.exit(1); })"
