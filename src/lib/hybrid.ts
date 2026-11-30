// hybrid.ts — binds hybrid-core's routing decisions to the real
// Firebase AI Logic SDK (firebase/ai, JS SDK >= 12.5.0).
//
// Design: instead of one SDK model in a PREFER_* mode (where routing
// happens inside the SDK, invisibly), this wrapper builds TWO pinned
// models — one ONLY_ON_DEVICE, one ONLY_IN_CLOUD — and lets
// hybrid-core plan and record every leg. The attempt trail and the
// per-call inferenceSource are therefore always available to the app
// (and to a demo video) instead of being SDK internals.
//
// (The SDK also offers HybridParams — a single getGenerativeModel
// call with a mode — which is the right choice when you do not need
// the attempt trail. This cell keeps the explicit form because the
// trail is the pattern worth reusing.)

import {
  type AI,
  type GenerativeModel,
  getGenerativeModel,
  InferenceMode,
  type Part,
} from 'firebase/ai';
import {
  type GenerateResult,
  generateWithFallback,
  type InferenceModeName,
  type InferenceSource,
  type Leg,
  type PromptInput,
  type PromptPart,
  type SchemaSpec,
} from './hybrid-core';

/**
 * Map a core prompt to the SDK's request shape. A bare string passes
 * through untouched (the original text-only path); a part list maps
 * text parts to TextPart and image parts to InlineDataPart. The
 * on-device leg accepts JPEG/PNG image parts; anything else is the
 * caller's contract to honour (the SDK throws, the core escalates).
 */
export function toSdkRequest(prompt: PromptInput): string | Array<string | Part> {
  if (typeof prompt === 'string') return prompt;
  return prompt.map((p: PromptPart): string | Part =>
    p.type === 'text'
      ? { text: p.text }
      : { inlineData: { data: p.dataBase64, mimeType: p.mimeType } },
  );
}

/** Cloud model used when the caller does not name one. Verify the
 *  current free-tier model name at project setup time (RUNBOOK §3). */
export const DEFAULT_CLOUD_MODEL = 'gemini-3.5-flash-lite';

export interface HybridGenerateOptions {
  mode?: InferenceModeName;
  /** Core-level structured-output validation, applied to BOTH legs. */
  schema?: SchemaSpec;
  /**
   * SDK-level JSON schema for the cloud leg only (sets
   * responseMimeType=application/json). The on-device model ignores
   * it; core-level `schema` validation still guards its output.
   */
  cloudResponseSchema?: Record<string, unknown>;
}

export interface HybridClient {
  /** Run one hybrid generation. See hybrid-core for the semantics. */
  generate(prompt: PromptInput, opts?: HybridGenerateOptions): Promise<GenerateResult>;
  /**
   * Trigger the on-device model download/readiness. MUST be called
   * on or after a user gesture (click/keypress) — Chrome refuses
   * gesture-less downloads. Safe to call repeatedly.
   */
  initializeDeviceModel(onDownloadProgress?: (progress: number) => void): Promise<void>;
  readonly deviceModel: GenerativeModel;
  readonly cloudModel: GenerativeModel;
}

function mapSource(s: string | undefined): InferenceSource {
  if (s === 'on_device') return 'ON_DEVICE';
  if (s === 'in_cloud') return 'IN_CLOUD';
  return 'UNKNOWN';
}

export function createHybridClient(ai: AI, opts: { cloudModel?: string } = {}): HybridClient {
  const deviceModel = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
  });
  const cloudModelName = opts.cloudModel ?? DEFAULT_CLOUD_MODEL;

  function buildCloudModel(genOpts?: HybridGenerateOptions): GenerativeModel {
    return getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: cloudModelName,
        ...(genOpts?.cloudResponseSchema
          ? {
              generationConfig: {
                responseMimeType: 'application/json',
                responseJsonSchema: genOpts.cloudResponseSchema,
              },
            }
          : {}),
      },
    });
  }
  const cloudModel = buildCloudModel();

  async function runLeg(
    model: GenerativeModel,
    prompt: PromptInput,
  ): Promise<{ text: string; source: InferenceSource }> {
    const result = await model.generateContent(toSdkRequest(prompt));
    return {
      text: result.response.text(),
      source: mapSource(result.response.inferenceSource),
    };
  }

  return {
    deviceModel,
    cloudModel,
    initializeDeviceModel: (onDownloadProgress) =>
      deviceModel.initializeDeviceModel(onDownloadProgress),
    generate: (prompt, genOpts) => {
      const legs: Record<'device' | 'cloud', Leg> = {
        device: (p) => runLeg(deviceModel, p),
        cloud: (p) => runLeg(buildCloudModel(genOpts), p),
      };
      return generateWithFallback(legs, {
        prompt,
        mode: genOpts?.mode,
        schema: genOpts?.schema,
      });
    },
  };
}

/**
 * The gesture pattern: arm initializeDeviceModel() on the user's
 * first interaction with the page, so the multi-GB on-device model
 * download starts as early as Chrome allows — not at first prompt,
 * when its absence would force a cloud fallback or an error.
 * Returns a disarm function.
 */
export function armDeviceInitOnFirstGesture(
  client: HybridClient,
  onDownloadProgress?: (progress: number) => void,
): () => void {
  const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown'];
  const handler = () => {
    disarm();
    void client.initializeDeviceModel(onDownloadProgress).catch(() => {
      /* device unavailable or download refused: legs fall back per mode */
    });
  };
  const disarm = () => {
    for (const e of events) window.removeEventListener(e, handler);
  };
  for (const e of events) {
    window.addEventListener(e, handler, { once: true });
  }
  return disarm;
}
