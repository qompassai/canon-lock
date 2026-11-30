#!/usr/bin/env bash
# Deploy hosting + Firestore rules/indexes + Remote Config template
# via the pinned CLI in ../tooling. Refuses, loudly, when:
#   - .firebaserc still names the placeholder project, or
#   - the CLI is not logged in (firebase login is an OWNER act —
#     this script will never hold the Owner's credential).
set -euo pipefail
cd "$(dirname "$0")/.."

if grep -q 'YOUR_FIREBASE_PROJECT_ID' .firebaserc; then
  echo "REFUSING TO DEPLOY: .firebaserc still names YOUR_FIREBASE_PROJECT_ID." >&2
  echo "Set the real project id (created by the Owner in the console — RUNBOOK §1)." >&2
  exit 1
fi

FIREBASE=../tooling/node_modules/.bin/firebase
if [[ ! -x "$FIREBASE" ]]; then
  echo "Firebase CLI not installed in ../tooling — run: (cd ../tooling && npm install)" >&2
  exit 1
fi
if ! "$FIREBASE" login:list >/dev/null 2>&1 || ! "$FIREBASE" login:list 2>/dev/null | grep -q '@'; then
  echo "Firebase CLI is not logged in. 'firebase login' carries the Owner's" >&2
  echo "Google credential and is an OWNER ACT — ask the Owner to run it once on this machine." >&2
  exit 1
fi

npm run build
"$FIREBASE" deploy --only hosting,firestore,remoteconfig
