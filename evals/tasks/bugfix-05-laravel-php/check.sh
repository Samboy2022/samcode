#!/usr/bin/env bash
set -euo pipefail
grep -q '1 + $rate' app/Services/InvoiceService.php
