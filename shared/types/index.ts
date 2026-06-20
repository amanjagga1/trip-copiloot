// ─── Core Domain Types ───────────────────────────────────────────────────────

export type NodeStatus = 'pending' | 'active' | 'done' | 'skipped';
// 'note' = sub-node nested under a parent activity (e.g. rides inside Universal
// Studios). Notes are excluded from timing, ordering, and day-fullness logic.
export type NodeType = 'activity' | 'travel' | 'prep' | 'note';

// V2 phase model. Arrival is folded into Travel. "day" covers all in-trip days
// (the active day index is tracked separately on phaseEngine output).
export type TripPhase = 'plan' | 'prep' | 'travel' | 'day' | 'departure';

// Sentinel dayIndex for nodes the user has expressed interest in but not yet
// committed to a specific day. Surfaced as a sibling "Unplanned" tab via
// PhaseOutput.extraTabs (it is NOT a value in TripPhase — phase stays
// temporal / mutually exclusive). Engines that drive actionability
// (whatNextEngine, timingEngine, adaptationEngine) ignore these nodes; they
// participate only in the Unplanned view until promoted via scheduleNode.
export const UNPLANNED_DAY = -2;

// Additional always-on tabs that the client renders alongside the temporal
// phase tabs (Plan / Prep / Travel / Day N / Departure).
export type ExtraTab = 'unplanned';

export interface GeoCoords {
  lat: number;
  lng: number;
}

export interface NodeLocation {
  name: string;
  coords?: GeoCoords;
}

export interface NodeTime {
  preferred: string;       // e.g. "8 PM"
  window: [string, string]; // e.g. ["6 PM", "10 PM"]
}

export type NodeAnchor = 'hotel' | 'airport' | 'none';

// Auto-generated key info about a place — surfaced on the activity card
// and inside What Next when this node is "now".
export interface DestinationBrief {
  essentials: string[];      // 3–5 must-know facts ("Closes 6 PM", "Ticket ₹200", "Modest dress")
  checklist?: string[];      // what to bring/wear ("water bottle", "ID", "comfortable shoes")
  bookingInfo?: string;      // "Book in advance — sells out by noon" or null
  practical?: {
    hours?: string;
    dressCode?: string;
    accessibility?: string;
    averageDuration?: string;
  };
  generatedAt: string;       // ISO timestamp — refreshable
}

export interface TripNode {
  id: string;
  tripId: string;
  title: string;
  type: NodeType;
  // Sub-nodes (type='note') reference a parent activity. One level only —
  // a parent cannot itself have a parentId.
  parentId?: string;
  location?: NodeLocation;
  time?: NodeTime;
  softBefore: string[];    // IDs of nodes that should precede this one
  status: NodeStatus;
  confidence: number;      // 0.0–1.0
  leaveTime?: string;      // computed by timing engine
  travelTime?: string;     // computed by timing engine, e.g. "20 mins"
  dayIndex: number;        // 0 = first trip day, -1 = pre-trip prep, -2 = unplanned (UNPLANNED_DAY)
  order: number;           // sort order within the day (or within the parent for sub-nodes)
  tags?: string[];
  notes?: string;
  // Visual context
  photoUrl?: string;
  // Auto-populated brief about the destination (LLM-generated, cached)
  brief?: DestinationBrief;
  // Anchor: a context-level dependency. When the anchor changes (e.g. user
  // changes hotel), this node's location/timing is recomputed.
  anchor?: NodeAnchor;
  // Set by adaptationEngine when a node's window has closed and the user
  // hasn't acted; used to start the grace period before auto-skipping.
  autoSkipPromptedAt?: string;
  createdAt: string;       // ISO timestamp
  updatedAt: string;
}

// User-defined reminder. Fires when the user is heading to a relevant
// node, anchor, or time. Surfaced inside the What Next rationale.
export interface UserReminder {
  id: string;
  tripId: string;
  text: string;              // "Carry passport", "Bring sunglasses"
  triggerType: 'node' | 'anchor' | 'time' | 'always';
  triggerNodeId?: string;    // when triggerType = 'node'
  triggerAnchor?: NodeAnchor;// when triggerType = 'anchor'
  triggerTime?: string;      // ISO — when triggerType = 'time'
  active: boolean;
  createdAt: string;
}

// ─── Trip & Context ───────────────────────────────────────────────────────────

export interface Traveler {
  age?: number;
  label?: string; // "infant", "toddler", "teen"
}

export interface TripTravelers {
  adults: number;
  children: Traveler[];
}

export interface Trip {
  id: string;
  userId: string;
  // Optional so a trip can be auto-created from the first node mutation
  // before the user has named a destination. Rendered as "Untitled trip"
  // until set. Plan processors gate on this being present.
  destination?: string;
  dates: [string, string]; // ISO date strings [start, end]
  travelers: TripTravelers;
  phase: TripPhase;
  flightNumber?: string;
  flightDepartureTime?: string;
  flightArrivalTime?: string;
  flightOrigin?: string;       // city or airport code, e.g. "DEL"
  flightDestination?: string;  // city or airport code, e.g. "GOI"
  hotel?: string;
  // Booking documents the user has shared so they're ready to use on travel
  // day. "Shared" can come from a card upload (the file is stored as a data
  // URL) or from a prior chat share (flag only — the file lives in the chat
  // thread). The prep phase hides the flight/hotel card once shared.
  flightTicketUrl?: string;      // uploaded flight ticket/boarding pass (data URL)
  flightTicketShared?: boolean;  // true once shared via upload OR chat
  hotelBookingUrl?: string;      // uploaded hotel booking confirmation (data URL)
  hotelBookingShared?: boolean;  // true once shared via upload OR chat
  // Auto-enriched by placesService at trip create/update.
  photoUrl?: string;       // destination hero photo
  hotelPhotoUrl?: string;  // hotel photo when hotel is set
  // Pre-trip planning checks (visa, weather, currency, etc.). Maintained by
  // planEngine processors that subscribe to trip update events.
  planChecks?: PlanCheck[];
  createdAt: string;
  updatedAt: string;
}

// ─── Plan Checks (pre-trip planning) ─────────────────────────────────────────

export type PlanCheckKind =
  | 'flights'
  | 'hotels'
  | 'visa'
  | 'weather'
  | 'currency'
  | 'food'
  | 'insurance'
  | 'immigration'
  | 'prep_checklist';

export type PlanCheckStatus =
  | 'pending'        // prereqs not met yet (e.g. need flight origin to compute visa)
  | 'processing'     // currently running
  | 'required'       // user action needed (book it / apply / etc.)
  | 'not-required'   // checked → user is fine (visa-free, no insurance needed, etc.)
  | 'satisfied'      // user has handled it (flight booked, hotel set)
  | 'failed';        // processor errored

export interface PlanCheck {
  id: string;            // `${tripId}_${kind}`
  kind: PlanCheckKind;
  status: PlanCheckStatus;
  summary?: string;      // one-line UI text — "Visa not required for IN→TH"; also where user-supplied facts for this topic are amalgamated
  details?: unknown;     // kind-specific payload (forecast, FX rate, list of foods, ...)
  lastRunAt?: string;    // last time the processor ran (ISO)
  error?: string;        // populated when status = 'failed'
  createdAt: string;
  updatedAt: string;
}

export interface TripContext {
  trip: Trip;
  nodes: TripNode[];
  preferences: MergedPreferences;
}

// ─── Preferences ─────────────────────────────────────────────────────────────

export interface FoodPreference {
  veg?: boolean;
  halal?: boolean;
  cuisines?: string[];
  confidence: number;
}

export interface PacePreference {
  type: 'relaxed' | 'moderate' | 'packed';
  confidence: number;
}

export interface PreferenceSet {
  food?: FoodPreference;
  pace?: PacePreference;
  interests?: string[];        // e.g. ["historical", "nature", "food"]
  withChild?: {
    prefer: string[];          // e.g. ["parks", "indoor"]
  };
}

export interface Preferences {
  global: PreferenceSet;
  trip: Partial<PreferenceSet>;
}

export type MergedPreferences = PreferenceSet; // trip overrides global

// ─── Engine Outputs ───────────────────────────────────────────────────────────

export interface NodeRationale {
  summary: string;          // one-line for the card
  factors: string[];        // bullet points for expanded view
}

export interface WhatNextItem extends TripNode {
  asQuestion: boolean;      // true when confidence < 0.7
  rationale: NodeRationale;
  // Reminders that apply right now (user-set, matched by node/anchor/time)
  activeReminders: UserReminder[];
}

export interface WhatNextOutput {
  now: WhatNextItem | null;
  next: TripNode | null;
  later: TripNode[];
  computedAt: string;
  staticMapUrl?: string;    // route preview from current location → "now" node
}

export interface TimingOutput {
  nodeId: string;
  leaveTime: string;
  travelTime: string;
  travelMode: 'driving' | 'walking' | 'transit';
}

// Answer to an ad-hoc "what time should I leave X for Y?" question. Produced
// by timingEngine.computeLeaveTime and rendered as a structured TimingCard in
// chat — the card IS the answer, the LLM should not restate it in prose.
export interface LeaveTimeResult {
  kind: 'leaveTime';
  origin: { label: string; coords?: GeoCoords };
  destination: { label: string; coords?: GeoCoords };
  travelMode: 'driving' | 'walking' | 'transit';
  // Present only when both endpoints resolved to coords and Maps answered.
  travelTime?: string;      // human string, e.g. "35 mins"
  travelMinutes?: number;
  leaveBy?: string;         // "8:25 AM" — when to depart the origin
  arriveBy?: string;        // target/derived arrival, "9:00 AM"
  // 'arriveBy': computed leaveBy from a known target arrival.
  // 'leaveNow': no target given — arriveBy is now + travel.
  basis: 'arriveBy' | 'leaveNow';
  staticMapUrl?: string;    // route preview when both coords known
  // Set when we couldn't complete the calc (missing coords, no Maps key);
  // the card renders a degraded state explaining what's missing.
  warning?: string;
  computedAt: string;
}

export interface DelayPropagationResult {
  triggeredByNodeId: string;
  delayMinutes: number;
  impactedNodes: Array<{
    nodeId: string;
    oldLeaveTime: string;
    newLeaveTime: string;
    newETA: string;
  }>;
}

// ─── Suggestions ─────────────────────────────────────────────────────────────

export interface Suggestion {
  id: string;
  title: string;
  tags: string[];
  reason: string;
  location?: string;
  estimatedDuration?: number; // minutes
  rating?: number;
  photoUrl?: string;
}

// ─── Phase Engine ─────────────────────────────────────────────────────────────

export interface PhaseOutput {
  phase: TripPhase;
  daysUntilDeparture: number;
  // Active day index (0-based) when phase === 'day'. -1 otherwise.
  activeDayIndex: number;
  prompts: string[];           // context-collection questions to surface
  autoCreatedNodeIds: string[];
  // Always-on tabs the client renders alongside the temporal phase tabs.
  // Currently used for 'unplanned' — present when any node has dayIndex
  // === UNPLANNED_DAY. Phase itself stays mutually exclusive.
  extraTabs: ExtraTab[];
}

// ─── Auto-Adaptation ─────────────────────────────────────────────────────────

export type CantDoReason =
  | 'running_late'
  | 'not_interested'
  | 'place_closed'
  | 'too_tired'
  | 'something_else';

export interface CantDoResult {
  nodeId: string;
  reason: CantDoReason;
  action: 'skipped' | 'delayed' | 'replaced';
  delayPropagation?: DelayPropagationResult;
  suggestionsTriggered: boolean;
}

// ─── Conversation & Memory (V2) ──────────────────────────────────────────────

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  ts: string;
  // For role='assistant' messages that called tools, or role='tool' results.
  toolCalls?: ToolCallRecord[];
  toolCallId?: string;       // when role='tool', references the assistant's call
}

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface TripMemory {
  tripId: string;
  tripSummary: string;
  conversationSummary: string;
  generatedAt: string;
  freshnessVersion: number;
  isDirty: boolean;
  messageCountAtGeneration: number;
}

// ─── API Request/Response shapes ─────────────────────────────────────────────

export interface CreateTripRequest {
  destination?: string;
  dates: [string, string];
  travelers: TripTravelers;
  userId: string;
}

export interface AddNodeRequest {
  title: string;
  type: NodeType;
  parentId?: string;       // when set, creates a sub-node under this parent
  location?: NodeLocation;
  time?: NodeTime;
  softBefore?: string[];
  // Omit when the user hasn't named or implied a day. The server stores it as
  // UNPLANNED_DAY (-2) and surfaces it under the Unplanned tab until promoted
  // via scheduleNode.
  dayIndex?: number;
  tags?: string[];
  notes?: string;
  anchor?: NodeAnchor;
}

// Returned by the chat orchestrator's `suggestNode` tool when the LLM proposes
// adding something but isn't confident enough to insert it directly. The
// client renders this as a "+ Add to trip" CTA card.
export interface NodeSuggestion {
  kind: 'nodeSuggestion';
  // The payload the client will pass back to `POST /api/trips/:tripId/nodes`
  // when the user clicks "Add to trip".
  proposal: AddNodeRequest;
  // One-line reason shown next to the CTA so the user knows what they're adding.
  reason: string;
}

export interface AnchorChangeRequest {
  anchorType: NodeAnchor;
  newValue: string;          // place name
  newCoords?: GeoCoords;     // optional; if missing, server geocodes via Places
}

export interface AnchorChangeResult {
  anchorType: NodeAnchor;
  newValue: string;
  affectedNodeIds: string[];
  retimedCount: number;
}

export interface AddReminderRequest {
  text: string;
  triggerType: 'node' | 'anchor' | 'time' | 'always';
  triggerNodeId?: string;
  triggerAnchor?: NodeAnchor;
  triggerTime?: string;
}

export interface UpdateNodeRequest {
  title?: string;
  type?: NodeType;
  location?: NodeLocation;
  time?: NodeTime;
  softBefore?: string[];
  status?: NodeStatus;
  tags?: string[];
  notes?: string;
  // Computed by Timing Engine — accepted via internal update path
  leaveTime?: string;
  travelTime?: string;
}

export interface CantDoRequest {
  reason: CantDoReason;
  notes?: string;
}
