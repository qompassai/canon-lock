#!/usr/bin/env bash
# Full local gate: positive control + typecheck + bundle.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run check
echo "CHECK OK"
