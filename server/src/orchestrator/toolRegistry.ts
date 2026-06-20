import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import type {
  AddNodeRequest,
  AddReminderRequest,
  AnchorChangeRequest,
  CantDoReason,
  CreateTripRequest,
  NodeAnchor,
  NodeStatus,
  NodeType,
  PlanCheckKind,
  PreferenceSet,
  Trip,
  TripPhase,
  TripTravelers,
  UpdateNodeRequest,
} from '@trip-engine/shared';
import {
  createTrip,
  updateTrip,
  getTrip,
  addNode,
  updateNode,
  deleteNode,
  getNode,
  getPreferences,
  updateGlobalPreferences,
  updateTripPreferences,
  scheduleNode,
  unscheduleNode,
} from '../services/contextService.js';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import { reorderDay, isValidTransition } from '../engines/graphEngine.js';
import { recordCheckInfo } from '../engines/planEngine.js';
import { refreshTiming, computeLeaveTime } from '../engines/timingEngine.js';
import { computePhase } from '../engines/phaseEngine.js';
import { computeWhatNext } from '../engines/whatNextEngine.js';
import { cantDo } from '../engines/adaptationEngine.js';
import { changeAnchor } from '../engines/recoveryEngine.js';
import { getSuggestions } from '../services/suggestionService.js';
import { addReminder } from '../services/remindersService.js';
import { markDirty } from '../memory/invalidation.js';
import { webSearch, isWebSearchEnabled } from '../services/webSearchService.js';

// Carries per-turn state through the tool loop. The orchestrator instantiates
// one of these per chat request; tools mutate it (e.g. createTrip writes the
// new tripId back so subsequent tools in the same turn can use it).
export interface ToolContext {
  userId: string;
  tripId: string | undefined;
  affectedNodeIds: Set<string>;
  tripUpdated: boolean;
  // Tools that perform "major" mutations push their name here; the
  // orchestrator marks memory dirty after the turn.
  majorMutations: string[];
}

// OpenAI's tool schema validator rejects Zod's `tuple()` output (JSON Schema
// uses `items: [...]` for tuples, OpenAI wants a single item schema). Use a
// 2-length array instead — the runtime semantics are the same and the model
// is told the shape via the description.
const datesTuple = z
  .array(z.string())
  .length(2)
  .describe('Two ISO date strings: [start, end].');
const timeShape = z.object({
  preferred: z.string(),
  window: z.array(z.string()).length(2).describe('Two time strings: [windowStart, windowEnd].'),
});
const locationShape = z.object({ name: z.string() });
const travelersShape = z.object({
  adults: z.number(),
  children: z.array(
    z.object({ age: z.number().optional(), label: z.string().optional() })
  ),
});

function requireTripId(ctx: ToolContext): string {
  if (!ctx.tripId) {
    throw new Error(
      'No active trip — call updateTrip first, or use a creation tool (addNode, suggestNode) which auto-creates one.'
    );
  }
  return ctx.tripId;
}

// Auto-create a placeholder trip when a creation tool fires without an
// existing trip in context. Returns the tripId and a `created` flag so the
// caller can include it in the tool result — the chat client looks for that
// flag to know it should activate the new trip on the client side.
async function ensureTrip(ctx: ToolContext): Promise<{ tripId: string; created: boolean }> {
  if (ctx.tripId) return { tripId: ctx.tripId, created: false };
  const created = await createTrip({
    userId: ctx.userId,
    dates: defaultDates(),
    travelers: { adults: 1, children: [] },
    // destination intentionally omitted — set later via updateTrip
  });
  ctx.tripId = created.id;
  ctx.tripUpdated = true;
  ctx.majorMutations.push('createTrip');
  return { tripId: created.id, created: true };
}

// Loose-match destinations so "Goa" → "Goa, India" doesn't trigger a
// destination-change confirmation. Handles the placeholder-trip case where
// the current destination is undefined.
function isSameOrEmptyDestination(current: string | undefined, proposed: string): boolean {
  if (!current) return true; // placeholder trip — setting destination is not a change
  return isSameDestination(current, proposed);
}

// Default dates for an auto-created trip when the user hasn't specified yet.
// Today → 7 days out. The LLM is expected to overwrite via a follow-up
// updateTrip once it has real dates from the user.
function defaultDates(): [string, string] {
  const start = new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const fmt = (d: Date) => d.toISOString().split('T')[0];
  return [fmt(start), fmt(end)];
}

// Loose-match destinations so "Goa" → "Goa, India" doesn't trigger a
// destination-change confirmation. Case-insensitive containment in either
// direction is treated as the same place. Exported for the MCP trip resolver,
// which matches a user's free-text trip reference against existing trips.
export function isSameDestination(a: string, b: string): boolean {
  const na = a.toLowerCase().trim();
  const nb = b.toLowerCase().trim();
  if (na === nb) return true;
  return na.includes(nb) || nb.includes(na);
}

// Build a Trip patch from updateTrip args. When `skipCreationFields` is set,
// the destination/dates/travelers fields are omitted (the auto-create branch
// already wrote them via createTrip).
function buildTripPatch(
  args: {
    destination?: string;
    dates?: string[];
    travelers?: TripTravelers;
    flightNumber?: string;
    flightDepartureTime?: string;
    flightArrivalTime?: string;
    flightOrigin?: string;
    flightDestination?: string;
    hotel?: string;
    flightTicketShared?: boolean;
    hotelBookingShared?: boolean;
    phase?: string;
  },
  opts: { skipCreationFields?: boolean } = {}
): Partial<Trip> {
  const patch: Partial<Trip> = {};
  if (!opts.skipCreationFields) {
    if (args.destination) patch.destination = args.destination;
    if (args.dates) patch.dates = args.dates as [string, string];
    if (args.travelers) patch.travelers = args.travelers;
  }
  if (args.flightNumber) patch.flightNumber = args.flightNumber;
  if (args.flightDepartureTime) patch.flightDepartureTime = args.flightDepartureTime;
  if (args.flightArrivalTime) patch.flightArrivalTime = args.flightArrivalTime;
  if (args.flightOrigin) patch.flightOrigin = args.flightOrigin;
  if (args.flightDestination) patch.flightDestination = args.flightDestination;
  if (args.hotel) patch.hotel = args.hotel;
  if (args.flightTicketShared !== undefined) patch.flightTicketShared = args.flightTicketShared;
  if (args.hotelBookingShared !== undefined) patch.hotelBookingShared = args.hotelBookingShared;
  if (args.phase) patch.phase = args.phase as TripPhase;
  return patch;
}

function trackNode(ctx: ToolContext, nodeId: string): void {
  ctx.affectedNodeIds.add(nodeId);
}

// Build a tool set bound to this turn's context. Each tool's `execute` runs
// against the live context so a `createTrip` followed by `addNode` in the
// same turn works without an intermediate round-trip.
export function buildTools(ctx: ToolContext): ToolSet {
  const tools: ToolSet = {
    updateTrip: tool({
      description:
        'Capture or update high-level trip facts: destination, dates, travelers, flight info, hotel. This is the right tool when the user names or changes their hotel ("staying at Hyatt", "we booked Taj Jaipur") — pass the name as the `hotel` field. Do NOT use changeAnchor for naming the hotel; changeAnchor is only for relocating an already-set anchor mid-trip. When the user shares/attaches their flight ticket or boarding pass in chat, set flightTicketShared=true; when they share their hotel booking confirmation, set hotelBookingShared=true — this tells the prep screen the document is already on hand so it stops asking the user to upload it. The system handles trip creation — call updateTrip whenever the user shares trip-level info, even on the first turn. If no trip exists yet, this creates one (destination is required to create; dates/travelers are seeded with defaults if missing and can be filled in later). Changing the destination of an existing trip requires user confirmation — the call returns a confirmation request instead of mutating; ask the user, and only proceed if they want to start a new trip for the new destination.',
      inputSchema: z.object({
        destination: z.string().optional(),
        dates: datesTuple.optional(),
        travelers: travelersShape.optional(),
        flightNumber: z.string().optional().describe('e.g. "AI302" or "6E1234"'),
        flightDepartureTime: z.string().optional().describe('Local time, e.g. "21:00" or "9 PM"'),
        flightArrivalTime: z.string().optional().describe('Local time, e.g. "23:30" or "11:30 PM"'),
        flightOrigin: z.string().optional().describe('Origin city or IATA code, e.g. "Delhi" or "DEL"'),
        flightDestination: z.string().optional().describe('Destination city or IATA code, e.g. "Goa" or "GOI"'),
        hotel: z.string().optional(),
        flightTicketShared: z
          .boolean()
          .optional()
          .describe('Set true when the user shares/attaches their flight ticket or boarding pass in chat.'),
        hotelBookingShared: z
          .boolean()
          .optional()
          .describe('Set true when the user shares/attaches their hotel booking confirmation in chat.'),
        phase: z.enum(['plan', 'prep', 'travel', 'day', 'departure']).optional(),
      }),
      execute: async (args) => {
        // ── Auto-create branch ──────────────────────────────────────────
        // No trip yet → create a (possibly destination-less) placeholder so
        // the rest of this call can write into it. Destination is no longer
        // required; the LLM can call updateTrip with hotel/flight/dates only
        // and the trip will exist as "Untitled" until destination arrives.
        if (!ctx.tripId) {
          const createReq: CreateTripRequest = {
            destination: args.destination,
            dates: (args.dates as [string, string] | undefined) ?? defaultDates(),
            travelers: args.travelers ?? { adults: 1, children: [] },
            userId: ctx.userId,
          };
          const created = await createTrip(createReq);
          ctx.tripId = created.id;
          ctx.tripUpdated = true;
          ctx.majorMutations.push('createTrip');
          await computePhase(created.id);

          // Apply non-creation fields in the same call.
          const followup = buildTripPatch(args, { skipCreationFields: true });
          if (Object.keys(followup).length > 0) {
            const updated = await updateTrip(created.id, followup);
            return { tripId: created.id, trip: updated, created: true };
          }
          return { tripId: created.id, trip: created, created: true };
        }

        // ── Destination-change guard ────────────────────────────────────
        // Placeholder trips (no destination yet) skip the change-confirmation
        // path — setting destination for the first time is not a change.
        if (args.destination) {
          const current = await getTrip(ctx.tripId);
          if (current && !isSameOrEmptyDestination(current.destination, args.destination)) {
            return {
              requiresConfirmation: 'destination_change' as const,
              current: current.destination,
              proposed: args.destination,
              message:
                `Destination would change from "${current.destination}" to "${args.destination}". ` +
                'Ask the user to confirm. If they want to switch, the client will start a new chat for the new trip; do not call updateTrip with the new destination again on this trip.',
            };
          }
        }

        // ── Normal update branch ────────────────────────────────────────
        const patch = buildTripPatch(args);
        const trip = await updateTrip(ctx.tripId, patch);
        ctx.tripUpdated = true;
        ctx.majorMutations.push('updateTrip');
        return { tripId: trip.id, trip };
      },
    }),

    addNode: tool({
      description:
        "Add a node to the trip. CRITICAL — dayIndex rule: OMIT dayIndex from this call whenever the user has not named or implied a specific trip day. 'Add USS Singapore', 'add the Louvre', 'we want to do X' = OMIT (lands in Unplanned). Only pass dayIndex when the user explicitly named/implied a day: 'on day 2', 'Tuesday morning', 'first day', 'the day we arrive', 'after the museum on Wednesday'. Naming a destination or city is NOT naming a day. NEVER default dayIndex to 0; if unsure, OMIT and the system parks the node in the Unplanned tab. When the user later picks a day, call scheduleNode. Types: 'activity' = a place/event (museum, dinner). 'travel' = movement between places. 'prep' = pre-trip task (dayIndex must be -1 here, not omitted). 'note' = sub-item nested under a parent activity — REQUIRES parentId. Only call addNode when the user committed; if you're proposing, use suggestNode.",
      inputSchema: z.object({
        title: z.string(),
        type: z.enum(['activity', 'travel', 'prep', 'note']),
        dayIndex: z
          .number()
          .int()
          .optional()
          .describe('Omit when the user has not committed to a day. Server defaults to Unplanned.'),
        parentId: z.string().optional().describe('Required when type=note. Parent must be a top-level node (not itself a note).'),
        location: locationShape.optional(),
        time: timeShape.optional(),
        anchor: z.enum(['hotel', 'airport', 'none']).optional(),
        tags: z.array(z.string()).optional(),
        notes: z.string().optional(),
      }),
      execute: async (args) => {
        // Auto-create a placeholder trip if none exists yet — the user may
        // have named an activity ("add Universal Studios Singapore") before
        // naming the trip. The LLM should follow up with updateTrip to set
        // destination/dates when it has them.
        const { tripId, created: autoCreatedTrip } = await ensureTrip(ctx);
        if (args.type === 'note' && !args.parentId) {
          throw new Error("type='note' requires parentId");
        }
        const req: AddNodeRequest = {
          title: args.title,
          type: args.type as NodeType,
          parentId: args.parentId,
          dayIndex: args.dayIndex,
          location: args.location,
          time: args.time
            ? { preferred: args.time.preferred, window: args.time.window as [string, string] }
            : undefined,
          anchor: args.anchor as NodeAnchor | undefined,
          tags: args.tags,
          notes: args.notes,
        };
        const node = await addNode(tripId, req);
        // Sub-nodes don't affect the day's top-level ordering. Unplanned
        // nodes have no day to reorder.
        if (!node.parentId && node.dayIndex !== UNPLANNED_DAY) {
          await reorderDay(tripId, node.dayIndex);
        }
        trackNode(ctx, node.id);
        // Surface auto-created tripId so the chat client can activate the
        // new trip after this turn settles.
        return autoCreatedTrip ? { ...node, autoCreatedTripId: tripId } : node;
      },
    }),

    scheduleNode: tool({
      description:
        "Promote an unplanned node onto a specific day. Use this when the user picks a day for something previously parked (e.g. 'let's do USS on day 2', 'put the museum on Wednesday'). dayIndex is 0-based.",
      inputSchema: z.object({
        nodeId: z.string(),
        dayIndex: z.number().int(),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const node = await scheduleNode(tripId, args.nodeId, args.dayIndex);
        trackNode(ctx, args.nodeId);
        return node;
      },
    }),

    unscheduleNode: tool({
      description:
        "Move a scheduled node back to Unplanned. Use when the user says 'I'm not sure about the day anymore', 'park this for now', or similar. Clears stale leaveTime/travelTime.",
      inputSchema: z.object({
        nodeId: z.string(),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const node = await unscheduleNode(tripId, args.nodeId);
        trackNode(ctx, args.nodeId);
        return node;
      },
    }),

    suggestNode: tool({
      description:
        "Propose adding a node WITHOUT inserting it. Use this when you're recommending something the user hasn't explicitly asked for ('You might also enjoy X', 'Want to try Y?'). Renders as a '+ Add to trip' button — clicking it submits as a real addNode. CRITICAL — same dayIndex rule as addNode: OMIT dayIndex unless the user named/implied a specific trip day. Naming a destination is NOT naming a day. Never default to 0.",
      inputSchema: z.object({
        title: z.string(),
        type: z.enum(['activity', 'travel', 'prep', 'note']),
        dayIndex: z
          .number()
          .int()
          .optional()
          .describe('Omit when the user has not committed to a day.'),
        parentId: z.string().optional(),
        location: locationShape.optional(),
        time: timeShape.optional(),
        anchor: z.enum(['hotel', 'airport', 'none']).optional(),
        tags: z.array(z.string()).optional(),
        notes: z.string().optional(),
        reason: z
          .string()
          .describe('One short line shown next to the CTA — why this is being suggested.'),
      }),
      execute: async (args) => {
        // Auto-create a placeholder trip so the resulting "+ Add to trip"
        // CTA has somewhere to land when the user accepts it.
        const { tripId, created: autoCreatedTrip } = await ensureTrip(ctx);
        const proposal: AddNodeRequest = {
          title: args.title,
          type: args.type as NodeType,
          parentId: args.parentId,
          dayIndex: args.dayIndex,
          location: args.location,
          time: args.time
            ? { preferred: args.time.preferred, window: args.time.window as [string, string] }
            : undefined,
          anchor: args.anchor as NodeAnchor | undefined,
          tags: args.tags,
          notes: args.notes,
        };
        return {
          kind: 'nodeSuggestion' as const,
          proposal,
          reason: args.reason,
          ...(autoCreatedTrip ? { autoCreatedTripId: tripId } : {}),
        };
      },
    }),

    updateNode: tool({
      description:
        'Update an existing node — change title, location, time, status, or notes. Use the nodeId from the structured snapshot.',
      inputSchema: z.object({
        nodeId: z.string(),
        title: z.string().optional(),
        location: locationShape.optional(),
        time: timeShape.optional(),
        status: z.enum(['pending', 'active', 'done', 'skipped']).optional(),
        notes: z.string().optional(),
        tags: z.array(z.string()).optional(),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);

        if (args.status) {
          const current = await getNode(tripId, args.nodeId);
          if (!current) throw new Error(`Node not found: ${args.nodeId}`);
          if (!isValidTransition(current.status, args.status as NodeStatus)) {
            throw new Error(
              `Invalid status transition: ${current.status} → ${args.status}`
            );
          }
        }

        const patch: UpdateNodeRequest = {};
        if (args.title) patch.title = args.title;
        if (args.location) patch.location = args.location;
        if (args.time) {
          patch.time = {
            preferred: args.time.preferred,
            window: args.time.window as [string, string],
          };
        }
        if (args.status) patch.status = args.status as NodeStatus;
        if (args.notes) patch.notes = args.notes;
        if (args.tags) patch.tags = args.tags;

        const updated = await updateNode(tripId, args.nodeId, patch);
        if (patch.time !== undefined) await reorderDay(tripId, updated.dayIndex);

        if (patch.status === 'active' || patch.status === 'done') {
          refreshTiming(tripId, args.nodeId, patch.status).catch(err =>
            console.error('refreshTiming failed', err)
          );
        }

        trackNode(ctx, args.nodeId);
        return updated;
      },
    }),

    removeNode: tool({
      description:
        'Remove a node entirely (vs. marking it skipped). Prefer skipNode unless the user explicitly wants to delete it.',
      inputSchema: z.object({ nodeId: z.string() }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const node = await getNode(tripId, args.nodeId);
        if (!node) throw new Error(`Node not found: ${args.nodeId}`);
        await deleteNode(tripId, args.nodeId);
        await reorderDay(tripId, node.dayIndex);
        trackNode(ctx, args.nodeId);
        return { ok: true, removedNodeId: args.nodeId };
      },
    }),

    skipNode: tool({
      description:
        'Mark a node as skipped without removing it. Equivalent to updateNode(status: skipped) but explicit.',
      inputSchema: z.object({ nodeId: z.string() }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const node = await updateNode(tripId, args.nodeId, { status: 'skipped' });
        await reorderDay(tripId, node.dayIndex);
        trackNode(ctx, args.nodeId);
        return node;
      },
    }),

    cantDoNode: tool({
      description:
        'User cannot do a planned activity. Triggers either a delay propagation (running_late) or a skip + suggestion refresh (other reasons).',
      inputSchema: z.object({
        nodeId: z.string(),
        reason: z.enum([
          'running_late',
          'not_interested',
          'place_closed',
          'too_tired',
          'something_else',
        ]),
        notes: z.string().optional().describe('For running_late: optional minutes of delay (default 15).'),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const result = await cantDo(tripId, args.nodeId, {
          reason: args.reason as CantDoReason,
          notes: args.notes,
        });
        trackNode(ctx, args.nodeId);
        return result;
      },
    }),

    changeAnchor: tool({
      description:
        'RELOCATION ONLY. Use this when the user changes hotel or airport mid-trip after nodes have been anchored — it ripples through every node anchored to the old value, rewriting location and clearing stale leave/travel times. Do NOT use for the initial naming of the hotel (use updateTrip with the `hotel` field for that). Do NOT call this if no trip exists yet.',
      inputSchema: z.object({
        anchorType: z.enum(['hotel', 'airport']),
        newValue: z.string().describe('New place name, e.g. "Hotel Ramada Jaipur"'),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const req: AnchorChangeRequest = {
          anchorType: args.anchorType as NodeAnchor,
          newValue: args.newValue,
        };
        const result = await changeAnchor(tripId, req);
        ctx.tripUpdated = true;
        ctx.majorMutations.push('changeAnchor');
        result.affectedNodeIds.forEach(id => trackNode(ctx, id));
        return result;
      },
    }),

    computeTiming: tool({
      description:
        'Refresh leave-by and travel-time for the next pending node after the given node (typically called when the user marks something done or active).',
      inputSchema: z.object({ nodeId: z.string() }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        return refreshTiming(tripId, args.nodeId, 'app_open');
      },
    }),

    computeLeaveTime: tool({
      description:
        'Answer any "what time should I leave?" / "how long to get there?" / "when do I need to head out?" question. Use this whenever the user asks about departure timing or travel time between two places — e.g. "What time should I leave the hotel for Universal Studios?", "How long from the airport to the hotel?", "When should we head out for dinner?". Resolves the origin and destination (existing trip nodes, the hotel/airport anchors, or any place name) and computes a precise leave-by time. Origin defaults to the hotel when the user doesn\'t name one ("leave for X" ⇒ from the hotel). The result renders as a structured timing card — do NOT restate the leave time, travel time, or arrival in your text reply; the card is the answer. Keep any text reply to at most one short line that adds context the card does not already show.',
      inputSchema: z.object({
        destination: z
          .string()
          .describe('Where the user is going — a node title from the snapshot, "airport", or any place name (e.g. "Universal Studios").'),
        origin: z
          .string()
          .optional()
          .describe('Where they\'re leaving from. Omit for the hotel (the default), or pass "hotel"/"airport"/a node title/a place name.'),
        arriveBy: z
          .string()
          .optional()
          .describe('Target arrival time if the user gave one, e.g. "9 AM" or "10:30". Omit to compute "leave now → arrive at" instead. If the destination is a planned node with a set time, that time is used automatically.'),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        return computeLeaveTime(tripId, {
          destination: args.destination,
          origin: args.origin,
          arriveBy: args.arriveBy,
        });
      },
    }),

    computePhase: tool({
      description:
        'Recompute the current phase of the trip. Returns active phase, days until departure, active day index, and any phase-specific prompts.',
      inputSchema: z.object({}),
      execute: async () => {
        const tripId = requireTripId(ctx);
        return computePhase(tripId);
      },
    }),

    computeWhatNext: tool({
      description:
        'Return the current "what should I do next" recommendation: now / next / later, with rationale and active reminders.',
      inputSchema: z.object({
        time: z.string().optional().describe('Override the current time, e.g. "2:00 PM" or ISO. Default = now.'),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        return computeWhatNext(tripId, { time: args.time, userId: ctx.userId });
      },
    }),

    listSuggestions: tool({
      description:
        'Get LLM-backed activity suggestions for a given day, taking gaps and preferences into account.',
      inputSchema: z.object({ dayIndex: z.number().int() }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        return getSuggestions({
          tripId,
          dayIndex: args.dayIndex,
          triggerType: 'manual',
          userId: ctx.userId,
        });
      },
    }),

    addReminder: tool({
      description:
        'Supplemental tool — attaches a reminder to a node that is ALREADY visible to the user. Call this ONLY after addNode has created the underlying node (a prep task, on-trip checklist item, or on-trip note); never as the primary/first tool for a "remind me to X" request. Strongly prefer triggerType="node" with triggerNodeId set to the id returned by the preceding addNode. triggerType controls when the reminder fires: "node" (specific activity — default), "anchor" (hotel/airport), "time" (ISO timestamp), or "always".',
      inputSchema: z.object({
        text: z.string(),
        triggerType: z.enum(['node', 'anchor', 'time', 'always']),
        triggerNodeId: z.string().optional(),
        triggerAnchor: z.enum(['hotel', 'airport', 'none']).optional(),
        triggerTime: z.string().optional(),
      }),
      execute: async (args) => {
        const tripId = requireTripId(ctx);
        const req: AddReminderRequest = {
          text: args.text,
          triggerType: args.triggerType,
          triggerNodeId: args.triggerNodeId,
          triggerAnchor: args.triggerAnchor as NodeAnchor | undefined,
          triggerTime: args.triggerTime,
        };
        return addReminder(tripId, req);
      },
    }),

    getPreferences: tool({
      description: 'Read the merged (global + trip) preferences for the current user.',
      inputSchema: z.object({}),
      execute: async () => {
        const tripId = requireTripId(ctx);
        return getPreferences(tripId, ctx.userId);
      },
    }),

    updatePreferences: tool({
      description:
        'Merge new preferences. scope=global persists across trips; scope=trip overrides global for this trip only.',
      inputSchema: z.object({
        scope: z.enum(['global', 'trip']),
        food: z
          .object({
            veg: z.boolean().optional(),
            halal: z.boolean().optional(),
            cuisines: z.array(z.string()).optional(),
            confidence: z.number().optional(),
          })
          .optional(),
        pace: z
          .object({
            type: z.enum(['relaxed', 'moderate', 'packed']),
            confidence: z.number().optional(),
          })
          .optional(),
        interests: z.array(z.string()).optional(),
        withChild: z.object({ prefer: z.array(z.string()) }).optional(),
      }),
      execute: async (args) => {
        const patch: Partial<PreferenceSet> = {};
        if (args.food) {
          patch.food = {
            ...args.food,
            confidence: args.food.confidence ?? 0.8,
          } as PreferenceSet['food'];
        }
        if (args.pace) {
          patch.pace = {
            type: args.pace.type,
            confidence: args.pace.confidence ?? 0.8,
          };
        }
        if (args.interests) patch.interests = args.interests;
        if (args.withChild) patch.withChild = args.withChild;

        if (args.scope === 'global') {
          await updateGlobalPreferences(ctx.userId, patch);
        } else {
          const tripId = requireTripId(ctx);
          await updateTripPreferences(tripId, patch);
        }
        ctx.majorMutations.push('updatePreferences');
        return { ok: true, scope: args.scope, applied: patch };
      },
    }),
  };

  // ── Per-topic info-capture tools ────────────────────────────────────────
  // Dedicated tools for recording user-supplied facts about a specific
  // planning topic (visa, insurance, food, weather). When the user states
  // something concrete about one of these — "my e-visa is approved", "we're
  // vegetarian", "insurance booked with €50k cover" — route it through the
  // matching tool so the fact lives on its topic (the trip's plan check, a
  // planning-stage record) rather than being lost in free-text. The fact is
  // amalgamated into the topic's existing `summary` briefing line — merged
  // with whatever is already there, not overwritten. Optionally mark the topic
  // handled (status 'satisfied') or not applicable ('not-required'). Each is
  // trip-scoped (active trip / tripHint).
  function topicInfoTool(kind: PlanCheckKind, description: string) {
    return tool({
      description,
      inputSchema: z.object({
        info: z
          .string()
          .describe(
            'The specific fact the user provided about this topic, in their terms — e.g. "e-visa approved, valid 60 days", "vegetarian, no egg", "travel insurance booked, €50k medical".'
          ),
        status: z
          .enum(['satisfied', 'not-required', 'required'])
          .optional()
          .describe(
            "Optional. 'satisfied' = user has handled this (visa obtained, insurance booked). 'not-required' = doesn't apply to them. 'required' = still outstanding. Omit to leave the current status untouched."
          ),
      }),
      execute: async (args: { info: string; status?: 'satisfied' | 'not-required' | 'required' }) => {
        const tripId = requireTripId(ctx);
        const check = await recordCheckInfo(tripId, kind, {
          info: args.info,
          status: args.status,
        });
        ctx.majorMutations.push(`record:${kind}`);
        return { kind: check.kind, status: check.status, summary: check.summary ?? null };
      },
    });
  }

  tools.recordVisaInfo = topicInfoTool(
    'visa',
    'Record a visa / entry fact the USER provides about this trip — e.g. "I already have a visa", "e-visa approved", "visa-on-arrival, paid $30", "passport renewed". This stores what the user told you on the visa topic; it does not look anything up. Set status="satisfied" when they have their visa sorted, "not-required" when they confirm none is needed.'
  );
  tools.recordInsuranceInfo = topicInfoTool(
    'insurance',
    'Record a travel/medical-insurance fact the USER provides — e.g. "booked travel insurance, €50k medical cover", "covered by my credit card", "decided to skip insurance". Stores it on the insurance topic. Set status="satisfied" when they have a policy, "not-required" when they opt out.'
  );
  tools.recordFoodInfo = topicInfoTool(
    'food',
    'Record a food / dietary fact the USER provides for this trip — e.g. "we\'re vegetarian", "halal only", "allergic to peanuts", "want to try local seafood". Stores it on the food topic. (For durable cross-trip diet preferences, also consider updatePreferences.)'
  );
  tools.recordWeatherInfo = topicInfoTool(
    'weather',
    'Record a weather / packing fact the USER provides for this trip — e.g. "packing for cold, bringing a heavy jacket", "checked the forecast: rain all week", "we have rain gear sorted". Stores it on the weather topic.'
  );

  // Conditionally register webLookup — only when a Tavily key is configured.
  // Hiding it (vs. registering with a runtime error) keeps the LLM from
  // wasting a tool slot on something it can't actually use.
  if (isWebSearchEnabled()) {
    tools.webLookup = tool({
      description:
        "Live web search (Tavily). Use ONLY when the user asks for or relies on a current/specific fact you don't have: hotel check-in/check-out times and policies, flight schedules from a flight number, restaurant or attraction opening hours, current visa/entry rules, ticket prices, weather forecasts. Do NOT use for general trip ideas, things you already know reliably, or to pad responses. Pass a focused query — include the specific name and city/date so results are precise (e.g. \"Hyatt Regency Goa check-in time\", \"AI302 schedule today\"). The result includes a synthesized answer plus source URLs; cite when the user is making a decision on it.",
      inputSchema: z.object({
        query: z.string().describe('Focused web query — include name + city/date for precision.'),
        depth: z
          .enum(['basic', 'advanced'])
          .optional()
          .describe(
            "'basic' (default) is faster and usually sufficient. Use 'advanced' only when basic missed the answer."
          ),
      }),
      execute: async (args) => {
        try {
          const result = await webSearch(args.query, { depth: args.depth });
          return result;
        } catch (err) {
          return {
            answer: '',
            sources: [],
            error: (err as Error).message,
          };
        }
      },
    });
  }

  return tools;
}

// Apply post-turn side effects: mark memory dirty when major mutations
// happened. Called by the orchestrator from streamText's onFinish.
export async function applyMajorMutationSideEffects(ctx: ToolContext): Promise<void> {
  if (ctx.tripId && ctx.majorMutations.length > 0) {
    await markDirty(ctx.tripId);
  }
}
