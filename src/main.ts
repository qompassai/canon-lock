// main.ts — Canon-Lock: character-consistency QA for game/VN art.
//
// Flow: define a character bible -> load a canonical reference + a
// candidate -> deterministic checks (measured locally) -> on-device
// quick pass over a labelled contact sheet (ONLY_ON_DEVICE) -> cloud
// deep pass over both images (ONLY_IN_CLOUD). Every AI result shows
// the wrapper's per-call inferenceSource; nothing is faked: with a
// placeholder Firebase config the app runs in an explicit LOCAL DEMO
// MODE where cloud features are NOT USABLE (named, not hidden) and
// bibles/verdicts persist to localStorage instead of Firestore.

import { signInAnonymously } from 'firebase/auth';
import {
  aggregateVerdict,
  buildCloudPrompt,
  buildDevicePrompt,
  type CharacterBible,
  CLOUD_RESPONSE_JSON_SCHEMA,
  CLOUD_SCHEMA,
  contactSheetLayout,
  DEVICE_SCHEMA,
  DEVICE_TRAITS,
  deterministicChecks,
  extractImageFacts,
  FIXTURE_BIBLE,
  type ImageFacts,
  normalizeTraits,
  type TraitResult,
} from './lib/canon-core';
import { type CanonStore, FirestoreStore, LocalStore } from './lib/canon-store';
import { type FirebaseSurface, initFirebase } from './lib/firebase-app';
import { placeholderKeys, readFirebaseConfig } from './lib/firebase-config';
import { armDeviceInitOnFirstGesture, createHybridClient, type HybridClient } from './lib/hybrid';

const app = document.getElementById('app')!;

interface LoadedImage {
  img: HTMLImageElement;
  facts: ImageFacts;
  jpegBase64: string;
}

let store: CanonStore = new LocalStore();
let hybrid: HybridClient | null = null;
let reference: LoadedImage | null = null;
let candidate: LoadedImage | null = null;
let lastDeviceTraits: TraitResult[] = [];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function decodeImage(src: string | File): Promise<LoadedImage> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error('image failed to load'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const facts = extractImageFacts(data.data, canvas.width, canvas.height);
  const jpegBase64 = canvas.toDataURL('image/jpeg', 0.9).replace(/^data:image\/jpeg;base64,/, '');
  return { img, facts, jpegBase64 };
}

/** Compose reference+candidate into ONE labelled sheet (device leg). */
function composeContactSheet(): { base64: string; mimeType: string } {
  const r = reference!;
  const c = candidate!;
  const layout = contactSheetLayout(
    r.img.naturalWidth,
    r.img.naturalHeight,
    c.img.naturalWidth,
    c.img.naturalHeight,
    1024,
    true,
  );
  const canvas = document.createElement('canvas');
  canvas.width = layout.canvasWidth;
  canvas.height = layout.canvasHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('REFERENCE (canonical)', layout.reference.x + 8, 26);
  ctx.fillText('CANDIDATE', layout.candidate.x + 8, 26);
  ctx.drawImage(
    r.img,
    layout.reference.x,
    layout.reference.y,
    layout.reference.w,
    layout.reference.h,
  );
  ctx.drawImage(
    c.img,
    layout.candidate.x,
    layout.candidate.y,
    layout.candidate.w,
    layout.candidate.h,
  );
  return {
    base64: canvas.toDataURL('image/jpeg', 0.9).replace(/^data:image\/jpeg;base64,/, ''),
    mimeType: 'image/jpeg',
  };
}

function readBibleForm(): CharacterBible {
  const v = (id: string) =>
    (document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement).value;
  return {
    name: v('b-name'),
    hair: v('b-hair'),
    eyes: v('b-eyes'),
    outfit: v('b-outfit'),
    accessories: v('b-accessories')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean),
    palette: v('b-palette')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    proportions: v('b-proportions'),
  };
}

function renderChecks(): void {
  const el = document.getElementById('checks')!;
  if (!reference || !candidate) {
    el.innerHTML = '<p>Load a reference and a candidate to run checks.</p>';
    return;
  }
  const checks = deterministicChecks(readBibleForm(), reference.facts, candidate.facts);
  el.innerHTML =
    '<table>' +
    checks
      .map(
        (c) =>
          `<tr><td>${esc(c.label)}</td><td><strong>${esc(c.status.toUpperCase())}</strong></td><td>${esc(c.detail)}</td></tr>`,
      )
      .join('') +
    '</table>';
  updateBanner();
}

function updateBanner(): void {
  const el = document.getElementById('banner')!;
  if (!reference || !candidate) {
    el.textContent = '';
    return;
  }
  const checks = deterministicChecks(readBibleForm(), reference.facts, candidate.facts);
  const overall = aggregateVerdict(lastDeviceTraits, checks);
  el.innerHTML = `<h2>Overall: ${esc(overall)}</h2>`;
}

async function runDevicePass(): Promise<void> {
  const out = document.getElementById('device-result')!;
  if (!hybrid) {
    out.innerHTML =
      '<p><strong>NOT USABLE</strong> — the on-device pass runs through ' +
      'Firebase AI Logic, which needs a real Firebase config (Owner ' +
      'console acts, RUNBOOK §1). Nothing was inferred or faked.</p>';
    return;
  }
  if (!reference || !candidate) {
    out.innerHTML = '<p>Load both images first.</p>';
    return;
  }
  out.innerHTML = '<p>Running on-device quick pass…</p>';
  try {
    const bible = readBibleForm();
    const sheet = composeContactSheet();
    const result = await hybrid.generate(
      [
        { type: 'text', text: buildDevicePrompt(bible) },
        { type: 'image', mimeType: sheet.mimeType, dataBase64: sheet.base64 },
      ],
      { mode: 'ONLY_ON_DEVICE', schema: DEVICE_SCHEMA },
    );
    const traits = normalizeTraits(result.parsed?.traits, DEVICE_TRAITS);
    lastDeviceTraits = traits;
    out.innerHTML =
      `<p>Source: <strong>${esc(result.source)}</strong> (leg: ${esc(result.leg)})</p>` +
      '<table>' +
      traits
        .map(
          (t) =>
            `<tr><td>${esc(t.trait)}</td><td><strong>${esc(t.verdict)}</strong></td><td>${esc(t.reason)}</td></tr>`,
        )
        .join('') +
      '</table>' +
      `<p>${esc(String(result.parsed?.summary ?? ''))}</p>`;
    updateBanner();
    await store.saveVerdict({
      bibleName: bible.name,
      overall: aggregateVerdict(
        traits,
        deterministicChecks(bible, reference.facts, candidate.facts),
      ),
      deviceSource: result.source,
      createdAt: Date.now(),
      payload: { traits },
    });
    void renderHistory();
  } catch (e) {
    out.innerHTML = `<p><strong>On-device pass failed:</strong> ${esc(
      e instanceof Error ? e.message : String(e),
    )}</p>`;
  }
}

/** Cloud-path-only downscale: cap the longest edge at 1024 px and
 *  re-encode as JPEG, so a large upload cannot inflate the cloud
 *  request. Deterministic and on-device paths keep the full-res
 *  decode - decodeImage and composeContactSheet are untouched. */
function cloudImageBase64(img: HTMLImageElement): string {
  const maxEdge = 1024;
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9).replace(/^data:image\/jpeg;base64,/, '');
}

async function runCloudPass(): Promise<void> {
  const out = document.getElementById('cloud-result')!;
  if (!hybrid) {
    out.innerHTML =
      '<p><strong>NOT USABLE</strong> — no Firebase config. The cloud ' +
      'deep pass was not attempted and no result was fabricated.</p>';
    return;
  }
  if (!reference || !candidate) {
    out.innerHTML = '<p>Load both images first.</p>';
    return;
  }
  out.innerHTML = '<p>Running cloud deep pass…</p>';
  try {
    const bible = readBibleForm();
    const result = await hybrid.generate(
      [
        { type: 'text', text: buildCloudPrompt(bible) },
        {
          type: 'image',
          mimeType: 'image/jpeg',
          dataBase64: cloudImageBase64(reference.img),
        },
        {
          type: 'image',
          mimeType: 'image/jpeg',
          dataBase64: cloudImageBase64(candidate.img),
        },
      ],
      {
        mode: 'ONLY_IN_CLOUD',
        schema: CLOUD_SCHEMA,
        cloudResponseSchema: CLOUD_RESPONSE_JSON_SCHEMA,
      },
    );
    const findings = (result.parsed?.findings ?? []) as Array<{
      trait: string;
      severity: string;
      finding: string;
    }>;
    const checklist = (result.parsed?.correctionChecklist ?? []) as string[];
    out.innerHTML =
      `<p>Source: <strong>${esc(result.source)}</strong> — overall: <strong>${esc(
        String(result.parsed?.overall ?? ''),
      )}</strong></p>` +
      '<table>' +
      findings
        .map(
          (f) =>
            `<tr><td>${esc(f.trait)}</td><td>${esc(f.severity)}</td><td>${esc(f.finding)}</td></tr>`,
        )
        .join('') +
      '</table>' +
      '<h4>Correction checklist</h4><ul>' +
      checklist.map((c) => `<li>${esc(c)}</li>`).join('') +
      '</ul>';
    await store.saveVerdict({
      bibleName: bible.name,
      overall: String(result.parsed?.overall ?? ''),
      cloudSource: result.source,
      createdAt: Date.now(),
      payload: { findings, checklist },
    });
    void renderHistory();
  } catch (e) {
    out.innerHTML = `<p><strong>Cloud pass failed:</strong> ${esc(
      e instanceof Error ? e.message : String(e),
    )}</p>`;
  }
}

async function renderHistory(): Promise<void> {
  const el = document.getElementById('history')!;
  const verdicts = await store.listVerdicts();
  el.innerHTML =
    `<p>Store: <strong>${esc(store.kind)}</strong> — ${verdicts.length} saved verdict(s)</p>` +
    '<ul>' +
    verdicts
      .slice(0, 10)
      .map(
        (v) =>
          `<li>${esc(new Date(v.createdAt).toLocaleString())} — ${esc(v.bibleName)}: <strong>${esc(v.overall)}</strong>${
            v.deviceSource ? ` (device: ${esc(v.deviceSource)})` : ''
          }${v.cloudSource ? ` (cloud: ${esc(v.cloudSource)})` : ''}</li>`,
      )
      .join('') +
    '</ul>';
}

async function loadFixturePair(kind: 'onmodel' | 'drifted'): Promise<void> {
  reference = await decodeImage('/fixtures/faye-reference.png');
  candidate = await decodeImage(`/fixtures/faye-${kind}.png`);
  lastDeviceTraits = [];
  (document.getElementById('ref-preview') as HTMLImageElement).src = '/fixtures/faye-reference.png';
  (document.getElementById('cand-preview') as HTMLImageElement).src = `/fixtures/faye-${kind}.png`;
  renderChecks();
}

function shell(modeBanner: string): string {
  const b = FIXTURE_BIBLE;
  return `
  <h1>Canon-Lock</h1>
  <p>Character-consistency QA for game &amp; visual-novel art: is this
  new portrait, expression sheet, sprite, or turnaround still the same
  character?</p>
  ${modeBanner}
  <section><h3>1. Character bible</h3>
    <label>Name <input id="b-name" value="${esc(b.name)}"></label>
    <label>Hair <input id="b-hair" value="${esc(b.hair)}"></label>
    <label>Eyes <input id="b-eyes" value="${esc(b.eyes)}"></label>
    <label>Outfit <input id="b-outfit" value="${esc(b.outfit)}"></label>
    <label>Accessories (; separated) <input id="b-accessories" value="${esc(b.accessories.join('; '))}"></label>
    <label>Palette (comma separated hex) <input id="b-palette" value="${esc(b.palette.join(', '))}"></label>
    <label>Proportions <input id="b-proportions" value="${esc(b.proportions)}"></label>
    <button id="save-bible">Save bible</button>
  </section>
  <section><h3>2. Images</h3>
    <button id="fixture-onmodel">Demo pair: On-Model (must pass)</button>
    <button id="fixture-drifted">Demo pair: Drifted (must flag)</button><br>
    <label>Reference <input type="file" id="ref-file" accept="image/*"></label>
    <label>Candidate <input type="file" id="cand-file" accept="image/*"></label><br>
    <img id="ref-preview" alt="reference" width="192">
    <img id="cand-preview" alt="candidate" width="192">
  </section>
  <section><h3>3. Deterministic checks (measured on this machine)</h3>
    <div id="checks"></div>
  </section>
  <div id="banner"></div>
  <section><h3>4. On-device quick pass (contact sheet, ONLY_ON_DEVICE)</h3>
    <button id="run-device">Run on-device pass</button>
    <div id="device-result"></div>
  </section>
  <section><h3>5. Cloud deep pass (both images, ONLY_IN_CLOUD)</h3>
    <button id="run-cloud">Run cloud pass</button>
    <div id="cloud-result"></div>
  </section>
  <section><h3>Verdict history</h3><div id="history"></div></section>`;
}

function wire(): void {
  document
    .getElementById('save-bible')!
    .addEventListener('click', () => void store.saveBible(readBibleForm()));
  document
    .getElementById('fixture-onmodel')!
    .addEventListener('click', () => void loadFixturePair('onmodel'));
  document
    .getElementById('fixture-drifted')!
    .addEventListener('click', () => void loadFixturePair('drifted'));
  document.getElementById('ref-file')!.addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) {
      reference = await decodeImage(f);
      renderChecks();
    }
  });
  document.getElementById('cand-file')!.addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) {
      candidate = await decodeImage(f);
      lastDeviceTraits = [];
      renderChecks();
    }
  });
  document.getElementById('run-device')!.addEventListener('click', () => void runDevicePass());
  document.getElementById('run-cloud')!.addEventListener('click', () => void runCloudPass());
  void renderHistory();
}

async function boot(): Promise<void> {
  const cfg = readFirebaseConfig();
  const bad = placeholderKeys(cfg);
  if (bad.length > 0) {
    store = new LocalStore();
    app.innerHTML = shell(
      `<p><strong>LOCAL DEMO MODE</strong> — Firebase config is NOT ` +
        `USABLE (placeholder keys: ${esc(bad.join(', '))}). Bibles and ` +
        `verdicts persist locally; deterministic checks and the demo ` +
        `fixtures work fully. Cloud features stay disabled — no result ` +
        `will be faked. The Owner's console acts (RUNBOOK §1) light up ` +
        `the AI passes.</p>`,
    );
    wire();
    return;
  }
  try {
    const surface: FirebaseSurface = initFirebase();
    const cred = await signInAnonymously(surface.auth);
    store = new FirestoreStore(surface.db, cred.user.uid);
    hybrid = createHybridClient(surface.ai);
    armDeviceInitOnFirstGesture(hybrid);
    app.innerHTML = shell(
      `<p>Firebase project <strong>${esc(cfg.projectId)}</strong> — ` +
        `Firestore persistence on, hybrid client armed (first click ` +
        `initializes the on-device model).</p>`,
    );
    wire();
  } catch (e) {
    app.innerHTML =
      '<h1>Canon-Lock</h1><p><strong>Boot failed:</strong> ' +
      esc(e instanceof Error ? e.message : String(e)) +
      '</p>';
  }
}

void boot();
