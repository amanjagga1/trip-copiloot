# Trip Engine — Final Product & Architecture Spec (v2)

*Last updated: 2026-05-07*

---

# 1. Product Premise

Trip Engine is a conversational, AI-native trip execution system.

The product continuously answers:

> “What should I do next?”

The assistant:

* collects trip information conversationally,
* continuously builds structured trip state,
* adapts plans in real time,
* drives the user toward trip completeness,
* surfaces phase-aware execution views.

The system is not:

* a static itinerary builder,
* a booking platform,
* a chatbot wrapper.

It is:

> a real-time trip execution workspace powered by an LLM orchestration layer and deterministic travel engines.

---

# 2. Core Architectural Philosophy

## 2.1 LLM as Driver

The LLM owns:

* conversation flow,
* completion judgement,
* prioritization,
* conversational steering,
* deciding what to ask next.

Deterministic engines remain responsible for:

* timing,
* ordering,
* graph execution,
* phase detection,
* structured mutations.

Architecture:

```txt
                ┌──────────────────────┐
                │        LLM           │
                │  planner + driver    │
                └─────────┬────────────┘
                          │ tool calls
        ┌─────────────────┼─────────────────┐
        │                 │                 │
 graphEngine       timingEngine      phaseEngine
        │                 │                 │
        └─────────────── TripStore ─────────┘
                          │
                    Structured UI
```

---

# 3. UX Philosophy

## 3.1 Journey-first, not CRUD-first

The UI is organized around:

* trip progression,
* execution state,
* current phase,
* active day.

NOT around:

* data categories,
* forms,
* CRUD pages.

---

# 4. Navigation Architecture

## 4.1 Sidebar = Trip Switching

Desktop layout:

```txt
┌──────── Sidebar ────────┬──────────────── Main ───────────────┐
│ Trips                   │                                    │
│                         │         Current phase view          │
│ + New Trip              │                                    │
│                         │                                    │
│ Jaipur                  │                                    │
│ Thailand                │                                    │
│ Bali                    │                                    │
│                         │                                    │
├─────────────────────────┴────────────────────────────────────┤
│ Plan · Prep · Travel · Day1 · Day2 · Departure · Chat        │
└──────────────────────────────────────────────────────────────┘
```

Sidebar responsibilities:

* switch trips,
* create trip,
* future multi-trip support.

---

## 4.2 Bottom Navigation = Phases & Sub-phases

The current trip exposes dynamic execution tabs.

Example:

```txt
Plan | Prep | Travel | Day 1 | Day 2 | Day 3 | Departure | Chat
```

These tabs are generated dynamically from:

* phaseEngine,
* trip duration,
* current execution state.

---

# 5. Phase Model

## 5.1 Final Phase Structure

| Phase     | Purpose                                               |
| --------- | ----------------------------------------------------- |
| Plan      | Collect trip basics, flights, stays, rough structure  |
| Prep      | Readiness tasks, packing, checklists                  |
| Travel    | Airport, flight, arrival, transit, check-in           |
| Day N     | Active in-trip execution                              |
| Departure | Checkout, airport return, return flight, home arrival |
| Chat      | Persistent conversational workspace                   |

---

## 5.2 Important Simplifications

### Arrival merged into Travel

Arrival is not a standalone phase.

Travel includes:

* leave for airport,
* airport,
* flight,
* landing,
* immigration,
* baggage,
* transit,
* hotel arrival.

---

## 5.3 Dynamic Day Tabs

Example:

```txt
Day 1 | Day 2 | Day 3
```

The active day:

* auto-detected,
* or user-switchable.

Only the active day is expanded by default.

---

# 6. Chat Philosophy

## 6.1 Assistant Always Available

Chat exists as:

* dedicated Chat tab,
* popup overlay from any phase.

Both share:

* one thread,
* one conversation state,
* one memory context.

---

## 6.2 Voice Input

v1 implementation:

* Web Speech API only.

Flow:

```txt
Voice → transcript → editable input → send
```

Native SDK fallback deferred.

---

## 6.3 Streaming

Assistant replies stream token-by-token.

Tool calls render inline.

Example:

```txt
Updating flight...
Computing timing...
```

State commits after successful completion.

---

# 7. Conversational Completion Model

## 7.1 Core Principle

After every user turn:

1. Apply authorized mutations
2. Evaluate completeness
3. Decide next most useful question
4. Continue advancing trip state

---

## 7.2 Updated Question Rule

Previous rule:

```txt
One question per turn
```

Final rule:

```txt
Ask 2–3 questions per turn,
calibrated to weight.
Never more than 3.
```

How to calibrate:

* light/quick questions ("veg?", "morning or evening?") — bundle 2–3
* one heavy/decision-laden question — ask alone ("which city should we base out of?")
* user signals overload — drop to one

This allows:

* batching for fast capture,
* respect for cognitive load,
* high-information dumps still absorbed in one go.

---

## 7.3 Completion Ownership

The LLM owns:

* determining completeness,
* deciding what is “good enough”,
* steering progression.

No hard schema gating in v1.

---

# 8. Structured State Philosophy

## 8.1 Continuous Background Structuring

The system continuously builds structured trip state during conversation.

The user should never need to:

* generate summaries,
* manually organize data,
* explicitly sync chat into itinerary.

Conversation itself is the input system.

---

## 8.2 Inline Editing

All structured surfaces remain editable.

Edits:

* immediately update TripStore,
* become available to the LLM,
* participate in orchestration.

---

# 9. Backend Systems

## 9.1 Engines

### graphEngine

Responsible for:

* node ordering,
* soft dependencies,
* conflict resolution,
* graph adaptation.

---

### timingEngine

Responsible for:

* leave-by calculations,
* travel times,
* event-driven maps calls.

Maps requests occur:

* on node activation,
* on node completion,
* on app reopen,
* on significant location changes.

No continuous polling.

---

### phaseEngine

Responsible for:

* current phase,
* active day,
* prep task generation,
* transition logic.

---

### whatNextEngine

Responsible for:

* determining current active node,
* execution prioritization,
* next-step sequencing.

---

### suggestionService

LLM-backed recommendation system.

Used only through conversational flow in v1.

No persistent suggestions feed.

---

# 10. Storage Architecture

## 10.1 TripStore Interface

```ts
interface TripStore {
  getTrip(id),
  saveTrip(trip),
  listTripsForUser(userId),

  getNodes(tripId),
  addNode(...),
  updateNode(...),
  removeNode(...),

  getConversation(tripId),
  appendMessage(tripId, msg),

  getPreferences(tripId, userId),
  savePreferences(...)
}
```

---

## 10.2 Storage Implementations

### InMemoryStore

Default for v1.

Characteristics:

* zero setup,
* resets on restart,
* fast iteration.

---

### FirestoreStore

Optional implementation.

Enabled via:

```txt
STORAGE=firestore
```

---

# 11. Orchestrator Architecture

## 11.1 Chat Endpoint

```txt
POST /api/chat
```

Streaming response format:

```ts
{ type: 'tool', name, args }
{ type: 'tool_result', name, result }
{ type: 'token', delta }
{ type: 'done', stateChanges }
```

---

## 11.2 Orchestration Loop

Flow:

1. Load trip snapshot
2. Load memory summaries
3. Load recent conversation
4. Call LLM
5. Execute tools
6. Feed tool results back
7. Stream assistant response
8. Persist mutations
9. Trigger async summary regeneration

---

# 12. Tool Layer

## 12.1 Tools Exposed to LLM

```txt
createTrip
updateTrip
addNode
updateNode
removeNode
computeTiming
computePhase
computeWhatNext
listSuggestions
addReminder
getPreferences
updatePreferences
```

Rules:

* mutations ONLY through tools,
* no silent state changes,
* destructive actions require confirmation.

---

# 13. Memory Architecture

## 13.1 Three Memory Layers

| Layer                 | Purpose                     | Source of truth |
| --------------------- | --------------------------- | --------------- |
| Raw conversation      | Full recoverable history    | YES             |
| Structured trip state | Operational execution state | YES             |
| Generated summaries   | Context compression         | NO              |

Summaries are auxiliary only.

---

## 13.2 Raw Conversation

```ts
interface Message {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  ts: string;
}
```

Never deleted in v1.

---

## 13.3 Structured Trip State

Operational truth.

Contains:

* flights,
* stays,
* phases,
* preferences,
* execution graph,
* timing.

---

## 13.4 Generated Memory Summaries

```ts
interface TripMemory {
  tripSummary: string;
  conversationSummary: string;

  generatedAt: string;

  freshnessVersion: number;
}
```

Purpose:

* context compression,
* orchestration grounding,
* continuity.

---

# 14. Summary Types

## 14.1 Trip Summary

Operational summary.

Example:

```txt
Trip to Jaipur May 8–12.
2 adults and 1 child.
Outbound flight AI302 confirmed.
Stay at Taj Jaipur.
Relaxed pacing preferred.
```

---

## 14.2 Conversation Summary

Narrative continuity summary.

Example:

```txt
User rejected early-morning plans.
Assistant suggested lighter pacing due to child.
```

---

# 15. Automatic Summary Regeneration

## 15.1 Regeneration Triggers

### Trigger A — Message Threshold

```ts
SUMMARY_MESSAGE_THRESHOLD = 25
```

Regenerate when:

```ts
messagesSinceLastSummary >= 25
```

---

### Trigger B — Time Threshold

```ts
SUMMARY_TIME_THRESHOLD = 30 minutes
```

Regenerate when:

```ts
lastSummaryAge > 30 minutes
&&
newMessagesExist
```

---

### Trigger C — Major State Mutation

Immediate regeneration when:

* flights change,
* stays change,
* destination changes,
* major itinerary restructuring occurs,
* preferences materially change.

---

# 16. Prompt Composition

Recommended prompt structure:

```txt
SYSTEM PROMPT

+ Trip summary
+ Conversation summary
+ Structured trip snapshot
+ Recent raw messages
+ Available tools
```

Recommended:

```ts
RECENT_MESSAGE_COUNT = 20
```

---

# 17. Memory Freshness & Invalidation

## 17.1 Dirty Flag

```ts
memory.isDirty = true
```

Set whenever:

* major mutations occur,
* many new messages arrive.

---

## 17.2 Freshness Version

```ts
freshnessVersion: number
```

Incremented after:

* major mutations,
* successful regeneration.

---

# 18. Async Summary Generation

Summary regeneration should never block the user.

Flow:

```txt
message
→ tool calls
→ assistant response
→ stream completion
→ async memory regeneration
```

If regeneration fails:

* continue using previous summaries,
* retry later.

---

# 19. Context Priority Order

When context becomes constrained:

Priority order:

1. Structured trip snapshot
2. Recent raw messages
3. Trip summary
4. Conversation summary
5. Older raw history

Structured state always wins.

---

# 20. Auto-Adaptation Rules

## Auto-skip

Trigger:

* time passed,
* user moved forward.

Action:

* skip node,
* recompute next actions.

---

## Auto-reorder

Trigger:

* new input,
* location change,
* graph mutation.

Action:

* recompute optimal ordering.

---

## Auto-collapse

Trigger:

* long-window prep tasks.

Action:

* hide until near deadline.

---

# 21. v1 Scope

## Included

* conversational trip planning,
* phase-native execution UI,
* streaming chat,
* voice input,
* dynamic day execution,
* LLM orchestration,
* deterministic engines,
* inline editing,
* rolling memory summaries.

---

## Explicitly Out of Scope

* booking,
* push notifications,
* native voice SDK fallback,
* vector memory,
* multi-user collaboration,
* real auth,
* persistent suggestions feed,
* service workers,
* maps embeds,
* ML preference learning.

---

# 22. Recommended Tech Stack

## Frontend

* React
* Tailwind
* Zustand
* Vercel AI SDK UI

---

## Backend

* Node.js
* Express or Hono
* streaming orchestration endpoint

---

## AI

* OpenAI or Claude
* tool calling
* streaming responses

---

## Storage

* InMemoryStore (default)
* FirestoreStore (optional)

---

# 23. Suggested Server Structure

```txt
server/
  src/
    engines/
      graphEngine/
      timingEngine/
      phaseEngine/
      whatNextEngine/

    memory/
      summaryService.ts
      memoryComposer.ts
      summaryPrompts.ts
      invalidation.ts
      memoryScheduler.ts

    orchestrator/
      chatController.ts
      toolRegistry.ts
      promptBuilder.ts

    storage/
      TripStore.ts
      InMemoryStore.ts
      FirestoreStore.ts
```

---

# 24. Suggested Client Structure

```txt
client/
  src/
    sidebar/
    phases/
    chat/
    itinerary/
    voice/
    stores/
    hooks/
```

---

# 25. Final Product Definition

Trip Engine is:

> a conversational trip execution operating system.

The assistant:

* continuously understands the trip,
* structures information automatically,
* adapts execution in real time,
* proactively drives completion,
* surfaces the current phase of the journey.

The UI becomes:

* thinner,
* contextual,
* execution-focused.

The orchestration layer becomes:

* intelligent,
* persistent,
* memory-aware,
* adaptive.
