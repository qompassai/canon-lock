// gate1.ts — GATE 1 PROOF PAGE (not part of the shipped app).
// Proves the on-device IMAGE path end-to-end through the scaffold's
// real hybrid wrapper (createHybridClient, ONLY_ON_DEVICE, core
// structured-output validation) using a local-only dummy Firebase
// config. The dummy config never reaches the network: ONLY_ON_DEVICE
// plans exactly one leg, and the core guarantees the cloud leg is
// never invoked in that mode. The Owner's real config replaces the
// dummy when the console acts land (RUNBOOK §1).
//
// Driven headlessly by probe/canon-gate.mjs; results land on
// window.__gate for the driver to read.

import { GoogleAIBackend, getAI } from 'firebase/ai';
import { initializeApp } from 'firebase/app';
import {
  aggregateVerdict,
  buildDevicePrompt,
  contactSheetLayout,
  DEVICE_SCHEMA,
  DEVICE_TRAITS,
  FIXTURE_BIBLE,
  normalizeTraits,
} from './lib/canon-core';
import { createHybridClient } from './lib/hybrid';

interface GateState {
  state: string;
  steps: string[];
  availabilityPlain?: string;
  availabilityImage?: string;
  downloadProgress?: number;
  pairs: Record<string, unknown>;
  error?: string;
}

const gate: GateState = { state: 'init', steps: [], pairs: {} };
(window as unknown as { __gate: GateState }).__gate = gate;
const step = (s: string) => {
  gate.steps.push(s);
  const el = document.getElementById('log');
  if (el) el.textContent = gate.steps.join('\n');
};

async function loadImg(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error(`load failed: ${url}`));
    img.src = url;
  });
  return img;
}

function composeSheet(ref: HTMLImageElement, cand: HTMLImageElement): string {
  const layout = contactSheetLayout(
    ref.naturalWidth,
    ref.naturalHeight,
    cand.naturalWidth,
    cand.naturalHeight,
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
    ref,
    layout.reference.x,
    layout.reference.y,
    layout.reference.w,
    layout.reference.h,
  );
  ctx.drawImage(
    cand,
    layout.candidate.x,
    layout.candidate.y,
    layout.candidate.w,
    layout.candidate.h,
  );
  return canvas.toDataURL('image/jpeg', 0.9).replace(/^data:image\/jpeg;base64,/, '');
}

async function run(): Promise<void> {
  gate.state = 'running';
  try {
    const lm = (
      self as unknown as {
        LanguageModel?: {
          availability(opts?: unknown): Promise<string>;
          create(opts?: unknown): Promise<unknown>;
        };
      }
    ).LanguageModel;
    if (!lm) throw new Error('LanguageModel API not present');
    gate.availabilityPlain = await lm.availability();
    step(`availability (plain): ${gate.availabilityPlain}`);
    try {
      gate.availabilityImage = await lm.availability({
        expectedInputs: [{ type: 'text' }, { type: 'image' }],
        expectedOutputs: [{ type: 'text' }],
      });
    } catch (e) {
      gate.availabilityImage = `error: ${e instanceof Error ? e.message : String(e)}`;
    }
    step(`availability (image): ${gate.availabilityImage}`);

    // If the multimodal model needs downloading, pull it now — this
    // run() executes inside the button's user-gesture handler, which
    // is exactly what Chrome requires for model downloads.
    if (gate.availabilityImage === 'downloadable' || gate.availabilityImage === 'downloading') {
      step('downloading multimodal model via LanguageModel.create…');
      const session = (await lm.create({
        expectedInputs: [{ type: 'text' }, { type: 'image' }],
        expectedOutputs: [{ type: 'text' }],
        monitor(m: EventTarget) {
          m.addEventListener('downloadprogress', (e: Event) => {
            gate.downloadProgress = (e as unknown as { loaded: number }).loaded;
          });
        },
      })) as { destroy(): void };
      session.destroy();
      gate.availabilityImage = await lm.availability({
        expectedInputs: [{ type: 'text' }, { type: 'image' }],
        expectedOutputs: [{ type: 'text' }],
      });
      step(`availability (image, after create): ${gate.availabilityImage}`);
    }

    const app = initializeApp({
      apiKey: '<redacted>',
      authDomain: 'canon-lock-gate1.firebaseapp.com',
      projectId: 'canon-lock-gate1',
      appId: '1:100000000000:web:gate1localonly',
    });
    const ai = getAI(app, { backend: new GoogleAIBackend() });
    const hybrid = createHybridClient(ai);
    step('hybrid client created; initializing device model…');
    await hybrid.initializeDeviceModel((p) => {
      gate.downloadProgress = p;
    });
    step('device model initialized');

    const ref = await loadImg('/fixtures/faye-reference.png');
    const which = new URLSearchParams(location.search).get('pair') ?? 'both';
    const pairs = which === 'both' ? ['onmodel', 'drifted'] : [which];
    for (const pair of pairs) {
      step(`running ONLY_ON_DEVICE image pass: ${pair}…`);
      const cand = await loadImg(`/fixtures/faye-${pair}.png`);
      const sheet = composeSheet(ref, cand);
      const result = await hybrid.generate(
        [
          { type: 'text', text: buildDevicePrompt(FIXTURE_BIBLE) },
          { type: 'image', mimeType: 'image/jpeg', dataBase64: sheet },
        ],
        { mode: 'ONLY_ON_DEVICE', schema: DEVICE_SCHEMA },
      );
      const traits = normalizeTraits(result.parsed?.traits, DEVICE_TRAITS);
      gate.pairs[pair] = {
        source: result.source,
        leg: result.leg,
        attempts: result.attempts,
        parsed: result.parsed,
        normalizedTraits: traits,
        overallFromTraits: aggregateVerdict(traits, []),
      };
      step(
        `${pair}: source=${result.source} traits=${JSON.stringify(
          (result.parsed?.traits as unknown[] | undefined)?.length ?? 0,
        )}`,
      );
    }
    gate.state = 'done';
    step('GATE DONE');
  } catch (e) {
    gate.state = 'error';
    gate.error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    step(`ERROR: ${gate.error}`);
  }
}

document.getElementById('run')!.addEventListener('click', () => void run());
