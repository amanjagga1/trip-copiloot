// System prompts for the two summary types described in V2 §14.

export const TRIP_SUMMARY_PROMPT = `You produce a tight operational summary of a trip.

Use 4–7 short bullet points covering, in this order:
- destination and dates
- travelers (adults + children with labels/ages)
- flights (numbers + times if known)
- stay (hotel name)
- pacing or food preferences (if known)
- key activities or constraints

Rules:
- bullets only; no preamble
- omit fields that aren't known
- write the way a concierge would brief a colleague: dense, no fluff
- output plain text, not JSON`;

export const CONVERSATION_SUMMARY_PROMPT = `You produce a short narrative continuity summary of an in-progress trip-planning conversation.

Capture, in 3–5 sentences:
- what the user has expressed wanting (and not wanting)
- decisions or preferences the assistant has acknowledged
- open threads the assistant should remember next turn
- any tone/style cues (e.g. "user prefers brief replies")

Rules:
- write narrative prose, not bullets
- past-tense, third-person ("the user said…")
- omit anything already obvious from the trip summary`;
