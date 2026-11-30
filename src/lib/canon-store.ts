// canon-store.ts — persistence for Canon-Lock bibles + verdict history.
// Two implementations of one interface:
//   - FirestoreStore: users/{uid}/bibles/... and
//     users/{uid}/verdicts/... — the two collections directly under
//     the per-user document (parity-valid: collection paths have an
//     odd segment count, document paths even). Used when a real
//     Firebase config and an anonymous sign-in exist.
//   - LocalStore: localStorage. Used in the explicit LOCAL DEMO MODE
//     (placeholder config) so the product still works end-to-end for
//     everything except the cloud features, which stay NOT USABLE.
//
// History (2026-11-29): the store originally nested both collections
// under a 'canonlock' segment — users/{uid}/canonlock/bibles/... —
// which is parity-invalid: 'canonlock' sits in a collection position,
// so 'bibles' lands in a document position and collection() throws
// ("Collection references must have an odd number of segments").
// FirestoreStore never ran live before the fix (placeholder config →
// demo mode only), so the throw stayed latent until the rules
// behaviour matrix probed the paths. test/store-paths-control.mjs is
// the regression probe.

import { addDoc, collection, type Firestore, getDocs, orderBy, query } from 'firebase/firestore';
import type { CharacterBible } from './canon-core';

export interface StoredVerdict {
  bibleName: string;
  overall: string;
  deviceSource?: string;
  cloudSource?: string;
  createdAt: number;
  payload: Record<string, unknown>;
}

export interface CanonStore {
  readonly kind: 'firestore' | 'local';
  saveBible(bible: CharacterBible): Promise<void>;
  listBibles(): Promise<CharacterBible[]>;
  saveVerdict(v: StoredVerdict): Promise<void>;
  listVerdicts(): Promise<StoredVerdict[]>;
}

const LS_BIBLES = 'canon-lock:bibles';
const LS_VERDICTS = 'canon-lock:verdicts';

function lsRead<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as T[];
  } catch {
    return [];
  }
}

export class LocalStore implements CanonStore {
  readonly kind = 'local' as const;
  async saveBible(bible: CharacterBible): Promise<void> {
    const all = lsRead<CharacterBible>(LS_BIBLES).filter((b) => b.name !== bible.name);
    all.push(bible);
    localStorage.setItem(LS_BIBLES, JSON.stringify(all));
  }
  async listBibles(): Promise<CharacterBible[]> {
    return lsRead<CharacterBible>(LS_BIBLES);
  }
  async saveVerdict(v: StoredVerdict): Promise<void> {
    const all = lsRead<StoredVerdict>(LS_VERDICTS);
    all.unshift(v);
    localStorage.setItem(LS_VERDICTS, JSON.stringify(all.slice(0, 50)));
  }
  async listVerdicts(): Promise<StoredVerdict[]> {
    return lsRead<StoredVerdict>(LS_VERDICTS);
  }
}

export class FirestoreStore implements CanonStore {
  readonly kind = 'firestore' as const;
  private db: Firestore;
  private uid: string;
  constructor(db: Firestore, uid: string) {
    this.db = db;
    this.uid = uid;
  }
  private col(name: string) {
    return collection(this.db, 'users', this.uid, name);
  }
  async saveBible(bible: CharacterBible): Promise<void> {
    await addDoc(this.col('bibles'), { ...bible });
  }
  async listBibles(): Promise<CharacterBible[]> {
    const snap = await getDocs(this.col('bibles'));
    return snap.docs.map((d) => d.data() as CharacterBible);
  }
  async saveVerdict(v: StoredVerdict): Promise<void> {
    await addDoc(this.col('verdicts'), { ...v });
  }
  async listVerdicts(): Promise<StoredVerdict[]> {
    const snap = await getDocs(query(this.col('verdicts'), orderBy('createdAt', 'desc')));
    return snap.docs.map((d) => d.data() as StoredVerdict);
  }
}
