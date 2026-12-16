#!/usr/bin/env bash
set -euo pipefail
grep -q 'export function formatCurrency' lib/money.ts
