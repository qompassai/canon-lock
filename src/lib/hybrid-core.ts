// hybrid-core.ts — the routing brain of the Firebase AI Logic hybrid
// wrapper. Pure TypeScript, zero Firebase imports: every decision the
// wrapper makes (which leg to try, in what order, what counts as a
// failure, how structured output is validated, what a placeholder
// config looks like) lives here so it can be exercised hermetically
// by test/positive-control.mjs without a Firebase project.
//
// The binding layer (hybrid.ts) builds two SDK models — one pinned
// ONLY_ON_DEVICE, one ONLY_IN_CLOUD — and hands them to this core as
// "legs". Routing is therefore explicit and auditable here, not
// hidden inside SDK-internal preference handling, and every result
// carries the inferenceSource the SDK reported for the leg that ran.

export type InferenceModeName =
  | 'PREFER_ON_DEVICE'
  | 'ONLY_ON_DEVICE'
  | 'PREFER_IN_CLOUD'
  | 'ONLY_IN_CLOUD';

export type LegName = 'device' | 'cloud';

/**
 * One part of a multimodal prompt. Text parts are plain strings for
 * the model; image parts carry base64 data (JPEG/PNG — the only image
 * types the on-device leg accepts). A prompt is either a bare string
 * (the original text-only shape) or an ordered part list.
 */
export type PromptPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; dataBase64: string };

export type PromptInput = string | PromptPart[];

export type InferenceSource = 'ON_DEVICE' | 'IN_CLOUD' | 'UNKNOWN';

export interface LegOutcome {
  text: string;
  /** Where the SDK says this response actually ran. */
  source: InferenceSource;
}

/** One inference leg: prompt in, text + provenance out. Throws on failure. */
export type Leg = (prompt: PromptInput) => Promise<LegOutcome>;

export interface Attempt {
  leg: LegName;
  ok: boolean;
  error?: string;
  source?: InferenceSource;
}

export interface SchemaSpec {
  /** Keys that must be present in the parsed JSON object. */
  requiredKeys: string[];
}

export interface GenerateRequest {
  prompt: PromptInput;
  mode?: InferenceModeName;
  /** When set, the leg's text must parse as a JSON object with these keys. */
  schema?: SchemaSpec;
}

export interface GenerateResult {
  text: string;
  source: InferenceSource;
  /** The leg that produced the accepted result. */
  leg: LegName;
  attempts: Attempt[];
  /** Present when the request carried a schema: the validated object. */
  parsed?: Record<string, unknown>;
}

export class FallbackExhaustedError extends Error {
  attempts: Attempt[];
  constructor(attempts: Attempt[]) {
    super(
      'Hybrid generation failed on every planned leg: ' +
        attempts.map((a) => `${a.leg} -> ${a.error ?? 'unknown error'}`).join('; '),
    );
    this.name = 'FallbackExhaustedError';
    this.attempts = attempts;
  }
}

export class StructuredOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StructuredOutputError';
  }
}

export class ConfigPlaceholderError extends Error {
  keys: string[];
  constructor(label: string, keys: string[]) {
    super(
      `${label} is not usable: ${keys.join(', ')} ` +
        (keys.length === 1 ? 'is' : 'are') +
        ' empty or still a placeholder. Fill them from the Firebase console ' +
        '(see .env.example) — refusing to boot into obscure first-call failures.',
    );
    this.name = 'ConfigPlaceholderError';
    this.keys = keys;
  }
}

/** The mode factory's decision: which legs to try, in what order. */
export function planLegs(mode: InferenceModeName): LegName[] {
  switch (mode) {
    case 'PREFER_ON_DEVICE':
      return ['device', 'cloud'];
    case 'ONLY_ON_DEVICE':
      return ['device'];
    case 'PREFER_IN_CLOUD':
      return ['cloud', 'device'];
    case 'ONLY_IN_CLOUD':
      return ['cloud'];
  }
}

function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

/**
 * Parse a leg's text as a JSON object and validate required keys.
 * Tolerates markdown code fences (on-device models love them).
 * Throws StructuredOutputError on any mismatch — generateWithFallback
 * counts that as a leg failure and escalates, which is exactly the
 * behavior wanted when the small on-device model returns prose
 * instead of the JSON it was asked for.
 */
export function parseStructured(text: string, schema: SchemaSpec): Record<string, unknown> {
  let body = text.trim();
  const fence = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fence) body = fence[1].trim();
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw new StructuredOutputError(
      `Output is not valid JSON (first 120 chars): ${body.slice(0, 120)}`,
    );
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new StructuredOutputError('Output is JSON but not an object.');
  }
  const obj = value as Record<string, unknown>;
  const missing = schema.requiredKeys.filter((k) => !(k in obj));
  if (missing.length > 0) {
    throw new StructuredOutputError(`Output JSON is missing required keys: ${missing.join(', ')}`);
  }
  return obj;
}

/**
 * Run a generation across the legs the mode plans, in order. A leg
 * fails by throwing OR by returning output that fails the schema;
 * the next leg is then tried. Succeeds with the first leg that
 * produces acceptable output; throws FallbackExhaustedError (with
 * the full attempt trail) when no leg does.
 */
export async function generateWithFallback(
  legs: Record<LegName, Leg>,
  req: GenerateRequest,
): Promise<GenerateResult> {
  const mode = req.mode ?? 'PREFER_ON_DEVICE';
  const attempts: Attempt[] = [];
  for (const legName of planLegs(mode)) {
    try {
      const out = await legs[legName](req.prompt);
      let parsed: Record<string, unknown> | undefined;
      if (req.schema) parsed = parseStructured(out.text, req.schema);
      attempts.push({ leg: legName, ok: true, source: out.source });
      return { text: out.text, source: out.source, leg: legName, attempts, parsed };
    } catch (e) {
      attempts.push({ leg: legName, ok: false, error: errorText(e) });
    }
  }
  throw new FallbackExhaustedError(attempts);
}

const PLACEHOLDER_VALUE = /^(your[_-]|<.*>|todo\b|x{3,}|placeholder\b|changeme\b)/i;

/** Keys of a config object whose values are empty or obvious placeholders. */
export function findPlaceholderKeys(cfg: Record<string, string>): string[] {
  return Object.entries(cfg)
    .filter(([, v]) => v.trim() === '' || PLACEHOLDER_VALUE.test(v.trim()))
    .map(([k]) => k);
}

/**
 * Fail loudly if a config still carries placeholders. Call this at
 * boot: a placeholder apiKey/projectId otherwise surfaces minutes
 * later as an inscrutable network or App Check error.
 */
export function assertUsableConfig(label: string, cfg: Record<string, string>): void {
  const keys = findPlaceholderKeys(cfg);
  if (keys.length > 0) throw new ConfigPlaceholderError(label, keys);
}
