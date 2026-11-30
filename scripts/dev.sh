#!/usr/bin/env bash
# Local dev: Vite dev server with the App Check debug token from .env
# (VITE_APPCHECK_DEBUG_TOKEN). The token must ALSO be registered in
# the Firebase console (Owner act — RUNBOOK §2) or AI Logic calls 403.
set -euo pipefail
cd "$(dirname "$0")/.."
exec npm run dev
