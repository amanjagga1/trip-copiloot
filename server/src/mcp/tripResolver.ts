import type { ToolContext } from '../orchestrator/toolRegistry.js';
import { isSameDestination } from '../orchestrator/toolRegistry.js';
import { getStore } from '../storage/index.js';

// Decides which trip a tool call should operate on, then sets ctx.tripId
// accordingly. This is the server-side answer to "same trip or new trip?" —
// ChatGPT only ever hands us tool arguments, never the user's words, so the
// model carries a free-text reference (tripHint) and we resolve it here against
// the user's actual trips. Resolution order:
//
//   1. Explicit tripId             → use it.
//   2. A reference (hint / destination):
//        matches an existing trip  → use the most recently updated match.
//        no match + destination    → start a NEW trip (clear active id).
//        no match + vague hint     → keep active/latest, return a note.
//   3. No reference:
//        session already active     → keep it (continuity within a chat).
//        else trips exist           → the latest (most recently updated).
//        else                       → leave unset; a creation tool makes the first.
//
// Leaving ctx.tripId unset is deliberate: creation tools (updateTrip/addNode/
// suggestNode/addReminder) auto-create when none is active, and read/compute
// tools surface a helpful "no trip — call listTrips" error.
export interface ResolveOpts {
  tripId?: string; // explicit id (e.g. getTripContext or a model that called listTrips first)
  tripHint?: string; // free-text reference: "my Tokyo trip", "the beach one", a destination
  destinationArg?: string; // updateTrip's destination — a strong, explicit trip signal
}

export interface ResolveResult {
  note?: string; // guidance surfaced back to the model when resolution was ambiguous
}

export async function resolveTargetTrip(
  ctx: ToolContext,
  opts: ResolveOpts
): Promise<ResolveResult> {
  // 1) Explicit id wins outright.
  if (opts.tripId) {
    ctx.tripId = opts.tripId;
    return {};
  }

  const reference = opts.tripHint ?? opts.destinationArg;

  // Fast path: no trip reference to match AND the session already has an active
  // trip → keep it. This is the common case for back-to-back MCP tool calls
  // (e.g. several addNode calls in a row), and it lets us skip the full
  // listTripsForUser collection query that would otherwise run on every call
  // only to be discarded by the "keep active trip" branch below.
  if (!reference && ctx.tripId) return {};

  // We genuinely need the trip list now: either to match a reference, or to
  // pick the latest trip when the session has no active one yet.
  // Most-recently-updated first, so "latest" and "most recent match" are cheap.
  const trips = (await getStore().listTripsForUser(ctx.userId))
    .slice()
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));

  // 2) A reference was given.
  if (reference) {
    const matches = trips.filter(
      t => t.destination && isSameDestination(t.destination, reference)
    );
    if (matches.length >= 1) {
      ctx.tripId = matches[0].id;
      return matches.length > 1
        ? {
            note: `Multiple trips match "${reference}"; using the most recent (${matches[0].destination}). If you meant a different one, call listTrips and pass its tripHint.`,
          }
        : {};
    }
    // No existing trip matches the reference.
    if (opts.destinationArg) {
      // An explicit new destination → start a fresh trip (downstream auto-create).
      ctx.tripId = undefined;
      return {};
    }
    // A vague hint that matched nothing → don't fork a phantom trip; fall back
    // to the active/latest trip but tell the model so it can correct course.
    if (!ctx.tripId && trips.length > 0) ctx.tripId = trips[0].id;
    return {
      note: `No trip matched "${opts.tripHint}". Using ${
        ctx.tripId ? 'the current/most-recent trip' : 'a new trip'
      }. If that's wrong, call listTrips and pass the right tripHint.`,
    };
  }

  // 3) No reference at all.
  if (ctx.tripId) return {}; // keep the session's active trip
  if (trips.length > 0) ctx.tripId = trips[0].id; // else the latest
  return {}; // else leave unset → a creation tool makes the first trip
}
