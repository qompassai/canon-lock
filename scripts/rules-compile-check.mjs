// rules-compile-check.mjs — the payload of `npm run rules-check`,
// executed by `firebase emulators:exec` once the Firestore emulator
// is up. It pushes the app's firestore.rules through the emulator's
// own rules engine (the :securityRules endpoint — the same route
// @firebase/rules-unit-testing uses), which COMPILES the ruleset and
// answers 200 only when it compiles clean.
//
// Why not just boot the emulator? Measured on this machine
// (firebase-tools 15.37.0, cloud-firestore-emulator v1.22.0):
// emulators:exec starts the emulator WITHOUT loading the rules file
// at all — a deliberately broken ruleset still exited 0. Boot alone
// is not a compile gate; this endpoint is.

import fs from 'node:fs';

const host = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const project = process.env.RULES_CHECK_PROJECT ?? process.env.GCLOUD_PROJECT ?? 'demo-canon-lock';

const firebaseJson = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
const rulesPath = firebaseJson?.firestore?.rules ?? 'firestore.rules';
const content = fs.readFileSync(rulesPath, 'utf8');

const url = `http://${host}/emulator/v1/projects/${project}:securityRules`;
const res = await fetch(url, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    rules: { files: [{ name: 'firestore.rules', content }] },
  }),
});

if (res.ok) {
  console.log(
    `RULES-CHECK OK: ${rulesPath} compiled clean by the Firestore ` +
      `emulator rules engine (project ${project})`,
  );
  process.exit(0);
}

const body = await res.text();
console.error(`RULES-CHECK FAIL: ${rulesPath} did not compile (HTTP ${res.status}):\n${body}`);
process.exit(1);
