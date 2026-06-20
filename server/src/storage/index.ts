import type { TripStore } from './TripStore.js';
import { InMemoryStore } from './InMemoryStore.js';

let instance: TripStore | null = null;

// Returns the process-wide store. STORAGE=firestore activates Firestore;
// anything else (or unset) uses the InMemoryStore.
export function getStore(): TripStore {
  if (instance) return instance;

  const mode = (process.env.STORAGE ?? 'memory').toLowerCase();
  if (mode === 'firestore') {
    // Lazy-import so the firebase-admin SDK isn't loaded in memory mode.
    // (require is fine because this only runs once at startup.)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { FirestoreStore } = require('./FirestoreStore.js') as typeof import('./FirestoreStore.js');
    instance = new FirestoreStore();
    console.log('[storage] using FirestoreStore');
  } else {
    instance = new InMemoryStore();
    console.log('[storage] using InMemoryStore (default)');
  }
  return instance;
}

// Test-only escape hatch. Resets the singleton so tests can swap implementations.
export function __setStoreForTests(s: TripStore | null): void {
  instance = s;
}

export type { TripStore } from './TripStore.js';
