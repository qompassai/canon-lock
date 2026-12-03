// canon-core.ts — Canon-Lock's pure brain: character bibles,
// deterministic image checks, contact-sheet layout, AI prompt/schema
// shapes, and verdict aggregation. Zero DOM, zero Firebase imports:
// everything here is exercised hermetically by test/canon-control.mjs
// with synthetic pixel data. The browser layer (main.ts) decodes real
// images into the plain shapes this module consumes.

export interface CharacterBible {
  name: string;
  hair: string;
  eyes: string;
  outfit: string;
  /** Signature accessories that must be present, comma-free list. */
  accessories: string[];
  /** Bible palette as #RRGGBB hex strings. */
  palette: string[];
  proportions: string;
}

export interface ImageFacts {
  width: number;
  height: number;
  hasAlpha: boolean;
  /**
   * Dominant colours, largest first. Extraction keeps buckets until
   * they cover at least PALETTE_MASS_FLOOR of all pixels (hard cap
   * PALETTE_MAX_COLORS), so fractions sum to ~1 for flat art and to
   * at least the floor for painterly art.
   */
  palette: Array<{ hex: string; fraction: number }>;
}

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface DeterministicCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export type TraitVerdict = 'match' | 'drift' | 'cannot-tell';

export interface TraitResult {
  trait: string;
  verdict: TraitVerdict;
  reason: string;
}

export const TRAITS = ['hair', 'eyes', 'outfit', 'accessories', 'palette', 'proportions'] as const;

/**
 * Traits the ON-DEVICE quick pass judges. Proportions is deliberately
 * excluded: measured across three gate runs on primo (2026-11-29),
 * the on-device model returned contradictory proportion verdicts on
 * pixel-identical head geometry ("slightly wider" in one run,
 * "slightly less broad" in another) — noise, not signal. Proportions
 * are covered where they can be measured (the deterministic
 * dimensions/aspect check) and judged by the cloud deep pass, whose
 * prompt keeps all six traits.
 */
export const DEVICE_TRAITS = TRAITS.filter((t) => t !== 'proportions');

// ---------------------------------------------------------------------
// Colour math + palette extraction (deterministic, measured facts)
// ---------------------------------------------------------------------

export function hexToRgb(hex: string): [number, number, number] {
  const m = hex.replace('#', '');
  return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => n.toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** Euclidean distance in RGB space (0 = identical, ~441 = max). */
export function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Palette extraction depth. A fixed top-6 palette cannot represent
 * painterly art: a real portrait spreads its pixel mass over hundreds
 * of quantisation buckets, so the six largest hold only ~0.37 of the
 * mass — and any coverage measured against that palette is capped at
 * 0.37 no matter what the bible says (the 2026-11-30 cast-grade
 * finding: the locked Wrenna portrait scored 37% against itself).
 * Extraction therefore keeps the largest buckets until their combined
 * mass reaches PALETTE_MASS_FLOOR, always returning at least the
 * caller's maxColors and never more than PALETTE_MAX_COLORS.
 */
export const PALETTE_MASS_FLOOR = 0.9;
export const PALETTE_MAX_COLORS = 24;

/**
 * Extract image facts from raw RGBA pixels: dimensions, whether any
 * pixel is non-opaque, and the dominant colours (4-bit-per-channel
 * quantisation buckets, averaged back to representative colours).
 */
export function extractImageFacts(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  maxColors = 6,
): ImageFacts {
  const buckets = new Map<string, { n: number; r: number; g: number; b: number }>();
  let hasAlpha = false;
  let total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const a = rgba[i + 3];
    if (a < 255) hasAlpha = true;
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bucket.n += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    buckets.set(key, bucket);
    total += 1;
  }
  const sorted = [...buckets.values()].sort((x, y) => y.n - x.n);
  const kept: typeof sorted = [];
  let keptMass = 0;
  for (const bk of sorted) {
    if (kept.length >= PALETTE_MAX_COLORS) break;
    if (kept.length >= maxColors && keptMass >= PALETTE_MASS_FLOOR) break;
    kept.push(bk);
    keptMass += total > 0 ? bk.n / total : 0;
  }
  const palette = kept.map((bk) => ({
    hex: rgbToHex(Math.round(bk.r / bk.n), Math.round(bk.g / bk.n), Math.round(bk.b / bk.n)),
    fraction: total > 0 ? bk.n / total : 0,
  }));
  return { width, height, hasAlpha, palette };
}

/**
 * Share of the candidate's extracted dominant-colour mass that sits
 * within `threshold` RGB distance of SOME bible palette colour. The
 * denominator is the extracted palette's own mass, not all pixels:
 * the score measures palette agreement, so an image scores the same
 * whether its mass is concentrated (flat art) or spread over many
 * buckets (painterly art). A candidate drawn from the bible palette
 * scores near 1; an off-palette candidate scores low. Measured fact,
 * not an AI opinion.
 */
export function paletteCoverage(
  candidate: ImageFacts,
  biblePalette: string[],
  threshold = 64,
): number {
  const bible = biblePalette.map(hexToRgb);
  let covered = 0;
  let mass = 0;
  for (const c of candidate.palette) {
    mass += c.fraction;
    const rgb = hexToRgb(c.hex);
    if (bible.some((b) => colorDistance(rgb, b) <= threshold)) {
      covered += c.fraction;
    }
  }
  return mass > 0 ? covered / mass : 0;
}

/**
 * Strengthened statistic, term 2 (2026-12-02): per-colour PRESENCE.
 * The fraction of bible palette colours that appear in the candidate
 * at all — some candidate colour within `threshold` RGB distance.
 * Coverage is mass-weighted and one-directional: a candidate that
 * drops a bible colour entirely and redistributes its mass over the
 * remaining on-palette colours keeps a high coverage. Presence is
 * unweighted and counts the absence, whatever the mass. An authored
 * bible can list a colour the reference art itself never uses (the
 * Faye fixture bible does), so identity against an authored bible
 * floors at 5/6, not 1 — the thresholds are derived from that
 * evidence and shared with the fleet core (PARITY.md).
 */
export function palettePresence(
  candidate: ImageFacts,
  biblePalette: string[],
  threshold = 64,
): number {
  if (biblePalette.length === 0) return 0;
  const cand = candidate.palette.map((c) => hexToRgb(c.hex));
  let found = 0;
  for (const h of biblePalette) {
    const b = hexToRgb(h);
    if (cand.some((c) => colorDistance(b, c) <= threshold)) found += 1;
  }
  return found / biblePalette.length;
}

/** The 4-bit-per-channel quantisation bucket of a colour, packed
 *  into one number so buckets sort in (r, g, b) order. A palette
 *  entry's hex is its bucket's average colour, which always lies
 *  inside the bucket's cell, so re-quantising the hex recovers the
 *  bucket exactly. */
function bucketKey(rgb: [number, number, number]): number {
  return ((rgb[0] >> 4) * 16 + (rgb[1] >> 4)) * 16 + (rgb[2] >> 4);
}

/**
 * Strengthened statistic, term 3 (2026-12-02): HISTOGRAM DISTANCE
 * between the candidate's and the reference's colour distributions —
 * total variation distance (half the L1 distance) over quantisation
 * buckets, each side normalised by its own extracted palette mass.
 * Unlike coverage there is NO tolerance ball: mass that moved to a
 * different bucket counts in full, wherever it landed. That is what
 * makes a channel swap on a near-achromatic palette visible at all:
 * the swap leaves every swapped colour within tolerance 64 of SOME
 * bible colour (coverage and presence stay 1.0), but the skin and
 * accent mass lands in different buckets (Prima keeper vs her swap:
 * 0.7559). The cost is sensitivity to legitimate redistribution —
 * same-character stills measure up to ~0.59 — so the fail line sits
 * at 0.80 and the warn band routes to review rather than
 * hard-stopping. Summation runs over bucket keys in sorted order so
 * both implementations produce the identical float.
 */
export function histogramDistance(reference: ImageFacts, candidate: ImageFacts): number {
  const distMap = (facts: ImageFacts): { map: Map<number, number>; mass: number } => {
    const map = new Map<number, number>();
    let mass = 0;
    for (const c of facts.palette) {
      mass += c.fraction;
      const k = bucketKey(hexToRgb(c.hex));
      map.set(k, (map.get(k) ?? 0) + c.fraction);
    }
    return { map, mass };
  };
  const a = distMap(reference);
  const b = distMap(candidate);
  if (a.mass === 0 && b.mass === 0) return 0;
  if (a.mass === 0 || b.mass === 0) return 1;
  const keys = [...new Set([...a.map.keys(), ...b.map.keys()])].sort((x, y) => x - y);
  let sum = 0;
  for (const k of keys) {
    const x = (a.map.get(k) ?? 0) / a.mass;
    const y = (b.map.get(k) ?? 0) / b.mass;
    sum += Math.abs(x - y);
  }
  return 0.5 * sum;
}

/** Verdict thresholds for the strengthened terms (shared with the
 *  fleet core; see PARITY.md for the evidence they derive from). */
export const PRESENCE_PASS = 0.8;
export const PRESENCE_WARN = 0.55;
export const HISTOGRAM_PASS = 0.6;
export const HISTOGRAM_WARN = 0.8;

export function presenceStatus(presence: number): CheckStatus {
  if (presence >= PRESENCE_PASS) return 'pass';
  if (presence >= PRESENCE_WARN) return 'warn';
  return 'fail';
}

export function histogramStatus(distance: number): CheckStatus {
  if (distance <= HISTOGRAM_PASS) return 'pass';
  if (distance <= HISTOGRAM_WARN) return 'warn';
  return 'fail';
}

// ---------------------------------------------------------------------
// Deterministic checks (run locally, before any AI call)
// ---------------------------------------------------------------------

export function deterministicChecks(
  bible: CharacterBible,
  reference: ImageFacts,
  candidate: ImageFacts,
): DeterministicCheck[] {
  const checks: DeterministicCheck[] = [];

  const sameSize = reference.width === candidate.width && reference.height === candidate.height;
  const refAspect = reference.width / reference.height;
  const candAspect = candidate.width / candidate.height;
  checks.push({
    id: 'dimensions',
    label: 'Dimensions',
    status: sameSize ? 'pass' : Math.abs(refAspect - candAspect) < 0.02 ? 'warn' : 'fail',
    detail: sameSize
      ? `candidate matches reference at ${candidate.width}x${candidate.height}`
      : `candidate ${candidate.width}x${candidate.height} vs reference ` +
        `${reference.width}x${reference.height} (aspect ${candAspect.toFixed(2)} ` +
        `vs ${refAspect.toFixed(2)})`,
  });

  checks.push({
    id: 'alpha',
    label: 'Transparency',
    status: candidate.hasAlpha === reference.hasAlpha ? 'pass' : 'warn',
    detail: candidate.hasAlpha
      ? 'candidate carries an alpha channel'
      : 'candidate is fully opaque (no alpha channel content)',
  });

  const coverage = paletteCoverage(candidate, bible.palette);
  checks.push({
    id: 'palette-coverage',
    label: 'Palette coverage',
    status: coverage >= 0.7 ? 'pass' : coverage >= 0.45 ? 'warn' : 'fail',
    detail:
      `${(coverage * 100).toFixed(0)}% of the candidate's dominant colours ` +
      `fall inside the bible palette (${bible.palette.join(', ')})`,
  });

  const presence = palettePresence(candidate, bible.palette);
  checks.push({
    id: 'palette-presence',
    label: 'Palette presence',
    status: presenceStatus(presence),
    detail:
      `${(presence * 100).toFixed(0)}% of the bible palette colours ` + 'appear in the candidate',
  });

  const hist = histogramDistance(reference, candidate);
  checks.push({
    id: 'histogram-distance',
    label: 'Histogram distance',
    status: histogramStatus(hist),
    detail:
      `histogram distance ${hist.toFixed(4)} between candidate and reference ` +
      'colour distributions (0 = identical)',
  });

  const candHexes = candidate.palette.map((c) => c.hex).join(', ');
  checks.push({
    id: 'candidate-palette',
    label: 'Candidate palette (measured)',
    status: 'info',
    detail: candHexes,
  });

  return checks;
}

// ---------------------------------------------------------------------
// Contact sheet layout (pure math; the browser draws to these rects)
// ---------------------------------------------------------------------

export interface SheetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ContactSheetLayout {
  canvasWidth: number;
  canvasHeight: number;
  labelBand: number;
  reference: SheetRect;
  candidate: SheetRect;
}

/** Side-by-side labelled sheet: label band on top, images below it. */
export function contactSheetLayout(
  refW: number,
  refH: number,
  candW: number,
  candH: number,
  maxDim = 512,
  allowUpscale = false,
): ContactSheetLayout {
  const scale = (w: number, h: number) => {
    const s = maxDim / Math.max(w, h);
    return allowUpscale ? s : Math.min(1, s);
  };
  const rs = scale(refW, refH);
  const cs = scale(candW, candH);
  const rw = Math.round(refW * rs);
  const rh = Math.round(refH * rs);
  const cw = Math.round(candW * cs);
  const ch = Math.round(candH * cs);
  const labelBand = 36;
  const gap = 12;
  return {
    canvasWidth: rw + gap + cw,
    canvasHeight: labelBand + Math.max(rh, ch),
    labelBand,
    reference: { x: 0, y: labelBand, w: rw, h: rh },
    candidate: { x: rw + gap, y: labelBand, w: cw, h: ch },
  };
}

// ---------------------------------------------------------------------
// AI prompt + schema shapes
// ---------------------------------------------------------------------

export const DEVICE_SCHEMA = { requiredKeys: ['traits', 'summary'] };
export const CLOUD_SCHEMA = {
  requiredKeys: ['findings', 'correctionChecklist', 'overall'],
};

/** JSON Schema handed to the cloud leg via the SDK (responseJsonSchema). */
export const CLOUD_RESPONSE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          trait: { type: 'string' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          finding: { type: 'string' },
        },
        required: ['trait', 'severity', 'finding'],
      },
    },
    correctionChecklist: { type: 'array', items: { type: 'string' } },
    overall: { type: 'string', enum: ['on-model', 'drift'] },
  },
  required: ['findings', 'correctionChecklist', 'overall'],
};

function bibleBlock(bible: CharacterBible): string {
  return [
    `Character bible for "${bible.name}":`,
    `- Hair: ${bible.hair}`,
    `- Eyes: ${bible.eyes}`,
    `- Outfit: ${bible.outfit}`,
    `- Signature accessories (must be present): ${bible.accessories.join('; ') || 'none'}`,
    `- Palette: ${bible.palette.join(', ')}`,
    `- Proportions: ${bible.proportions}`,
  ].join('\n');
}

/**
 * The on-device quick pass sees ONE image: the labelled contact sheet
 * (left = REFERENCE (canonical), right = CANDIDATE). One image is a
 * hard constraint of the on-device leg, so the composition happens
 * client-side and the labels are burned into the sheet.
 */
export function buildDevicePrompt(bible: CharacterBible): string {
  return [
    'You are Canon-Lock, a character-consistency checker for game art.',
    'The attached image is a contact sheet. The LEFT panel is labelled',
    '"REFERENCE (canonical)" and shows the approved character. The RIGHT',
    'panel is labelled "CANDIDATE" and shows new art to check.',
    '',
    bibleBlock(bible),
    '',
    'Compare the CANDIDATE against the REFERENCE and the bible, trait by',
    `trait. Traits: ${DEVICE_TRAITS.join(', ')}.`,
    'Judge ONLY from what you can actually SEE in the CANDIDATE panel.',
    'Do NOT assume the candidate matches the bible — the bible describes',
    'the REFERENCE, and the candidate may differ. In each reason, first',
    'state what the candidate visibly shows (e.g. "candidate eyes are',
    'blue"), then the verdict. Look closely at the eye colour in both',
    'panels.',
    'For each trait give a verdict: "match" (consistent), "drift"',
    '(visibly different from the reference/bible), or "cannot-tell"',
    '(not visible or unclear), plus a one-line reason.',
    'Use ONLY those three verdict words, exactly.',
    'Reply with ONLY a JSON object, no prose, in exactly this shape:',
    '{"traits":[{"trait":"hair","verdict":"match","reason":"..."}],',
    '"summary":"one line"}',
    'Include all five traits.',
  ].join('\n');
}

/**
 * Normalise raw trait output from a model into the TraitResult shape.
 * Small on-device models improvise verdict vocabulary ("drifting",
 * "not-visible"); anything drift-shaped maps to "drift", anything
 * visibility-shaped maps to "cannot-tell", the rest to "match" only
 * when it says so. Unknown traits are dropped, missing ones filled
 * as "cannot-tell" — the UI never renders an invented verdict word.
 */
export function normalizeTraits(raw: unknown, expected: readonly string[] = TRAITS): TraitResult[] {
  const list = Array.isArray(raw) ? raw : [];
  const byTrait = new Map<string, TraitResult>();
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const trait = String(rec.trait ?? '').toLowerCase();
    if (!expected.includes(trait)) continue;
    const v = String(rec.verdict ?? '').toLowerCase();
    const verdict: TraitVerdict = v.startsWith('drift')
      ? 'drift'
      : v === 'match' || v === 'matches' || v === 'consistent'
        ? 'match'
        : 'cannot-tell';
    byTrait.set(trait, {
      trait,
      verdict,
      reason: String(rec.reason ?? ''),
    });
  }
  return expected.map(
    (t) =>
      byTrait.get(t) ?? {
        trait: t,
        verdict: 'cannot-tell' as TraitVerdict,
        reason: 'trait not reported by the model',
      },
  );
}

/** The cloud deep pass sees the reference and candidate separately. */
export function buildCloudPrompt(bible: CharacterBible): string {
  return [
    'You are Canon-Lock, a character-consistency checker for game art.',
    'Two images follow: the first is the canonical REFERENCE, the second',
    'is a CANDIDATE piece of new art for the same character.',
    '',
    bibleBlock(bible),
    '',
    'Audit the candidate against the reference and the bible. Report',
    'every inconsistency you can see as a finding with a severity',
    '(high = identity-breaking, medium = noticeable, low = minor), and',
    'a concrete correction checklist an artist can act on.',
    'Reply with ONLY a JSON object, no prose, in exactly this shape:',
    '{"findings":[{"trait":"eyes","severity":"high","finding":"..."}],',
    '"correctionChecklist":["..."],"overall":"on-model"|"drift"}',
    'Use "overall":"on-model" only if there are no high or medium findings.',
  ].join('\n');
}

// ---------------------------------------------------------------------
// Verdict aggregation
// ---------------------------------------------------------------------

export type OverallVerdict = 'ON-MODEL' | 'DRIFT FLAGGED' | 'REVIEW';

export function aggregateVerdict(
  traits: TraitResult[],
  checks: DeterministicCheck[],
): OverallVerdict {
  if (traits.some((t) => t.verdict === 'drift') || checks.some((c) => c.status === 'fail')) {
    return 'DRIFT FLAGGED';
  }
  if (traits.some((t) => t.verdict === 'cannot-tell') || checks.some((c) => c.status === 'warn')) {
    return 'REVIEW';
  }
  return 'ON-MODEL';
}

/** The demo fixture pair's bible (matches make_fixtures.py). */
export const FIXTURE_BIBLE: CharacterBible = {
  name: 'Fixture Faye',
  hair: 'Long crimson-red hair framing the face',
  eyes: 'Teal-green eyes',
  outfit: 'Navy uniform top with a white collar',
  accessories: ['gold star hairpin on the left side of the hair'],
  palette: ['#C1272D', '#0E7C7B', '#1F3350', '#E3B341', '#F2C9A0', '#F5EFE2'],
  proportions: 'Head large relative to torso; eyes large and round',
};

/** The three drifts planted in faye-drifted.png (the positive control). */
export const FIXTURE_PLANTED_DRIFTS = [
  'eye colour changed (teal to blue)',
  'gold star hairpin accessory missing',
  'palette altered (hair and outfit off-palette)',
];
