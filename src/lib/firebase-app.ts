// firebase-app.ts — one-time Firebase initialization for the web app:
// app, App Check, Auth, Firestore, Remote Config, and the AI Logic
// handle (Gemini Developer API backend — the free tier; Vertex would
// require billing and is deliberately not used anywhere in this cell).
//
// Call initFirebase() once at boot. It throws ConfigPlaceholderError
// (via requireFirebaseConfig) when .env still carries placeholders —
// loudly, at boot, instead of obscurely at the first network call.

import { type AI, GoogleAIBackend, getAI } from 'firebase/ai';
import { type FirebaseApp, initializeApp } from 'firebase/app';
import { type AppCheck, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { type Auth, getAuth } from 'firebase/auth';
import { type Firestore, getFirestore } from 'firebase/firestore';
import {
  fetchAndActivate,
  getNumber,
  getRemoteConfig,
  getString,
  type RemoteConfig,
} from 'firebase/remote-config';
import { requireFirebaseConfig } from './firebase-config';

export interface FirebaseSurface {
  app: FirebaseApp;
  ai: AI;
  appCheck: AppCheck;
  auth: Auth;
  db: Firestore;
  remoteConfig: RemoteConfig;
}

let surface: FirebaseSurface | null = null;

export function initFirebase(): FirebaseSurface {
  if (surface) return surface;
  const cfg = requireFirebaseConfig();
  const app = initializeApp(cfg);

  // App Check. With a debug token in env (local dev, judging build),
  // register it BEFORE initializeAppCheck; the token itself must also
  // be registered in the console (App Check -> Apps -> Debug tokens)
  // — that registration is an Owner console act (see RUNBOOK).
  const debugToken = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined;
  if (debugToken) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      debugToken;
  }
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(
      (import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined) ?? 'debug-token-only',
    ),
    isTokenAutoRefreshEnabled: true,
  });

  const remoteConfig = getRemoteConfig(app);
  remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 0 : 3_600_000;
  remoteConfig.defaultConfig = {
    cloud_escalation_threshold_chars: 2000,
    hybrid_default_mode: 'PREFER_ON_DEVICE',
  };
  // Defaults apply immediately; fetched values land when they land.
  void fetchAndActivate(remoteConfig).catch(() => {
    /* offline or unconfigured project: defaults stand */
  });

  surface = {
    app,
    ai: getAI(app, { backend: new GoogleAIBackend() }),
    appCheck,
    auth: getAuth(app),
    db: getFirestore(app),
    remoteConfig,
  };
  return surface;
}

/** Remote Config: chars above which input routes cloud-first. */
export function getEscalationThreshold(rc: RemoteConfig): number {
  return getNumber(rc, 'cloud_escalation_threshold_chars');
}

/** Remote Config: the wrapper's default inference mode name. */
export function getDefaultMode(rc: RemoteConfig): string {
  return getString(rc, 'hybrid_default_mode');
}
