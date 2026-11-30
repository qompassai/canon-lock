// positive-control.mjs — hermetic proof that the hybrid wrapper's
// fallback path REALLY engages, and that placeholder configs REALLY
// fail loudly. No Firebase project, no network: stub legs only.
//
// This is the control the build brief demands: with a placeholder
// config and a dead cloud leg, the machinery must fail loudly and
// the fallback chain must be visibly exercised — a wrapper that
// silently succeeded here would be a wrapper whose fallback is fake.
//
// Run: npm run control   (Node >= 22.18 strips the .ts types inline)

import assert from 'node:assert/strict';
import {
  assertUsableConfig,
  ConfigPlaceholderError,
  FallbackExhaustedError,
  findPlaceholderKeys,
  generateWithFallback,
  parseStructured,
  planLegs,
  StructuredOutputError,
} from '../src/lib/hybrid-core.ts';

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`PASS ${name}`);
}

// 1. The mode factory plans the documented leg orders.
assert.deepEqual(planLegs('PREFER_ON_DEVICE'), ['device', 'cloud']);
assert.deepEqual(planLegs('ONLY_ON_DEVICE'), ['device']);
assert.deepEqual(planLegs('PREFER_IN_CLOUD'), ['cloud', 'device']);
assert.deepEqual(planLegs('ONLY_IN_CLOUD'), ['cloud']);
ok('planLegs: all four modes plan the documented leg order');

// 2. Placeholder detection: the shipped .env.example values must all
//    be caught (this is the "placeholder config fails loudly" half of
//    the control).
const exampleCfg = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  appId: '',
};
const badKeys = findPlaceholderKeys(exampleCfg);
assert.deepEqual([...badKeys].sort(), ['apiKey', 'appId', 'authDomain', 'projectId']);
assert.throws(
  () => assertUsableConfig('Firebase web config', exampleCfg),
  (e) => e instanceof ConfigPlaceholderError && e.keys.length === 4,
);
assert.deepEqual(findPlaceholderKeys({ apiKey: 'AIza-real-looking', projectId: 'demo-x' }), []);
ok(
  'placeholder config: every placeholder key caught, loud ConfigPlaceholderError, real values pass',
);

// 3. THE FALLBACK CONTROL: device leg dead, cloud leg alive. The
//    chain must engage in order and surface the cloud result with
//    its provenance and the failed device attempt on the trail.
let cloudCalled = 0;
const legsA = {
  device: async () => {
    throw new Error('SENTINEL device leg is dead');
  },
  cloud: async () => {
    cloudCalled += 1;
    return { text: '{"category":"bug","urgency":"high"}', source: 'IN_CLOUD' };
  },
};
const resA = await generateWithFallback(legsA, {
  prompt: 'triage this',
  mode: 'PREFER_ON_DEVICE',
  schema: { requiredKeys: ['category', 'urgency'] },
});
assert.equal(resA.leg, 'cloud');
assert.equal(resA.source, 'IN_CLOUD');
assert.equal(cloudCalled, 1);
assert.equal(resA.attempts.length, 2);
assert.equal(resA.attempts[0].ok, false);
assert.match(resA.attempts[0].error, /SENTINEL device leg is dead/);
assert.deepEqual(resA.parsed, { category: 'bug', urgency: 'high' });
ok('fallback: dead device leg -> cloud result, attempt trail proves the chain engaged');

// 4. Cloud leg dead too: the wrapper must exhaust loudly, not
//    swallow. (Placeholder project + dead cloud is the exact failure
//    the brief wants surfaced, not hidden.)
const legsB = {
  device: async () => {
    throw new Error('SENTINEL device unavailable');
  },
  cloud: async () => {
    throw new Error('SENTINEL cloud 403 app-check-not-registered');
  },
};
await assert.rejects(
  generateWithFallback(legsB, { prompt: 'x', mode: 'PREFER_ON_DEVICE' }),
  (e) =>
    e instanceof FallbackExhaustedError &&
    e.attempts.length === 2 &&
    /SENTINEL cloud 403/.test(e.message),
);
ok('fallback exhausted: both legs dead -> FallbackExhaustedError naming both failures');

// 5. ONLY_ON_DEVICE must never touch the cloud leg.
let cloudTouched = false;
const legsC = {
  device: async () => {
    throw new Error('no nano here');
  },
  cloud: async () => {
    cloudTouched = true;
    return { text: '{}', source: 'IN_CLOUD' };
  },
};
await assert.rejects(
  generateWithFallback(legsC, { prompt: 'x', mode: 'ONLY_ON_DEVICE' }),
  FallbackExhaustedError,
);
assert.equal(cloudTouched, false);
ok('ONLY_ON_DEVICE: cloud leg never invoked');

// 6. Structured-output failure on the device leg escalates: prose
//    instead of JSON is a leg failure, not a result.
const legsD = {
  device: async () => ({ text: 'Sure! The category is bug.', source: 'ON_DEVICE' }),
  cloud: async () => ({ text: '{"category":"bug"}', source: 'IN_CLOUD' }),
};
const resD = await generateWithFallback(legsD, {
  prompt: 'x',
  schema: { requiredKeys: ['category'] },
});
assert.equal(resD.leg, 'cloud');
assert.match(resD.attempts[0].error, /StructuredOutputError/);
assert.throws(() => parseStructured('{"a":1}', { requiredKeys: ['b'] }), StructuredOutputError);
assert.deepEqual(parseStructured('```json\n{"a":1}\n```', { requiredKeys: ['a'] }), { a: 1 });
ok(
  'structured output: prose from device escalates to cloud; fences tolerated; missing keys rejected',
);

// 7. Happy path: device answers, cloud untouched, provenance kept.
let cloudE = 0;
const legsE = {
  device: async () => ({ text: '{"ok":true}', source: 'ON_DEVICE' }),
  cloud: async () => {
    cloudE += 1;
    return { text: '{}', source: 'IN_CLOUD' };
  },
};
const resE = await generateWithFallback(legsE, {
  prompt: 'x',
  schema: { requiredKeys: ['ok'] },
});
assert.equal(resE.leg, 'device');
assert.equal(resE.source, 'ON_DEVICE');
assert.equal(cloudE, 0);
ok('happy path: device result accepted with ON_DEVICE provenance, cloud untouched');

console.log(`\nPOSITIVE CONTROL: ${passed}/7 checks passed`);
