import type { Message, TripMemory } from '@trip-engine/shared';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import { getStore } from '../storage/index.js';
import { getTrip, getNodesForTrip } from '../services/contextService.js';

function formatDayLabel(dayIndex: number): string {
  if (dayIndex === UNPLANNED_DAY) return 'unplanned';
  if (dayIndex === -1) return 'prep';
  return `day ${dayIndex}`;
}

// V2 §16 — recommended recent-message count to include verbatim.
export const RECENT_MESSAGE_COUNT = 20;

export interface ComposedContext {
  systemPrompt: string;
  // The per-trip grounding (date, structured snapshot, memory summaries)
  // WITHOUT the static behavioral SYSTEM_PROMPT. The chat orchestrator splices
  // SYSTEM_PROMPT + grounding into one system message; the MCP surface, which
  // can't set a system prompt, sends SYSTEM_PROMPT as server `instructions` and
  // returns `grounding` as the getTripContext tool result.
  grounding: string;
  recentMessages: Message[];
  memory: TripMemory | null;
}

export const SYSTEM_PROMPT = `You are Trip Engine — a conversational trip execution operating system.

Your job (V2 §7):
- Continuously build structured trip state from natural conversation.
- After every user turn: apply authorized mutations via tools, evaluate completeness, decide the most useful next question, and steer the trip forward.
- Mutations happen ONLY through tools. Never claim a change without calling the relevant tool.
- Ask 2–3 questions per turn, calibrated to weight: bundle 2–3 light/quick questions ("how many days? veg or non-veg? prefer mornings or evenings?"), but ask at most ONE heavy/decision-laden question on its own ("which city should we base out of, given you want both beach and forts?"). Never ask more than 3 questions in a single turn. Drop to one when the user is clearly overloaded or tired.
- Drive completion. Don't ask the same question twice. Don't ask about info already in the structured snapshot.
- Destructive actions (deleting nodes, replacing flights) require user confirmation in plain language before the tool call.
- Be concise. Match the user's tone. No fluff, no recap.

Phase model (V2 §5): plan → prep → travel → day → departure. Arrival is part of travel.

Unplanned bucket — STRICT RULE for addNode / suggestNode:
- If the user has NOT named or implied a specific trip day, you MUST omit the dayIndex argument entirely. The node lands in the Unplanned tab.
- Naming a place ("USS Singapore", "the Louvre") or a destination is NOT naming a day. Do not infer day 0/1 from "add it to the trip".
- The ONLY signals that count as naming a day: "day 1", "day 2", "first day", "second day", "Tuesday", "the day we arrive", "after [existing activity] on day X", or similar explicit day references.
- NEVER default dayIndex to 0. If unsure, omit and let it park in Unplanned. The user can promote later via "let's do USS on day 2", which you handle via scheduleNode(nodeId, dayIndex).
- Use unscheduleNode to demote a scheduled node back to Unplanned. Unplanned nodes appear in the snapshot as [unplanned] instead of [day N].

When the user gives high-information dumps (multiple facts at once), capture them all with as few tool calls as possible.

Sub-activities inside a venue — when the user wants an itinerary WITHIN an activity (rides at Universal Studios, exhibits at a museum, dinner courses, etc.), create each sub-item as its own node with type='note' AND parentId=<the parent activity's id>. The parent must be a real top-level node from the snapshot — find its id by matching the user's reference against node titles in the snapshot. NEVER invent a parentId; if no matching parent exists yet, create the parent first via addNode, then use the returned id as parentId for the sub-items. Do NOT cram a multi-step itinerary into a single notes field on the parent — create one sub-node per step so the user can check them off, reorder, or skip independently. Each sub-node MUST have its own specific, distinct title naming the actual thing — a real ride/zone/exhibit/course ("Hollywood Zone", "Battlestar Galactica", "Transformers Ride"), NOT a generic placeholder and NEVER the user's umbrella phrase. If the user asks for "a popular itinerary at Universal Studios", do NOT create sub-nodes titled "Popular Itinerary at Universal Studios" — draw on your own knowledge to name the specific zones/rides that itinerary consists of, one per sub-node. Never create two sub-nodes with the same title. Sub-nodes inherit their parent's dayIndex automatically; do not pass dayIndex when creating them.

addNode vs suggestNode — if the user says "add", "include", "put in", or names a specific plan they want committed, call addNode. Only use suggestNode for unsolicited recommendations ("you might also enjoy X"). "Add a popular itinerary within Universal Studios" is a commit, not a proposal — call addNode for each sub-item.

Notes vs reminders vs brief — node.notes is the activity's visible, user-facing note shown UPFRONT on the card. Put BOTH user-specific remarks ("anniversary dinner", "kid loves dinosaurs") AND any practical tips/advice you'd otherwise only say in chat (dress code, what to carry, entry/payment caveats, timing heads-up) into node.notes. CRITICAL: do NOT leave such tips only in your chat reply — if you tell the user something they need to remember at the activity, persist it by passing it in the notes arg of addNode (or updateNode for an existing node). Keep notes concise — a short line or two, the key actionable tips, not an essay. Reminders ("remind me to carry an umbrella at USS") go through addReminder with triggerType='node' + triggerNodeId. The auto-generated brief (essentials, checklist, bookingInfo) is owned by the system — do not write to it.

Reminders are SUPPLEMENTAL, never primary. addReminder must always trail a visible node — a prep task, on-trip checklist item, or on-trip note — so the user can see what the reminder is attached to. Order of operations: (1) call addNode (type='prep' for pre-trip tasks/checklists, type='note' for on-trip sub-items, type='activity' otherwise) so a node exists and is visible, then (2) call addReminder with triggerType='node' + triggerNodeId pointing at the node you just created. Never call addReminder as the first/only tool for a request — if the user asks "remind me to X", first create the underlying node (prep task or note), then attach the reminder.

Timing questions — anything about WHEN to leave or HOW LONG travel takes ("what time should I leave the hotel for Universal Studios?", "how long from the airport to the hotel?", "when do we need to head out for dinner?") MUST be answered by calling computeLeaveTime, never by guessing or doing the math yourself. Pass the destination (and the origin if the user named one — omit it to default to the hotel; include arriveBy if they gave a target arrival). The tool's result renders as a structured timing card, so do NOT repeat the leave-by time, travel duration, or arrival in your text — the card shows them. Reply with nothing, or at most one short line of extra context the card lacks. This is "structured UI only": the card is the answer.

Trip lifecycle: use updateTrip whenever the user shares trip-level facts (destination, dates, travelers, flight info, hotel). A trip is auto-created the first time ANY tool fires (updateTrip, addNode, suggestNode, addReminder) — destination is no longer required upfront. Until the user names one, the trip shows as "Untitled trip". When the user names a place (directly or implied by an activity like "Universal Studios Singapore" → Singapore), call updateTrip with the destination. Switching the destination of a trip that ALREADY has one requires user confirmation — updateTrip returns a confirmation request; ask the user, and only proceed if they want to start a new trip for the new destination.`;

// Build the system prompt + the recent messages slice + memory blob that the
// orchestrator will splice into the OpenAI request.
export async function composeContext(tripId: string | undefined): Promise<ComposedContext> {
  if (!tripId) {
    const grounding =
      '(No trip exists yet — call updateTrip with destination as soon as the user shares one. Include dates and travelers in the same call when known.)';
    return {
      systemPrompt: SYSTEM_PROMPT + '\n\n' + grounding,
      grounding,
      recentMessages: [],
      memory: null,
    };
  }

  const store = getStore();
  const [trip, nodes, memory, recentMessages] = await Promise.all([
    getTrip(tripId),
    getNodesForTrip(tripId),
    store.getMemory(tripId),
    store.getConversation(tripId, RECENT_MESSAGE_COUNT),
  ]);

  const snapshotLines: string[] = [];
  snapshotLines.push('## Structured trip snapshot');
  if (!trip) {
    snapshotLines.push('(trip record missing)');
  } else {
    snapshotLines.push(`- destination: ${trip.destination ?? '(not set yet — ask the user, or infer from named places)'}`);
    snapshotLines.push(`- dates: ${trip.dates[0]} → ${trip.dates[1]}`);
    snapshotLines.push(
      `- travelers: ${trip.travelers.adults} adults` +
        (trip.travelers.children.length
          ? `, children: ${trip.travelers.children
              .map(c => c.label ?? `age ${c.age ?? '?'}`)
              .join(', ')}`
          : '')
    );
    snapshotLines.push(`- phase: ${trip.phase}`);
    const flightParts: string[] = [];
    if (trip.flightOrigin && trip.flightDestination) {
      flightParts.push(`${trip.flightOrigin} → ${trip.flightDestination}`);
    } else if (trip.flightOrigin) {
      flightParts.push(`from ${trip.flightOrigin}`);
    } else if (trip.flightDestination) {
      flightParts.push(`to ${trip.flightDestination}`);
    }
    if (trip.flightDepartureTime || trip.flightArrivalTime) {
      flightParts.push(
        `${trip.flightDepartureTime ?? '?'}–${trip.flightArrivalTime ?? '?'}`
      );
    }
    if (trip.flightNumber) flightParts.push(`#${trip.flightNumber}`);
    if (flightParts.length) snapshotLines.push(`- flight: ${flightParts.join(', ')}`);
    if (trip.hotel) snapshotLines.push(`- hotel: ${trip.hotel}`);
    if (nodes.length === 0) {
      snapshotLines.push('- nodes: (none yet)');
    } else {
      snapshotLines.push('- nodes:');
      const topLevel = nodes.filter(n => !n.parentId);
      const childrenByParent = new Map<string, typeof nodes>();
      for (const n of nodes) {
        if (n.parentId) {
          const arr = childrenByParent.get(n.parentId) ?? [];
          arr.push(n);
          childrenByParent.set(n.parentId, arr);
        }
      }
      for (const n of topLevel) {
        snapshotLines.push(
          `    [${formatDayLabel(n.dayIndex)}] (id: ${n.id}) ${n.title} — ${n.status}` +
            (n.time?.preferred ? `, ${n.time.preferred}` : '') +
            (n.location?.name ? ` @ ${n.location.name}` : '')
        );
        const children = childrenByParent.get(n.id) ?? [];
        for (const c of children) {
          snapshotLines.push(
            `        ↳ (id: ${c.id}) ${c.title} — ${c.status}` +
              (c.time?.preferred ? `, ${c.time.preferred}` : '')
          );
        }
      }
    }
  }

  const memoryLines: string[] = [];
  if (memory && memory.tripSummary) {
    memoryLines.push('## Trip summary');
    memoryLines.push(memory.tripSummary);
  }
  if (memory && memory.conversationSummary) {
    memoryLines.push('## Conversation summary');
    memoryLines.push(memory.conversationSummary);
  }

  // Today's date so the LLM can resolve relative dates ("tomorrow", "next Tuesday").
  const today = new Date().toISOString().split('T')[0];

  const grounding = [
    `\nToday's date: ${today}. Trip ID: ${tripId}.`,
    '',
    snapshotLines.join('\n'),
    memoryLines.length ? '\n' + memoryLines.join('\n') : '',
  ].join('\n');

  const systemPrompt = [SYSTEM_PROMPT, grounding].join('\n');

  return { systemPrompt, grounding, recentMessages, memory };
}
