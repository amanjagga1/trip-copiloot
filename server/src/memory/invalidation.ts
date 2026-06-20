import type { TripMemory } from '@trip-engine/shared';
import { getStore } from '../storage/index.js';

// Triggers per V2 §15 + §17.
export const SUMMARY_MESSAGE_THRESHOLD = 25;
export const SUMMARY_TIME_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes

// Decide whether to (re)generate memory.
// Returns true when:
//   - no memory exists yet, OR
//   - memory.isDirty (set by major mutations), OR
//   - 25+ new messages since last generation, OR
//   - 30+ minutes elapsed AND new messages exist, OR
//   - aggressive=true AND any new messages exist (e.g. user left the chat —
//     the conversation is "settled," refresh now instead of waiting on the
//     time threshold)
export function needsRegeneration(
  memory: TripMemory | null,
  currentMessageCount: number,
  aggressive: boolean = false
): boolean {
  if (!memory) return currentMessageCount > 0;
  if (memory.isDirty) return true;

  const newMessages = currentMessageCount - memory.messageCountAtGeneration;
  if (newMessages >= SUMMARY_MESSAGE_THRESHOLD) return true;

  if (aggressive && newMessages > 0) return true;

  const ageMs = Date.now() - new Date(memory.generatedAt).getTime();
  if (ageMs > SUMMARY_TIME_THRESHOLD_MS && newMessages > 0) return true;

  return false;
}

// Called from tools that perform major mutations (flights, stays, destination,
// large itinerary changes, preferences). Sets isDirty so the next chat turn
// triggers regeneration. Best-effort: swallows errors.
export async function markDirty(tripId: string): Promise<void> {
  try {
    const store = getStore();
    const existing = await store.getMemory(tripId);
    if (existing) {
      await store.saveMemory({ ...existing, isDirty: true });
      return;
    }
    // No memory yet — write a placeholder so isDirty is observable.
    await store.saveMemory({
      tripId,
      tripSummary: '',
      conversationSummary: '',
      generatedAt: new Date(0).toISOString(),
      freshnessVersion: 0,
      isDirty: true,
      messageCountAtGeneration: 0,
    });
  } catch (err) {
    console.error('markDirty failed', err);
  }
}
