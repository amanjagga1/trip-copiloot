# Trip Engine — High-Level Architecture

*Companion to SPEC_V2.md. Optimized for review, not implementation.*

---

## 1. One-Line Summary

A conversational trip execution workspace where an LLM drives planning and execution, deterministic engines own structure and timing, and a single `TripStore` owns all persistence behind one interface.

---

## 2. System Shape

```txt
            ┌────────────────────────────┐
            │          Client            │
            │  React + Zustand + AI SDK  │
            │   sidebar / phases / chat  │
            └──────────────┬─────────────┘
                           │ POST /api/chat (stream)
                           │ inline edits → tool-equivalent endpoints
                           ▼
            ┌────────────────────────────┐
            │       Orchestrator         │
            │  chatController            │
            │  promptBuilder             │
            │  toolRegistry              │
            └──────┬──────────┬──────────┘
                   │          │
          tool calls          context load
                   │          │
        ┌──────────▼──┐  ┌────▼─────────┐
        │   Engines   │  │    Memory    │
        │ graph       │  │ summaries    │
        │ timing      │  │ composer     │
        │ phase       │  │ scheduler    │
        │ whatNext    │  │ invalidation │
        │ suggestion  │  └──────┬───────┘
        └──────┬──────┘         │
               │                │
               ▼                ▼
            ┌──────────────────────┐
            │      TripStore       │
            │ InMemory | Firestore │
            └──────────┬───────────┘
                       │
                  ┌────▼────┐
                  │ Maps /  │
                  │  LLM    │  (external)
                  └─────────┘
```

---

## 3. Layered Responsibility

| Layer            | Owns                                                | Does NOT own                     |
| ---------------- | --------------------------------------------------- | -------------------------------- |
| Client           | Rendering, inline edits, voice, streaming UI        | Trip logic, completeness checks  |
| Orchestrator     | Prompt assembly, tool dispatch, streaming protocol  | Domain math, persistence details |
| LLM              | Conversation, completeness, prioritization          | Mutations (only via tools)       |
| Engines          | Graph order, timing, phase, what-next, suggestions  | Talking to the user              |
| Memory           | Summaries, freshness, async regen scheduling        | Source-of-truth state            |
| Storage          | Persistence behind `TripStore`                      | Business logic                   |

The hard rule: **the LLM never mutates state directly — only through registered tools.** Every other boundary follows from that.

---

## 4. Data Model (Conceptual)

Three tiers, only two of them authoritative:

1. **Raw conversation** — append-only message log. Source of truth.
2. **Structured trip state** — flights, stays, nodes, phases, preferences, timing, plan checks. Source of truth.
3. **Generated summaries** — trip + conversation summaries. Auxiliary; regenerable.

`planChecks` is a fixed-shape sub-array on the trip — one row per known check kind (`flights`, `hotels`, `visa`, `weather`, `currency`, `food`, `insurance`, `prep_checklist`). Rows are seeded `pending` at trip creation and updated by background processors (see §6.9). The UI reads them as a completeness rail without waiting for any engine.

Priority when context is tight: structured state > recent raw > trip summary > conversation summary > older raw.

---

## 5. Request Lifecycle (Chat Turn)

```txt
user message
  → load { trip snapshot, summaries, recent N messages }
  → promptBuilder assembles context
  → LLM call (streamed)
      ├─ tool call → engine/store → tool result → fed back
      ├─ tool call → ...
      └─ token stream → client
  → persist mutations
  → emit { type: 'done', stateChanges }
  → async: scheduler decides whether to regenerate summaries
```

Streaming protocol carries four event types: `tool`, `tool_result`, `token`, `done`. The client renders tool activity inline.

---

## 6. Engines — In Depth

Engines are the deterministic core. Each one is small, scoped, and ignorant of the LLM, the streaming protocol, and the client. The LLM proposes; engines decide; the store records. This split is the reason a model upgrade, a UI rewrite, or a Firestore migration can each happen without disturbing the other two.

Common shape: `(TripState, inputs) → TripState' + persisted side effects through TripStore`. No engine talks to another engine via the LLM — they call each other directly when needed (e.g. `whatNextEngine` uses `graphEngine.orderNodes`).

### 6.1 graphEngine — ordering, soft deps, conflict, status

Owns the shape of a day. Three responsibilities, each a pure function plus one persisted variant.

- `computeConfidence(node) → 0..1` — heuristic completeness score. Base 0.3, plus title (+0.1), location name (+0.25), coords (+0.1), preferred time (+0.15), window (+0.1). Prep nodes are pinned at 0.95 (they don't need place/time). Used downstream by `whatNextEngine` to decide when to render a node "as a question" vs. an instruction.
- `orderNodes(nodes) → nodes[]` — topological sort respecting `softBefore[]`. Soft deps are dropped when the prerequisite is `done` or `skipped`. Within that, time is the primary hint: window-start (or preferred), then existing `order`. So the LLM can suggest "dinner before fort" by setting `softBefore`, but two morning visits with no link order naturally by time.
- `detectConflicts(nodes)` — same-`preferred` clashes among pending/active nodes. Surfaced to the UI; never auto-resolved by the engine.
- `isValidTransition(from, to)` — the four-state machine (`pending → active|skipped`, `active → done|skipped`, `done → ∅`, `skipped → pending`). Enforced in the `updateNode` tool path so the LLM can't skip a step.
- `reorderDay(tripId, dayIndex)` — pulls all nodes for the day, runs `orderNodes`, persists the new `order` field for pending/active nodes. The only write side-effect; called after `addNode`, `removeNode`, anchor changes, and skips.

Why this design: the LLM should never have to think about ordering. It hands over a set of nodes with soft constraints; this engine produces a stable, reproducible sequence.

### 6.2 timingEngine — leave-by, travel times, delay propagation

Owns "when do I need to leave?" Three functions, all event- or query-driven — no polling.

- `refreshTiming(tripId, nodeId, trigger)` — given a node that just became `active` or `done`, finds the next pending node in the same day, calls Google Maps Distance Matrix from the current node's coords to the next node's coords, computes `leaveTime = preferred − travelTime`, persists `leaveTime` + `travelTime` strings on the next node. Triggers are: status change, app reopen, significant location delta. Cached in-process for 10 minutes per `(origin, dest)` pair to cap Maps spend.
- `computeLeaveTime(tripId, { origin?, destination, arriveBy? })` — answers the conversational "what time should I leave the hotel for Universal Studios?" question. Unlike `refreshTiming` (which only times the *next node in sequence*), this resolves arbitrary endpoints: origin/destination can each be an existing node (loose title match), the hotel/airport anchor, or any free-text place geocoded via `placesService`. Origin defaults to the hotel when unnamed. Target arrival comes from `arriveBy`, or the matched destination node's `preferred` time, else it computes "leave now → arrive at". Returns a structured `LeaveTimeResult` (leave-by, travel time, arrive-by, route static map, or a `warning` for the degraded case) that the chat renders as a **timing card** — the card is the answer; the LLM is instructed not to restate it in prose ("structured UI only"). Read-only: it persists nothing. Exposed as the `computeLeaveTime` tool, which the system prompt routes all timing questions to.
- `propagateDelay(tripId, nodeId, delayMinutes)` — when the user is running late, walks every downstream pending node in ordered order, shifts both `leaveTime` and `time.preferred` by `delayMinutes`, returns an impacted-nodes report for the UI. Stops at the day boundary.

Maps calls are explicit, never speculative. The engine refuses to guess if either origin or destination lacks coords; it returns null and lets the UI render a placeholder.

Why this design: maps quotas are real money. By only firing on user-visible events, we get a predictable per-trip cost ceiling and no background battery drain on the client.

### 6.3 phaseEngine — phase detection, active day, sequence seeding

Owns "where in the trip is the user?" The dynamic bottom nav is just a render of this engine's output.

Computation per call:

```
daysUntilDeparture = startOfDay(trip.dates[0]) − today
daysUntilReturn    = startOfDay(trip.dates[1]) − today
tripLength         = trip.dates[1] − trip.dates[0]
```

Decision tree:

| Condition | Phase | Side effect |
|---|---|---|
| `daysUntilDeparture > 7` | `plan` | Surfaces the planning prompts that aren't satisfied yet (no flight, no hotel, etc.) |
| `0 < daysUntilDeparture ≤ 7` | `prep` | Idempotently seeds prep nodes on dayIndex `-1`: "Pack bags", "Documents check", "Confirm hotel". Each has a due date computed from days remaining. |
| `daysUntilDeparture == 0` | `travel` | Idempotently seeds the travel-day sequence on dayIndex 0 (V2 §5.2 — arrival is folded into travel): leave for airport → check-in → flight → immigration → baggage → exit → hotel check-in. |
| `daysUntilReturn == 0` | `departure` | Seeds the departure sequence on the last dayIndex: hotel checkout → leave for airport → check-in → return flight → arrive home. |
| In between | `day` | `activeDayIndex` = today's offset from start. No seeding. |
| Past return | `departure` | Fallback. |

Idempotency is by tag — the seeders skip insertion if any node on that day already carries the matching tag (`travel-day`, `departure`, `prep`). So `computePhase` is safe to call repeatedly (which the client does on every refresh).

Why this design: phase is not stored, it's *derived*. That keeps phase logic correct under date drift, server reboots, and trip-date edits, with no migration story.

### 6.4 whatNextEngine — the "what should I do next?" answer

Single source of truth for the home-screen card and the `computeWhatNext` tool.

Algorithm:

1. Pull today's nodes (`activeDayIndex` from `phaseEngine`).
2. `orderNodes` from `graphEngine`.
3. Filter to actionable: `pending | active`.
4. Drop expired: any node whose `time.window[1]` is more than 10 minutes in the past.
5. Score each remaining node, pick top.

Score formula:

```
+100 if status == 'active'
+ max(0, 60 − |preferred − now|)            // closer-in-time wins
+40 if now is inside window
else +max(0, 30 − minutesUntilWindowStart/2) // upcoming-soon bonus
+confidence * 20
```

Output:
- `now` (`WhatNextItem`) — the top-scored node, augmented with:
  - `asQuestion: true` when `confidence < 0.7` (renders as "does this still sound right?")
  - `rationale.summary` + `rationale.factors[]` — composed from timing, location, brief.essentials, booking warning, traveler context (kids + outdoor → bring water/snacks), food prefs
  - `activeReminders[]` — user reminders matched against this node via `remindersService.findActiveReminders`
- `next` — second-place node, plain `TripNode`.
- `later` — the rest, in order.
- `staticMapUrl` — optional, built via `placesService.getStaticMapUrl(currentLoc, nowNode.location.coords)` when both sides have coords.

Why this design: the home card and the chat tool can't disagree because they're the same call. Rationale is generated server-side so the chat answer and the card show the same factors.

### 6.5 adaptationEngine — "can't do this" + auto-skip

Handles plan drift without destroying the plan.

- `cantDo(tripId, nodeId, { reason, notes })`:
  - `running_late` → `propagateDelay` (default 15 min, override via `notes`). No skip.
  - `place_closed | not_interested | too_tired | something_else` → mark `skipped`, `reorderDay`, signal `suggestionsTriggered: true` so the UI can offer alternatives.
- `checkAutoSkip(tripId, dayIndex)` — walks pending nodes:
  - If past `windowEnd + 10 min` and `autoSkipPromptedAt` is unset → set the timestamp, return the id in `prompted[]` so the UI asks the user.
  - If past prompt + 10 min and still pending → auto-skip and reorder.

Two-stage skip is deliberate: the user gets one chance to say "still going". This is a real UX trade-off — too aggressive and you delete plans the user actually intended; too patient and stale nodes block the next "now".

### 6.6 recoveryEngine — anchor change ripple

Handles "I changed my hotel" / "we're flying out of a different airport" — context-level mutations that invalidate every dependent node.

`changeAnchor(tripId, { anchorType, newValue })`:

1. Geocode the new value via `placesService.getCoords` (best-effort).
2. Update the trip-level field (`trip.hotel` for hotel anchors).
3. Find every node with `anchor === anchorType`.
4. For each: rewrite `location` to the new place; **clear** `leaveTime` and `travelTime` via `TripStore.clearNodeFields` (Firestore: `FieldValue.delete`; memory: `delete obj[key]`). Stale timing must not survive a location change.
5. `reorderDay` for every affected day.
6. For days with an active node, fire `timingEngine.refreshTiming` to recompute leave-by from the new origin.

Why this design: without this engine, a hotel switch would silently leave you with twelve "leave by 5 PM" notifications computed against the old hotel's coords. The clear-then-recompute pattern guarantees the only timing data left is fresh.

### 6.7 suggestionService — LLM-backed gap filler

Not strictly deterministic, but lives in the same layer because it's called by the LLM and the UI alike.

`getSuggestions({ tripId, dayIndex, triggerType, userId })`:

1. Load today's nodes, suppressed-suggestion list, and merged preferences.
2. Detect gaps: 90+ minute windows between consecutive non-skipped nodes. Tag whether the gap straddles a meal window (breakfast 7–9, lunch 12–14, dinner 18–21).
3. Build a concierge prompt: destination, dates, traveler mix, "already planned: X", gap context, prefs ("Vegetarian only", "Interests: historical, food"), and `Do NOT suggest: [suppressed titles]`.
4. Call GPT-4o with `response_format: json_object`, temperature 0.7, request 5 suggestions.
5. Return top 5 with synthetic ids.

Suppression is durable per trip: `suppressSuggestion(tripId, suggestionId)` writes to the store; future calls exclude. v1 has no persistent suggestions feed (V2 §9.5) — suggestions surface only through the conversational flow or the home strip.

### 6.8 Supporting services (called by engines)

These aren't engines but they're load-bearing for the ones above.

- **briefService** — produces a 3–5 fact `DestinationBrief` per place (essentials, checklist, booking info, practical hours/dress code). 14-day TTL; called fire-and-forget from `contextService.enrichNode`. Surfaced in `whatNextEngine`'s rationale and on the activity card.
- **remindersService** — user reminders with four trigger types (`node | anchor | time | always`). `findActiveReminders(nowNode)` is the matcher used by `whatNextEngine`. `resolveReminderTarget(text)` converts free-text targets ("fort", "airport") into a node id or anchor type so the LLM can store reminders without knowing the structured shape upfront.
- **placesService** — single wrapper around the Places API (New). One `searchText` call returns id + coords + photo URL; cached in-process. Used by `recoveryEngine` (geocoding), `contextService` (destination + hotel + node photo enrichment), and `whatNextEngine` (static map URL).

### 6.9 Event bus & plan processors — async background work

A second engine layer runs *alongside* mutations, not during them. The orchestrator's tool calls finish synchronously and the user sees a response; in the background, plan-check processors react to whatever changed on the trip and update their slice of `planChecks`.

**Wire-up** ([server/src/events/tripEvents.ts](server/src/events/tripEvents.ts))

- `tripEvents` is a single Node `EventEmitter` exporting `emitTripUpdated` / `onTripUpdated`.
- `contextService.createTrip` emits with `before: {}` and a synthetic `changedFields` set covering every populated field, so processors evaluate against the initial state.
- `contextService.updateTrip` calls `diffTrip(before, after)` and emits only if `changedFields.size > 0`.
- `diffTrip` shallow-compares values; **excludes `updatedAt` and `planChecks`** — this is the loop-breaker that keeps a processor's own write-back from triggering another dispatch round.

**Dispatch** ([server/src/engines/planEngine.ts](server/src/engines/planEngine.ts))

- `initPlanEngine()` subscribes once at boot.
- Dispatch is **sequential** across processors (not parallel) — `planChecks` is a single array on the trip, so concurrent read-modify-writes would clobber each other.
- For each processor: skip unless `watches ∩ changedFields ≠ ∅`; load fresh trip; gate on `prereqsMet(trip)`; skip if the existing check is fresh and non-terminal (per-processor TTL, default 24 h; weather uses 7 d); flip the row to `processing`; `run`; write result as `ok | not-required | failed`. Thrown errors are captured into `check.error` and the row goes `failed` — no rethrow.

**Processor shape** (`PlanProcessor`):

| Field | Purpose |
|---|---|
| `kind` | Slot in `planChecks` (one per kind) |
| `watches: Array<keyof Trip>` | Trip fields whose change re-triggers the processor |
| `prereqsMet(trip)` | Hard gate — e.g. `flights` needs `flightOrigin + destination + dates` |
| `cacheTtlMs` | Freshness window for non-terminal results |
| `run(trip) → { status, summary?, details? }` | The actual work (LLM call, web search, etc.) |

**Registered processors** ([server/src/engines/processors/index.ts](server/src/engines/processors/index.ts)) — `flights`, `hotels`, `visa`, `weather`, `currency`, `food`, `insurance`, `prepChecklist`. `prepChecklist` is registered last so it can read fresh `visa` / `weather` summaries when it runs.

**Seeding** — `seedPlanChecks(tripId)` produces a `pending` row per kind at trip creation, so the UI renders the full plan-checks rail immediately, before any processor has finished.

Why this design: completeness signals (is there a flight? a visa? what's the weather?) are LLM- or network-bound and shouldn't sit on the user's response path. Event-driven dispatch with field-level watches gives every signal a deterministic trigger without polling, and the per-kind TTL caps spend without freezing stale answers in place. Excluding `planChecks` from `diffTrip` is what makes this safe to use through the same `updateTrip` path that everything else uses.

### 6.10 How they compose

A representative chat turn that adds an activity:

```
LLM tool call: addNode { title: "Lunch at Niros", dayIndex: 1, time: { preferred: "1 PM", window: ["12:30 PM", "2 PM"] }, location: { name: "Niros, Jaipur" } }
   │
   ├─→ contextService.addNode
   │      ├─ graphEngine.computeConfidence(node) → 0.95
   │      ├─ TripStore.addNode(node)
   │      └─ background: enrichNode → placesService.getPhotoUrl + briefService.generate → TripStore.updateNode(photoUrl, brief)
   │
   ├─→ graphEngine.reorderDay(tripId, 1)
   │      └─ TripStore.setNodeOrders([...])
   │
   └─→ tool result returned to LLM

Later in the same turn:
LLM tool call: computeWhatNext
   │
   └─→ whatNextEngine
          ├─ phaseEngine.computePhase → activeDayIndex
          ├─ TripStore.listNodes(dayIndex)
          ├─ graphEngine.orderNodes
          ├─ scoring + window filter
          ├─ remindersService.findActiveReminders(nowNode)
          ├─ placesService.getStaticMapUrl (if coords)
          └─ rationale assembly (timing + brief + traveler context + prefs)
```

The LLM never sees or reasons about the intermediate steps. It calls one tool, gets one shaped result, and replies.

---

## 7. Memory Subsystem

```txt
mutation or N messages or T minutes
        │
        ▼
   invalidation → isDirty=true, freshnessVersion++
        │
        ▼
   memoryScheduler (async, non-blocking)
        │
        ▼
   summaryService → trip summary + conversation summary
        │
        ▼
   TripStore.saveSummary
```

Triggers: 25 messages since last summary, 30-min staleness with new messages, any major mutation (flights, stays, destination, restructure, preference shift), or the user navigating away from the chat tab (settle signal — fires on unmount and `pagehide`, regenerates if any new messages exist). Failure mode: keep the previous summary, retry later — never block the user.

---

## 8. Storage Strategy

A single `TripStore` interface; two implementations:

- **InMemoryStore** — v1 default. Zero setup, resets on restart. Acceptable because v1 is single-user, single-process, iteration-focused.
- **FirestoreStore** — opt-in via `STORAGE=firestore`. Same interface, persistent.

Implication: no code outside `storage/` should know which is active. Auth, multi-user, real durability are explicitly out of v1 scope, so the interface stays narrow.

---

## 9. Client Architecture

- **Sidebar** — trip switcher; future multi-trip.
- **Bottom nav** — dynamic phase tabs generated from `phaseEngine` output, not hardcoded.
- **Phase views** — Plan, Prep, Travel, Day N, Departure, Chat. Day tabs auto-expand the active day.
- **Chat** — one thread, accessible as dedicated tab and overlay. Same state in both. Tool results normally render as a one-line status; tools that own a structured answer render a **card instead** via a small dispatch layer (`renderToolCard`) — e.g. `computeLeaveTime` → `TimingCard`. This is how "timing questions answer in a structured UI only" works: the card replaces both the status line and the assistant's prose.
- **Inline editing** — every structured surface is editable; edits go through the same tool surface the LLM uses.
- **Voice** — Web Speech API → editable transcript → send. Native SDKs deferred.

Zustand holds derived/UI state; the server snapshot remains the source of truth.

---

## 10. Key Architectural Decisions

| Decision                                       | Why it matters                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| LLM as driver, engines as executors            | Conversation can stay fluid; structure stays deterministic.        |
| Mutations only via tools                       | Auditable, replayable, testable; no silent drift.                  |
| Summaries are auxiliary, never authoritative   | We can always rebuild context from raw + structured state.         |
| Event-driven Maps, no polling                  | Cost ceiling, predictable behavior, no background battery drain.   |
| In-memory default, interface-bound persistence | Iteration speed now, durability later as a one-file swap.          |
| Phase-native UI, not CRUD                      | Matches user mental model: "where am I in the trip?"               |
| One question per turn (soft rule)              | Avoids interrogation feel without preventing rapid capture.        |

---

## 11. Failure & Edge Behavior

- **LLM call fails** — surface error, preserve user message, no partial mutation.
- **Tool call fails** — assistant sees the error, can retry or explain; no state change.
- **Summary regen fails** — keep previous summary, mark for retry; user unaffected.
- **In-memory restart** — trip lost (accepted v1 tradeoff). Firestore deployment removes this.
- **Maps unavailable** — timingEngine returns degraded estimate; node still progresses.
- **Plan processor throws** — the row is written as `failed` with `error` populated; user-facing flow is unaffected, and the processor re-runs on the next watched-field change (the TTL skip only applies to fresh non-terminal results).

---

## 12. Out of v1 Scope (Anchored)

Booking, push notifications, native voice, vector memory, multi-user, real auth, persistent suggestions feed, service workers, maps embeds, ML preference learning. Each is a clean extension point, not a retrofit, because of the layer boundaries above.

---

## 13. What This Architecture Optimizes For

1. **Iteration speed** — single process, in-memory, swap LLM/storage cheaply.
2. **LLM correctness** — small tool surface, structured snapshot in every prompt.
3. **User trust** — no silent mutations, every change traceable to a tool call.
4. **Future durability** — `TripStore` is the only persistence boundary; Firestore is a drop-in.

## 14. What It Explicitly Does Not Optimize For

Horizontal scale, multi-tenant isolation, offline-first, conflict-free collaborative editing. These would require rethinking the orchestrator and store, not extending them.
