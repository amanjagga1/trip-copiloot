import { getStore } from '../storage/index.js';
import { generateMemory } from './summaryService.js';
import { needsRegeneration } from './invalidation.js';

// Tracks which trips have an in-flight regeneration so we don't double-fire.
const inFlight = new Set<string>();

export interface ScheduleOptions {
  // When true, regenerate as soon as any new messages exist — bypasses the
  // 30-min staleness rule. Used for the "user left chat" signal.
  aggressive?: boolean;
}

// Fire-and-forget regeneration. Always returns immediately.
// V2 §18: summary regeneration must never block the user. Failures are logged
// and the previous memory remains in place.
export function scheduleRegeneration(tripId: string, opts: ScheduleOptions = {}): void {
  if (inFlight.has(tripId)) return;
  inFlight.add(tripId);

  // Defer to the microtask queue so the caller's response stream isn't held up.
  void Promise.resolve().then(async () => {
    try {
      const store = getStore();
      const [memory, count] = await Promise.all([
        store.getMemory(tripId),
        store.countMessages(tripId),
      ]);
      if (!needsRegeneration(memory, count, opts.aggressive)) return;

      const fresh = await generateMemory(tripId);
      if (fresh) await store.saveMemory(fresh);
    } catch (err) {
      console.error(`memory regeneration failed for ${tripId}`, err);
    } finally {
      inFlight.delete(tripId);
    }
  });
}
