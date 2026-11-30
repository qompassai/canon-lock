// firebase-config.ts — load the web app's Firebase config from Vite
// env vars and refuse (loudly) to boot on placeholder values.
//
// These values are NOT secrets: they ship in every client bundle.
// Protection comes from App Check + Firestore security rules. What
// they must be is *correct* — hence the loud placeholder failure
// instead of a quiet boot into broken first calls.

import { assertUsableConfig, findPlaceholderKeys } from './hybrid-core';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  messagingSenderId: string;
  storageBucket: string;
}

export function readFirebaseConfig(): FirebaseWebConfig {
  const env = import.meta.env;
  return {
    apiKey: env.VITE_FIREBASE_API_KEY ?? '',
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
    projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
    appId: env.VITE_FIREBASE_APP_ID ?? '',
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  };
}

/** Placeholder keys still present in the config (empty array = usable). */
export function placeholderKeys(cfg: FirebaseWebConfig): string[] {
  return findPlaceholderKeys({ ...cfg });
}

/** The config, or a ConfigPlaceholderError naming every bad key. */
export function requireFirebaseConfig(): FirebaseWebConfig {
  const cfg = readFirebaseConfig();
  assertUsableConfig('Firebase web config', { ...cfg });
  return cfg;
}
