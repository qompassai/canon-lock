// store-paths-control.mjs — hermetic regression probe for the
// Firestore path-parity defect the rules behaviour matrix exposed
// (BUILD-LOG addendum, 2026-11-29): FirestoreStore used to build
// collection(db, 'users', uid, 'canonlock', 'bibles') — 4 segments —
// and collection() throws on even segment counts, so every live
// Firestore read/write would have thrown on first use. Demo mode
// (LocalStore) never exercised it, so the defect stayed latent.
//
// This probe exercises the STORE'S OWN path construction against a
// dummy offline Firestore instance (reference construction is pure;
// no network, no emulator) and asserts:
//   1. the store's bibles/verdicts collection refs construct and
//      carry the expected parity-valid paths;
//   2. doc() under those collections constructs (even segments);
//   3. NEGATIVE CONTROL: the old canonlock-nested shapes still
//      throw, in both collection() and doc() form — a probe that
//      cannot reproduce the original throw proves nothing.
//
// Run: npm run store-paths   (Node >= 22.18 strips .ts types inline;
// canon-store.ts is written in erasable TS syntax for this reason)

import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { collection, doc, getFirestore } from 'firebase/firestore';
import { FirestoreStore } from '../src/lib/canon-store.ts';

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`PASS ${name}`);
}

const app = initializeApp(
  { projectId: 'demo-store-paths', apiKey: 'store-paths-probe' },
  'store-paths-probe',
);
const db = getFirestore(app);
const store = new FirestoreStore(db, 'probe-uid');
// col() is TS-private, but at runtime it is the store's own builder —
// the exact code path saveBible/listBibles/saveVerdict/listVerdicts
// all route through. Exercising it directly is the point.
const col = (name) => store.col(name);

// 1. The store's collection constructors no longer throw, and the
//    paths are the parity-valid tree the rules validate.
{
  const bibles = col('bibles');
  assert.equal(bibles.path, 'users/probe-uid/bibles');
  const verdicts = col('verdicts');
  assert.equal(verdicts.path, 'users/probe-uid/verdicts');
  ok('store collection() constructs: users/{uid}/bibles, users/{uid}/verdicts');
}

// 2. Document references under those collections construct too
//    (even segment counts).
{
  const b = doc(col('bibles'), 'b1');
  assert.equal(b.path, 'users/probe-uid/bibles/b1');
  const v = doc(col('verdicts'), 'v1');
  assert.equal(v.path, 'users/probe-uid/verdicts/v1');
  ok('doc() under the store collections constructs (even segment counts)');
}

// 3. Negative control: the pre-fix canonlock-nested shapes still
//    throw the exact errors the behaviour matrix measured.
{
  assert.throws(
    () => collection(db, 'users', 'probe-uid', 'canonlock', 'bibles'),
    /odd number of segments/,
  );
  assert.throws(() => doc(db, 'users/probe-uid/canonlock/bibles/b1'), /even number of segments/);
  ok('negative control: old canonlock-nested shapes still throw');
}

console.log(`STORE-PATHS ${passed}/3 PASS`);
