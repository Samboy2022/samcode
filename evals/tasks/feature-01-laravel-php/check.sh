#!/usr/bin/env bash
set -euo pipefail
grep -q 'function scopeActive' app/Models/Subscription.php && grep -q "active" app/Models/Subscription.php
