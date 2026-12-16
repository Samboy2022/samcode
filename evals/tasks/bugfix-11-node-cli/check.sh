#!/usr/bin/env bash
set -euo pipefail
node -e "import('./src/slug.mjs').then(m => { if (m.slugify('  Hello World! ') !== 'hello-world') process.exit(1); })"
