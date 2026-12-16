#!/usr/bin/env bash
set -euo pipefail
node -e "import('./src/pricing.mjs').then(m => { if (m.applyDiscount(100, 0.1) !== 90 || m.vipPrice(100) !== 80) process.exit(1); })"
