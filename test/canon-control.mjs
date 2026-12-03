// canon-control.mjs — hermetic proof for Canon-Lock's pure core:
// deterministic checks separate an on-palette candidate from an
// off-palette one, prompt/schema shapes carry the bible and all six
// traits, contact-sheet layout math is sound, and verdict aggregation
// follows the documented rules. No DOM, no network, no Firebase:
// synthetic pixel arrays only.
//
// Run: npm run canon-control   (Node >= 22.18 strips .ts types inline)

import assert from 'node:assert/strict';
import {
  aggregateVerdict,
  buildCloudPrompt,
  buildDevicePrompt,
  CLOUD_SCHEMA,
  contactSheetLayout,
  DEVICE_SCHEMA,
  DEVICE_TRAITS,
  deterministicChecks,
  extractImageFacts,
  FIXTURE_BIBLE,
  FIXTURE_PLANTED_DRIFTS,
  histogramDistance,
  normalizeTraits,
  paletteCoverage,
  palettePresence,
  TRAITS,
} from '../src/lib/canon-core.ts';

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`PASS ${name}`);
}

/** Build an RGBA array from [r,g,b,count] runs. */
function pixels(runs, alpha = 255) {
  const total = runs.reduce((s, r) => s + r[3], 0);
  const out = new Uint8ClampedArray(total * 4);
  let i = 0;
  for (const [r, g, b, n] of runs) {
    for (let k = 0; k < n; k++) {
      out[i++] = r;
      out[i++] = g;
      out[i++] = b;
      out[i++] = alpha;
    }
  }
  return { rgba: out, n: total };
}

// 1. Palette extraction: a solid crimson field reads back as crimson.
{
  const { rgba } = pixels([[193, 39, 45, 400]]);
  const facts = extractImageFacts(rgba, 20, 20);
  assert.equal(facts.width, 20);
  assert.equal(facts.hasAlpha, false);
  assert.equal(facts.palette[0].hex, '#C1272D');
  assert.ok(facts.palette[0].fraction > 0.99);
  ok('extractImageFacts: solid field -> dominant hex + fraction ~1');
}

// 2. Alpha detection: one translucent pixel flips hasAlpha.
{
  const { rgba } = pixels([[10, 10, 10, 10]], 128);
  assert.equal(extractImageFacts(rgba, 5, 2).hasAlpha, true);
  ok('extractImageFacts: translucent pixels -> hasAlpha true');
}

// 3. THE DETERMINISTIC CONTROL: on-palette vs off-palette candidate.
//    Runs mirror the fixture drawings' colour masses.
const refRuns = [
  [193, 39, 45, 40], // crimson hair
  [242, 201, 160, 25], // skin
  [31, 51, 80, 20], // navy outfit
  [245, 239, 226, 10], // cream bg
  [14, 124, 123, 3], // teal eyes
  [227, 179, 65, 2], // gold hairpin
];
const ref = extractImageFacts(pixels(refRuns).rgba, 10, 10);
{
  const onModel = extractImageFacts(pixels(refRuns).rgba, 10, 10);
  const covOn = paletteCoverage(onModel, FIXTURE_BIBLE.palette);
  assert.ok(covOn >= 0.95, `on-model coverage ${covOn}`);
  const checksOn = deterministicChecks(FIXTURE_BIBLE, ref, onModel);
  assert.equal(checksOn.find((c) => c.id === 'palette-coverage').status, 'pass');

  const drifted = extractImageFacts(
    pixels([
      [198, 44, 120, 40], // magenta hair (planted drift 3)
      [242, 201, 160, 25], // skin unchanged
      [92, 52, 130, 20], // purple outfit (planted drift 3)
      [214, 226, 214, 10], // pale bg
      [36, 86, 200, 3], // blue eyes (planted drift 1)
      [250, 250, 250, 2], // collar
    ]).rgba,
    10,
    10,
  );
  const covDrift = paletteCoverage(drifted, FIXTURE_BIBLE.palette);
  assert.ok(covDrift < 0.45, `drifted coverage ${covDrift}`);
  const checksDrift = deterministicChecks(FIXTURE_BIBLE, ref, drifted);
  assert.equal(checksDrift.find((c) => c.id === 'palette-coverage').status, 'fail');
  ok(
    `deterministic palette control: on-model coverage ${covOn.toFixed(2)} PASS, drifted ${covDrift.toFixed(2)} FAIL`,
  );
}

// 3b. PAINTERLY CONTROL: colour mass spread over many buckets.
//     A portrait-like candidate whose shades cluster tightly around
//     the bible colours must still pass, even though its six largest
//     buckets hold under 10% of its pixels. (Regression control for
//     the 2026-11-30 cast-grade finding: a fixed top-6 palette capped
//     coverage at the top-6 mass, and the locked Wrenna portrait
//     scored 37% against itself.) The drifted twin clusters around
//     hues shifted 128 in R and must still fail.
{
  const offsets = [
    [0, 0, 0],
    [24, 0, 0],
    [-24, 0, 0],
    [0, 24, 0],
    [0, -24, 0],
    [0, 0, 24],
    [0, 0, -24],
    [24, 24, 0],
    [-24, -24, 0],
    [24, 0, 24],
    [-24, 0, -24],
    [0, 24, -24],
  ];
  const spread = (centres) =>
    centres.flatMap(([r, g, b]) => offsets.map(([dr, dg, db]) => [r + dr, g + dg, b + db, 5]));
  const bibleCentres = [
    [193, 39, 45],
    [14, 124, 123],
    [31, 51, 80],
    [227, 179, 65],
    [242, 201, 160],
    [245, 239, 226],
  ];
  const driftCentres = bibleCentres.map(([r, g, b]) => [r > 127 ? r - 128 : r + 128, g, b]);

  const painterly = extractImageFacts(pixels(spread(bibleCentres)).rgba, 20, 18);
  const top6 = painterly.palette.slice(0, 6).reduce((s, c) => s + c.fraction, 0);
  assert.ok(top6 < 0.45, `painterly top-6 mass ${top6}`);
  const covP = paletteCoverage(painterly, FIXTURE_BIBLE.palette);
  assert.ok(covP >= 0.95, `painterly on-model coverage ${covP}`);
  const checksP = deterministicChecks(FIXTURE_BIBLE, painterly, painterly);
  assert.equal(checksP.find((c) => c.id === 'palette-coverage').status, 'pass');

  const painterlyDrift = extractImageFacts(pixels(spread(driftCentres)).rgba, 20, 18);
  const covPD = paletteCoverage(painterlyDrift, FIXTURE_BIBLE.palette);
  assert.ok(covPD < 0.45, `painterly drifted coverage ${covPD}`);
  const checksPD = deterministicChecks(FIXTURE_BIBLE, painterly, painterlyDrift);
  assert.equal(checksPD.find((c) => c.id === 'palette-coverage').status, 'fail');
  ok(
    `painterly palette control: top-6 mass ${top6.toFixed(2)}, on-model coverage ${covP.toFixed(2)} PASS, drifted ${covPD.toFixed(2)} FAIL`,
  );
}

// 3c. PRESENCE CONTROL (2026-12-02 strengthening): a candidate that
//     drops a bible colour and redistributes its mass over the
//     remaining on-palette colours keeps coverage ~1 but loses
//     presence. The block-3 drifted candidate loses four of six.
{
  const onModel = extractImageFacts(pixels(refRuns).rgba, 10, 10);
  const presOn = palettePresence(onModel, FIXTURE_BIBLE.palette);
  assert.equal(presOn, 1);
  const checksOn = deterministicChecks(FIXTURE_BIBLE, ref, onModel);
  assert.equal(checksOn.find((c) => c.id === 'palette-presence').status, 'pass');

  const dropped = extractImageFacts(
    pixels([
      [193, 39, 45, 40],
      [242, 201, 160, 26],
      [31, 51, 80, 20],
      [245, 239, 226, 10],
      [14, 124, 123, 4],
    ]).rgba,
    10,
    10,
  );
  const covDrop = paletteCoverage(dropped, FIXTURE_BIBLE.palette);
  assert.ok(covDrop >= 0.99, `dropped-colour coverage ${covDrop}`);
  const presDrop = palettePresence(dropped, FIXTURE_BIBLE.palette);
  assert.ok(Math.abs(presDrop - 5 / 6) < 1e-12, `dropped-colour presence ${presDrop}`);

  const drifted = extractImageFacts(
    pixels([
      [198, 44, 120, 40],
      [242, 201, 160, 25],
      [92, 52, 130, 20],
      [214, 226, 214, 10],
      [36, 86, 200, 3],
      [250, 250, 250, 2],
    ]).rgba,
    10,
    10,
  );
  const presDrift = palettePresence(drifted, FIXTURE_BIBLE.palette);
  assert.ok(Math.abs(presDrift - 2 / 6) < 1e-12, `drifted presence ${presDrift}`);
  const checksDrift = deterministicChecks(FIXTURE_BIBLE, ref, drifted);
  assert.equal(checksDrift.find((c) => c.id === 'palette-presence').status, 'fail');
  ok(
    `presence control: on-model ${presOn.toFixed(2)} PASS, dropped-colour ${presDrop.toFixed(2)} at coverage ${covDrop.toFixed(2)}, drifted ${presDrift.toFixed(2)} FAIL`,
  );
}

// 3d. HISTOGRAM CONTROL (2026-12-02 strengthening): identical facts
//     sit at distance 0; the block-3 drifted candidate — whose mass
//     moved buckets wholesale — lands in the warn band; the 3b
//     painterly drift twin, whose every bucket shifted, fails.
{
  const onModel = extractImageFacts(pixels(refRuns).rgba, 10, 10);
  assert.equal(histogramDistance(ref, onModel), 0);
  const checksOn = deterministicChecks(FIXTURE_BIBLE, ref, onModel);
  assert.equal(checksOn.find((c) => c.id === 'histogram-distance').status, 'pass');

  const drifted = extractImageFacts(
    pixels([
      [198, 44, 120, 40],
      [242, 201, 160, 25],
      [92, 52, 130, 20],
      [214, 226, 214, 10],
      [36, 86, 200, 3],
      [250, 250, 250, 2],
    ]).rgba,
    10,
    10,
  );
  const tvDrift = histogramDistance(ref, drifted);
  assert.ok(tvDrift > 0.6 && tvDrift <= 0.8, `drifted histogram distance ${tvDrift}`);
  const checksDrift = deterministicChecks(FIXTURE_BIBLE, ref, drifted);
  assert.equal(checksDrift.find((c) => c.id === 'histogram-distance').status, 'warn');
  ok(
    `histogram control: identical 0.0000 PASS, drifted ${tvDrift.toFixed(4)} WARN (fail band exercised in the fleet core's swap control)`,
  );
}

// 4. Dimension check: same size passes, different aspect fails.
{
  const small = extractImageFacts(pixels([[0, 0, 0, 25]]).rgba, 5, 5);
  const wide = extractImageFacts(pixels([[0, 0, 0, 50]]).rgba, 10, 5);
  const checks = deterministicChecks(FIXTURE_BIBLE, small, wide);
  assert.equal(checks.find((c) => c.id === 'dimensions').status, 'fail');
  ok('deterministic dimensions: aspect change -> fail');
}

// 5. Contact-sheet layout: panels side by side, no overlap, labels fit.
{
  const l = contactSheetLayout(512, 640, 512, 640);
  assert.equal(l.reference.x + l.reference.w <= l.candidate.x, true);
  assert.equal(l.canvasWidth, l.candidate.x + l.candidate.w);
  assert.equal(l.canvasHeight, l.labelBand + 512);
  ok('contactSheetLayout: side-by-side, gap-separated, label band on top');
}

// 6. Prompt + schema shapes carry the bible, the sheet labels, all traits.
{
  const dev = buildDevicePrompt(FIXTURE_BIBLE);
  assert.match(dev, /REFERENCE \(canonical\)/);
  assert.match(dev, /Fixture Faye/);
  for (const t of DEVICE_TRAITS) assert.match(dev, new RegExp(t));
  assert.deepEqual(DEVICE_TRAITS, ['hair', 'eyes', 'outfit', 'accessories', 'palette']);
  assert.deepEqual(DEVICE_SCHEMA.requiredKeys, ['traits', 'summary']);
  const cloud = buildCloudPrompt(FIXTURE_BIBLE);
  assert.match(cloud, /correction/i);
  for (const t of TRAITS) assert.match(cloud, new RegExp(t, 'i'));
  assert.deepEqual(CLOUD_SCHEMA.requiredKeys, ['findings', 'correctionChecklist', 'overall']);
  assert.equal(FIXTURE_PLANTED_DRIFTS.length, 3);
  ok('prompts/schemas: bible + labels + six traits; planted drifts = 3');
}

// 7. Aggregation rules.
{
  const allMatch = TRAITS.map((t) => ({
    trait: t,
    verdict: 'match',
    reason: 'ok',
  }));
  const passChecks = [{ id: 'x', label: 'x', status: 'pass', detail: '' }];
  assert.equal(aggregateVerdict(allMatch, passChecks), 'ON-MODEL');
  const oneDrift = allMatch.map((t, i) => (i === 1 ? { ...t, verdict: 'drift' } : t));
  assert.equal(aggregateVerdict(oneDrift, passChecks), 'DRIFT FLAGGED');
  const oneUnknown = allMatch.map((t, i) => (i === 0 ? { ...t, verdict: 'cannot-tell' } : t));
  assert.equal(aggregateVerdict(oneUnknown, passChecks), 'REVIEW');
  const failChecks = [{ id: 'x', label: 'x', status: 'fail', detail: '' }];
  assert.equal(aggregateVerdict(allMatch, failChecks), 'DRIFT FLAGGED');
  ok('aggregateVerdict: match->ON-MODEL, drift/fail->DRIFT FLAGGED, cannot-tell->REVIEW');
}

// 8. Trait normalisation: improvised verdict words are mapped, never
//    rendered; missing traits are filled as cannot-tell.
{
  const raw = [
    { trait: 'eyes', verdict: 'drifting', reason: 'candidate eyes are blue' },
    { trait: 'palette', verdict: 'not-visible', reason: 'unclear' },
    { trait: 'hair', verdict: 'match', reason: 'same' },
    { trait: 'bogus', verdict: 'drift', reason: 'dropped' },
  ];
  const norm = normalizeTraits(raw);
  assert.equal(norm.length, 6);
  assert.equal(norm.find((t) => t.trait === 'eyes').verdict, 'drift');
  assert.equal(norm.find((t) => t.trait === 'palette').verdict, 'cannot-tell');
  assert.equal(norm.find((t) => t.trait === 'outfit').verdict, 'cannot-tell');
  ok('normalizeTraits: drifting->drift, not-visible->cannot-tell, gaps filled');
}

console.log(`\nCANON CONTROL: ${passed}/11 checks passed`);
