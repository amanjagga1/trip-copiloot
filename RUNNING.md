# Running Locally

## TL;DR — see the UI right now (no setup needed)

Demo mode is on by default. The frontend ships with pre-filled trip data so you can see every capability without setting up Firebase / OpenAI / Google Maps.

```bash
cd /Users/amanjagga/trip-engine/client
npm run dev
```

Open http://localhost:5173 — you'll see the Jaipur demo trip with:
- A NOW card mid-trip ("Lunch at Niros") with rationale, photo, mini-map, an active reminder
- 3 suggestions in the strip
- Timeline view with done/active/pending nodes
- Trips list, Profile with reminders + preferences
- Voice modal with example phrases

Tap the green mic button (bottom centre) → speak (or just see the modal animation).
Tap any activity → see the activity detail sheet with photo, "good to know", booking info, and actions.
Tap "Can't do this" → see the modal with reasons + alternatives.

---

## Mode 1 — Frontend only (demo mode, no backend)

Use this when you just want to look at the UI / pitch it / record a demo.

```bash
cd /Users/amanjagga/trip-engine/client
npm run dev
```

Everything works against in-memory mock data. No API keys required. Voice will hit the Web Speech API in your browser; the parser is mocked too.

To exit demo mode: Profile screen → "Exit demo mode (connect to real backend)".

---

## Mode 2 — Full stack (backend + frontend)

Use this when you want to test real intent parsing, real Maps timings, real LLM suggestions.

### 1. Set up backend env

```bash
cd /Users/amanjagga/trip-engine/server
cp .env.example .env
```

Fill in `.env`:

| Var | Where to get it |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase Console → Project Settings → Service Accounts → Generate new private key. Paste the entire JSON on one line. |
| `OPENAI_API_KEY` | platform.openai.com → API keys |
| `GOOGLE_MAPS_API_KEY` | console.cloud.google.com → APIs & Services → Credentials. Enable: Distance Matrix, Places, Static Maps |
| `PORT` | `3001` (default) |
| `CLIENT_URL` | `http://localhost:5173` (default) |

### 2. Set up Firestore

In Firebase Console:
1. Create a new project (or use existing)
2. Enable Firestore Database (start in production mode)
3. Deploy the security rules from `firestore.rules` — or temporarily relax them for dev:

```javascript
// dev-only: allow all reads/writes, lock down before deploy
match /{document=**} {
  allow read, write: if true;
}
```

### 3. Run both servers

From the project root:

```bash
cd /Users/amanjagga/trip-engine
npm run dev
```

This starts:
- Server on http://localhost:3001
- Client on http://localhost:5173 (proxies `/api` to 3001)

### 4. Switch off demo mode

Open http://localhost:5173 → Profile → "Exit demo mode". The client will start hitting the real backend.

### 5. Seed a real trip

The client doesn't have a "Create trip" form yet — for now, seed via curl:

```bash
curl -X POST http://localhost:3001/api/trips \
  -H 'Content-Type: application/json' \
  -d '{
    "destination": "Jaipur, India",
    "dates": ["2026-05-08", "2026-05-12"],
    "travelers": { "adults": 2, "children": [{"age": 4, "label": "toddler"}] },
    "userId": "test-user"
  }'
```

Returns a trip ID. Then add a node:

```bash
curl -X POST http://localhost:3001/api/trips/<TRIP_ID>/nodes \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "Lunch at Niros",
    "type": "activity",
    "dayIndex": 0,
    "location": { "name": "Niros, MI Road, Jaipur" },
    "time": { "preferred": "2:00 PM", "window": ["1:00 PM", "3:00 PM"] }
  }'
```

The server will fire-and-forget enrich the node (photo + brief). Wait ~5 sec then fetch:

```bash
curl http://localhost:3001/api/trips/<TRIP_ID>/whats-next | jq
```

You'll see the rationale, brief, photo URL, and (if you provided lat/lng) a static map URL.

### 6. Test voice intents

Either tap the mic in the UI, or curl directly:

```bash
curl -X POST http://localhost:3001/api/trips/<TRIP_ID>/input \
  -H 'Content-Type: application/json' \
  -d '{ "text": "Add dinner at 8 PM at Taj Jaipur tomorrow" }'

curl -X POST http://localhost:3001/api/trips/<TRIP_ID>/input \
  -H 'Content-Type: application/json' \
  -d '{ "text": "I changed the hotel to Hotel Ramada" }'

curl -X POST http://localhost:3001/api/trips/<TRIP_ID>/input \
  -H 'Content-Type: application/json' \
  -d '{ "text": "Remind me to carry passport at the airport" }'
```

---

## Mode 3 — Backend without Firestore (fastest backend test)

If you don't want to set up Firebase but want to test the engine logic, you can stub the Firebase calls. (Not implemented yet — let me know if useful.)

---

## Troubleshooting

**Vite dev server says "Cannot find module '@trip-engine/shared'"**
Run `npm install` from the project root, not from `client/` or `server/`. Workspaces resolve from root.

**Voice doesn't work**
Web Speech API requires HTTPS or localhost. Chrome works best — Safari has known issues, Firefox doesn't support it.

**"Microphone permission denied"**
Browser address bar → site settings → enable microphone for localhost.

**Server says "FIREBASE_SERVICE_ACCOUNT_JSON env var is required"**
You're trying to run the server without Firebase configured. Either fill in `.env` or stay in demo mode (frontend only).

**OpenAI returns 401**
Your API key in `.env` is missing or invalid. Check `process.env.OPENAI_API_KEY` is loaded.

**Google Maps "REQUEST_DENIED"**
Maps API key needs these APIs enabled in Google Cloud Console: Distance Matrix, Places, Static Maps. Plus billing enabled on the project (free tier covers light use).

---

## What you'll see in the demo

Open http://localhost:5173 with `npm run dev` running:

1. **Home screen**: "Day 2 · Today" header, NOW card "Head to Niros for lunch — 15 min away", LEAVE BY 1:30 PM, mini route map, "Why this" toggle revealing rationale factors + reminders + checklist + booking info
2. **Tap "Why this"**: see "15 mins away in current traffic", "Pure vegetarian", "Don't forget the kid's water bottle" reminder, etc.
3. **Tap "Can't do this"**: bottom sheet with 5 reasons + 2 alternative actions
4. **Tap mic (bottom)**: voice modal opens with listening animation + 3 example phrases
5. **Bottom nav → Timeline**: today's day with 5 activities (2 done, 1 active pulsing, 2 pending), photos, status dots
6. **Tap any activity**: detail sheet with hero photo, time window, tags, "Good to know" essentials, "What to bring" checklist, booking info, full action menu
7. **Bottom nav → Trips**: 2 trip cards with phase badges
8. **Bottom nav → Profile**: preferences, reminders list (3 reminders with different trigger types), demo mode toggle

This covers every capability except: pre-trip readiness (would show if today < trip start), arrival sequence (would show on landing day), navigation/transit card (would show after Start Navigation tap — TODO), delay propagation card (would show after "Running late" — TODO).
