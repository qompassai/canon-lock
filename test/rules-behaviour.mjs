// Canon-Lock Firestore rules BEHAVIOUR tests (emulator).
//
// Runs a 22-case allow/deny matrix against the app's firestore.rules
// via @firebase/rules-unit-testing, plus two positive controls that
// prove the harness can fail (verifier clause):
//   - permissive variant (allow everything): the deny cases MUST
//     flip to allowed, or the matrix's deny results mean nothing;
//   - deny-all variant: the allow cases MUST flip to denied.
// Exit 0 only if the candidate matrix fully passes AND both
// controls trip. Run via `npm run rules-test` (emulators:exec).
//
// Adapted 2026-11-29 from rules-behaviour.mjs.preserved: the only
// change is the path helpers — bibles/verdicts now sit directly
// under users/{uid} (the original canonlock-nested tree was
// parity-invalid; see BUILD-LOG). Cases and controls unchanged.

import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

const [host, portStr] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
const port = Number(portStr);

const candidateRules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');

const PERMISSIVE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true;
    }
  }
}
`;

const DENY_ALL_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
`;

// ---------- fixtures (shapes verified against canon-store.ts) ----------

const goodBible = {
  name: 'Fixture Faye',
  hair: 'crimson-red bob',
  eyes: 'teal-green',
  outfit: 'white sundress',
  accessories: ['gold star hairpin'],
  palette: ['#C41E3A', '#0F766E'],
  proportions: 'petite',
};

const goodVerdictDevice = {
  bibleName: 'Fixture Faye',
  overall: 'ON-MODEL',
  createdAt: 1730000000000,
  payload: { traits: [{ trait: 'eyes', status: 'match' }] },
  deviceSource: 'ON_DEVICE',
};

const goodVerdictCloud = {
  bibleName: 'Fixture Faye',
  overall: 'drift',
  createdAt: 1730000001000,
  payload: {
    findings: [{ trait: 'eyes', note: 'blue vs teal-green' }],
    checklist: ['fix eye colour'],
  },
  cloudSource: 'IN_CLOUD',
};

const biblePath = (uid, id) => `users/${uid}/bibles/${id}`;
const verdictPath = (uid, id) => `users/${uid}/verdicts/${id}`;

// ---------- case matrix ----------
// cat 'allow' = operation must succeed under the candidate rules.
// cat 'deny'  = operation must be rejected under the candidate rules.
// Cases run sequentially in listed order (A4 deletes what A1 made).

function buildCases({ alice, bob, anon }) {
  return [
    // --- allow: owner on own well-formed documents ---
    {
      id: 'A1',
      cat: 'allow',
      desc: 'alice creates own well-formed bible',
      op: () => setDoc(doc(alice, biblePath('alice', 'b2')), goodBible),
    },
    {
      id: 'A2',
      cat: 'allow',
      desc: 'alice reads own bible',
      op: () => getDoc(doc(alice, biblePath('alice', 'b1'))),
    },
    {
      id: 'A3',
      cat: 'allow',
      desc: 'alice updates own bible (well-formed)',
      op: () =>
        updateDoc(doc(alice, biblePath('alice', 'b1')), { ...goodBible, name: 'Fixture Faye II' }),
    },
    {
      id: 'A4',
      cat: 'allow',
      desc: 'alice deletes own bible',
      op: () => deleteDoc(doc(alice, biblePath('alice', 'b2'))),
    },
    {
      id: 'A5',
      cat: 'allow',
      desc: 'alice creates own verdict (device flavour)',
      op: () =>
        setDoc(doc(alice, verdictPath('alice', 'v2')), {
          ...goodVerdictDevice,
          createdAt: 1730000002000,
        }),
    },
    {
      id: 'A6',
      cat: 'allow',
      desc: 'alice creates own verdict (cloud flavour)',
      op: () => setDoc(doc(alice, verdictPath('alice', 'v3')), goodVerdictCloud),
    },
    {
      id: 'A7',
      cat: 'allow',
      desc: 'alice reads own verdict',
      op: () => getDoc(doc(alice, verdictPath('alice', 'v1'))),
    },
    {
      id: 'A8',
      cat: 'allow',
      desc: 'alice updates own verdict, createdAt unchanged',
      op: () =>
        updateDoc(doc(alice, verdictPath('alice', 'v1')), {
          ...goodVerdictDevice,
          overall: 'REVIEW',
        }),
    },

    // --- deny: cross-user and unauthenticated access ---
    {
      id: 'D1',
      cat: 'deny',
      desc: "bob reads alice's bible",
      op: () => getDoc(doc(bob, biblePath('alice', 'b1'))),
    },
    {
      id: 'D2',
      cat: 'deny',
      desc: "bob reads alice's verdict",
      op: () => getDoc(doc(bob, verdictPath('alice', 'v1'))),
    },
    {
      id: 'D3',
      cat: 'deny',
      desc: "bob writes into alice's tree",
      op: () => setDoc(doc(bob, biblePath('alice', 'evil')), goodBible),
    },
    {
      id: 'D4',
      cat: 'deny',
      desc: "unauthenticated reads alice's bible",
      op: () => getDoc(doc(anon, biblePath('alice', 'b1'))),
    },
    {
      id: 'D5',
      cat: 'deny',
      desc: 'unauthenticated writes a bible',
      op: () => setDoc(doc(anon, biblePath('anon', 'x')), goodBible),
    },

    // --- deny: malformed writes by the owner herself ---
    {
      id: 'M1',
      cat: 'deny',
      desc: 'bible missing required field (proportions)',
      op: () => {
        const { proportions, ...rest } = goodBible;
        return setDoc(doc(alice, biblePath('alice', 'm1')), rest);
      },
    },
    {
      id: 'M2',
      cat: 'deny',
      desc: 'bible field wrong type (name: 42)',
      op: () => setDoc(doc(alice, biblePath('alice', 'm2')), { ...goodBible, name: 42 }),
    },
    {
      id: 'M3',
      cat: 'deny',
      desc: 'bible oversized string (name 201 chars)',
      op: () =>
        setDoc(doc(alice, biblePath('alice', 'm3')), { ...goodBible, name: 'x'.repeat(201) }),
    },
    {
      id: 'M4',
      cat: 'deny',
      desc: 'bible oversized list (accessories 51 entries)',
      op: () =>
        setDoc(doc(alice, biblePath('alice', 'm4')), {
          ...goodBible,
          accessories: Array(51).fill('pin'),
        }),
    },
    {
      id: 'M5',
      cat: 'deny',
      desc: 'bible extra field',
      op: () => setDoc(doc(alice, biblePath('alice', 'm5')), { ...goodBible, bogus: true }),
    },
    {
      id: 'M6',
      cat: 'deny',
      desc: 'verdict overall out of enum',
      op: () =>
        setDoc(doc(alice, verdictPath('alice', 'm6')), {
          ...goodVerdictDevice,
          overall: 'SOMEWHAT OFF',
        }),
    },
    {
      id: 'M7',
      cat: 'deny',
      desc: 'verdict payload with bad key',
      op: () =>
        setDoc(doc(alice, verdictPath('alice', 'm7')), {
          ...goodVerdictDevice,
          payload: { bogus: [] },
        }),
    },
    {
      id: 'M8',
      cat: 'deny',
      desc: 'verdict missing required field (payload)',
      op: () => {
        const { payload, ...rest } = goodVerdictDevice;
        return setDoc(doc(alice, verdictPath('alice', 'm8')), rest);
      },
    },
    {
      id: 'M9',
      cat: 'deny',
      desc: 'verdict createdAt tampered on update',
      op: () =>
        updateDoc(doc(alice, verdictPath('alice', 'v1')), {
          ...goodVerdictDevice,
          overall: 'REVIEW',
          createdAt: 1730000000999,
        }),
    },
  ];
}

// ---------- phase runner ----------

async function runPhase(label, projectId, rules) {
  const testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules, host, port },
  });
  try {
    // Seed alice's tree with rules disabled so every phase starts
    // from identical data regardless of the rules under test.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, biblePath('alice', 'b1')), goodBible);
      await setDoc(doc(db, verdictPath('alice', 'v1')), goodVerdictDevice);
    });

    const ctxs = {
      alice: testEnv.authenticatedContext('alice').firestore(),
      bob: testEnv.authenticatedContext('bob').firestore(),
      anon: testEnv.unauthenticatedContext().firestore(),
    };

    const results = [];
    for (const c of buildCases(ctxs)) {
      let outcome;
      let code = '';
      try {
        await c.op();
        outcome = 'allowed';
      } catch (err) {
        outcome = 'denied';
        code = err && err.code ? String(err.code) : 'unknown';
      }
      results.push({ ...c, outcome, code });
    }
    return results;
  } finally {
    await testEnv.cleanup();
  }
}

function tally(results) {
  const allow = results.filter((r) => r.cat === 'allow');
  const deny = results.filter((r) => r.cat === 'deny');
  return {
    allowOk: allow.filter((r) => r.outcome === 'allowed').length,
    allowTotal: allow.length,
    denyOk: deny.filter((r) => r.outcome === 'denied').length,
    denyTotal: deny.length,
  };
}

// ---------- candidate phase ----------

console.log(`Firestore emulator at ${host}:${port}`);
const candidate = await runPhase('candidate', 'demo-rules-candidate', candidateRules);
console.log('\n=== CANDIDATE RULES (the app firestore.rules) ===');
for (const r of candidate) {
  const expected = r.cat === 'allow' ? 'allowed' : 'denied';
  const pass = r.outcome === expected;
  const oddCode =
    r.outcome === 'denied' && r.code && r.code !== 'permission-denied'
      ? ` [NON-STANDARD CODE: ${r.code}]`
      : '';
  console.log(
    `${pass ? 'PASS' : 'FAIL'} ${r.id} [expect ${expected}, got ${r.outcome}] ${r.desc}${oddCode}`,
  );
}
const ct = tally(candidate);
const candidatePass = ct.allowOk === ct.allowTotal && ct.denyOk === ct.denyTotal;
console.log(
  `candidate matrix: allow ${ct.allowOk}/${ct.allowTotal}, deny ${ct.denyOk}/${ct.denyTotal} -> ${candidatePass ? 'PASS' : 'FAIL'}`,
);

// ---------- positive controls ----------

const permissive = await runPhase('permissive', 'demo-rules-permissive', PERMISSIVE_RULES);
const pt = tally(permissive);
const permissiveTripped = pt.denyOk < pt.denyTotal;
console.log(
  `\nCONTROL permissive-rules: deny cases still denied ${pt.denyOk}/${pt.denyTotal} -> ${permissiveTripped ? 'TRIPPED (harness detects missing protection)' : 'NOT TRIPPED'}`,
);

const denyAll = await runPhase('deny-all', 'demo-rules-denyall', DENY_ALL_RULES);
const dt = tally(denyAll);
const denyAllTripped = dt.allowOk < dt.allowTotal;
console.log(
  `CONTROL deny-all-rules: allow cases still allowed ${dt.allowOk}/${dt.allowTotal} -> ${denyAllTripped ? 'TRIPPED (harness detects over-denial)' : 'NOT TRIPPED'}`,
);

// ---------- verdict ----------

const ok = candidatePass && permissiveTripped && denyAllTripped;
console.log(
  `\nRULES-TEST ${ok ? 'PASS' : 'FAIL'}: matrix ${candidatePass ? 'PASS' : 'FAIL'}, permissive control ${permissiveTripped ? 'TRIPPED' : 'NOT TRIPPED'}, deny-all control ${denyAllTripped ? 'TRIPPED' : 'NOT TRIPPED'}`,
);
process.exit(ok ? 0 : 1);
