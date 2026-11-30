#!/usr/bin/env bash
# Production build: typecheck, run the hermetic positive control,
# then bundle. A red control stops the build — the fallback path is
# part of the product, not a nice-to-have.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run check
