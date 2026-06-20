# Build Status

## ✅ Backend — feature complete (with 10x additions folded in)

### Core engines
- `graphEngine.ts` — soft-ordering (`softBefore`), confidence scoring, conflict detection, status transitions, `reorderDay`
- `whatNextEngine.ts` — scoring, `now`/`next`/`later`, **rationale generation**, **active reminder matching**, **static map URL**
- `timingEngine.ts` — Google Maps Distance Matrix, event-driven triggers, 10-min cache, `propagateDelay`
- `phaseEngine.ts` — 5-phase detection, auto prep nodes, arrival sequence
- `adaptationEngine.ts` — `cantDo` handler, auto-skip with grace period
- **`recoveryEngine.ts` (NEW)** — `changeAnchor` ripples through all anchored nodes, clears stale timing, re-runs ordering

### Services
- `contextService.ts` — Trip + Node CRUD, preferences merging, **fire-and-forget node enrichment** (photo + brief)
- `inputService.ts` — GPT-4o intent parser. Intents: `add_event`, `add_logistics`, `replace_node`, `skip_node`, `query`, **`change_anchor`**, **`add_reminder`**
- `suggestionService.ts` — GPT-4o suggestions, gap detection, suppression
- **`briefService.ts` (NEW)** — LLM-generated 3–5 must-know facts per destination, 14-day TTL
- **`placesService.ts` (NEW)** — Places photo URLs, geocoding, Static Maps URL builder, in-memory caches
- **`remindersService.ts` (NEW)** — CRUD + `findActiveReminders` (matches by node/anchor/time) + `resolveReminderTarget` ("fort" → node id, "airport" → anchor)

### API
- `/api/trips` — create/list/get/update, graph, preferences
- `/api/trips/:id/nodes` — CRUD + status transitions + auto-skip-check
- `/api/trips/:id/input` — voice/text → mutation
- `/api/trips/:id/suggestions` — get + suppress
- `/api/trips/:id/whats-next` — core home screen endpoint
- `/api/trips/:id/phase` — current phase + prompts
- `/api/trips/:id/timing/refresh` + `/propagate-delay`
- `/api/trips/:id/nodes/:nodeId/cant-do`
- **`/api/trips/:id/reminders` (NEW)** — CRUD
- **`/api/trips/:id/recovery/anchor-change` (NEW)** — context-level ripple

### Bug fixes shipped
- Removed duplicate imports in `timingEngine.ts`
- Removed bogus `crypto`/`v4` import in `suggestionService.ts`
- Added `leaveTime`/`travelTime` to `UpdateNodeRequest`, removed `as any` casts
- Replaced broken `computeDayIndex(start, timeStr)` with `computeDayIndex(start, dayOffset)` — added `dayOffset` to LLM-extracted entities
- Cleaned up unused imports across engines
- Replaced `ReturnType<typeof Object.create>` with proper `Trip` type
- `recoveryEngine` uses `FieldValue.delete()` to actually clear stale Firestore fields

---

## 🚧 Frontend — partially built

**Done:**
- Vite + React + TypeScript scaffold
- PWA manifest + service worker config
- API client (`services/api.ts`) — all endpoints typed
- Zustand store (`store/tripStore.ts`)
- `useVoice` hook (Web Speech API)
- App shell + bottom nav
- Home screen scaffold (started)

**Remaining:**
- Home screen (NOW card with rationale, static map, photo, reminders strip)
- Voice modal (full-screen "Listening…" with waveform + transcript)
- Confirmation modal ("Here's what I understood")
- Activity detail sheet (full info + actions: Replace / Change time / Skip / Mark done)
- Timeline screen (day picker + activity list with photos + status dots)
- Suggestions sheet (cards with photo + tags + Add/Not interested)
- Can't Do modal (reason picker)
- Pre-trip readiness screen
- Arrival sequence screen
- Navigation/transit card (live ETA, leave time, traffic)
- Delay notification card
- Trips list screen
- Profile / preferences screen
- Reminders manager screen (list + add)

---

## ⏭ After frontend

- **Phase 11 polish** — push notifications via Firebase Cloud Messaging, install prompt, offline cache strategy

---

## 📁 Key files

| File | Purpose |
|---|---|
| [shared/types/index.ts](trip-engine/shared/types/index.ts) | All TypeScript types (single source of truth) |
| [server/src/engines/whatNextEngine.ts](trip-engine/server/src/engines/whatNextEngine.ts) | Core "what's next" + rationale |
| [server/src/engines/recoveryEngine.ts](trip-engine/server/src/engines/recoveryEngine.ts) | Anchor change ripple |
| [server/src/services/contextService.ts](trip-engine/server/src/services/contextService.ts) | CRUD + node enrichment |
| [server/src/services/inputService.ts](trip-engine/server/src/services/inputService.ts) | Voice → intent → mutation |
| [server/src/services/briefService.ts](trip-engine/server/src/services/briefService.ts) | LLM destination briefs |
| [server/src/services/remindersService.ts](trip-engine/server/src/services/remindersService.ts) | User reminders |
| [server/src/services/placesService.ts](trip-engine/server/src/services/placesService.ts) | Photos, geocoding, static maps |
| [server/src/index.ts](trip-engine/server/src/index.ts) | Express server entry |
| [trip-execution-engine-spec.md](trip-execution-engine-spec.md) | Updated product spec |
| [.claude/plans/cozy-wiggling-badger.md](.claude/plans/cozy-wiggling-badger.md) | Build plan |
