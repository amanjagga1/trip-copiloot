import OpenAI from 'openai';
import type { Suggestion, TripNode } from '@trip-engine/shared';
import { getTrip, getNodesForDay, getPreferences } from './contextService.js';
import { getStore } from '../storage/index.js';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const MAX_SUGGESTIONS = 5;
const GAP_THRESHOLD_MINS = 90;

interface SuggestionRequest {
  tripId: string;
  dayIndex: number;
  triggerType: 'gap' | 'manual';
  userId?: string;
}

export async function getSuggestions(req: SuggestionRequest): Promise<Suggestion[]> {
  const trip = await getTrip(req.tripId);
  if (!trip) throw new Error('Trip not found');

  const [nodes, suppressed] = await Promise.all([
    getNodesForDay(req.tripId, req.dayIndex),
    getSuppressedTitles(req.tripId),
  ]);

  const prefs = req.userId
    ? await getPreferences(req.tripId, req.userId)
    : {};

  const gaps = detectGaps(nodes);
  const gapContext = gaps.length > 0
    ? `There are free gaps: ${gaps.map(g => `${g.startTime}–${g.endTime} (${g.durationMins} min)`).join(', ')}.`
    : 'The day has some flexibility.';

  const existingActivities = nodes
    .filter(n => n.status !== 'skipped')
    .map(n => n.title)
    .join(', ');

  const prefsText = buildPrefsText(prefs);
  const suppText = suppressed.length > 0 ? `Do NOT suggest: ${suppressed.join(', ')}.` : '';

  const prompt = `You are a travel concierge for ${trip.destination}.
Trip: ${trip.dates[0]} to ${trip.dates[1]}.
Travelers: ${trip.travelers.adults} adults, ${trip.travelers.children.length} children.
Already planned today: ${existingActivities || 'nothing yet'}.
${gapContext}
${prefsText}
${suppText}

Suggest exactly ${MAX_SUGGESTIONS} activities. Respond with a JSON array:
[{
  "title": string,
  "tags": string[],
  "reason": string,   // 1 sentence, why it matches context/preferences
  "location": string, // neighbourhood or place name
  "estimatedDuration": number // minutes
}]

Rules:
- Keep suggestions diverse (mix of culture, food, nature, etc.)
- Prefer activities that fit within the available gaps
- Always explain the reason in terms of the traveler's profile
- No duplicates with existing planned activities`;

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o',
    response_format: { type: 'json_object' },
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.7,
  });

  let raw: Suggestion[] = [];
  try {
    const parsed = JSON.parse(completion.choices[0].message.content ?? '[]');
    raw = Array.isArray(parsed) ? parsed : parsed.suggestions ?? [];
  } catch {
    return [];
  }

  return raw.slice(0, MAX_SUGGESTIONS).map(s => ({
    ...s,
    id: `sug_${Math.random().toString(36).slice(2, 9)}`,
  }));
}

export async function suppressSuggestion(tripId: string, suggestionId: string): Promise<void> {
  await getStore().suppressSuggestion(tripId, suggestionId);
}

async function getSuppressedTitles(tripId: string): Promise<string[]> {
  return getStore().listSuppressedSuggestions(tripId);
}

interface Gap {
  startTime: string;
  endTime: string;
  durationMins: number;
  isMealWindow: boolean;
}

export function detectGaps(nodes: TripNode[]): Gap[] {
  const active = nodes
    .filter(n => n.status !== 'skipped' && n.time?.preferred)
    .sort((a, b) => parseTimeToMins(a.time!.preferred) - parseTimeToMins(b.time!.preferred));

  const gaps: Gap[] = [];

  for (let i = 0; i < active.length - 1; i++) {
    const current = active[i];
    const next = active[i + 1];

    const endOfCurrent = parseTimeToMins(current.time?.window?.[1] ?? current.time!.preferred);
    const startOfNext = parseTimeToMins(next.time?.window?.[0] ?? next.time!.preferred);

    const gapMins = startOfNext - endOfCurrent;

    if (gapMins >= GAP_THRESHOLD_MINS) {
      const isMealWindow = isMealTime(endOfCurrent) || isMealTime(startOfNext);
      gaps.push({
        startTime: formatMins(endOfCurrent),
        endTime: formatMins(startOfNext),
        durationMins: gapMins,
        isMealWindow,
      });
    }
  }

  return gaps;
}

function parseTimeToMins(timeStr: string): number {
  if (!timeStr) return -1;
  const match = timeStr.match(/(\d+)(?::(\d+))?\s*(AM|PM)?/i);
  if (!match) return -1;
  let h = parseInt(match[1]);
  const m = parseInt(match[2] ?? '0');
  const p = match[3]?.toUpperCase();
  if (p === 'PM' && h !== 12) h += 12;
  if (p === 'AM' && h === 12) h = 0;
  return h * 60 + m;
}

function formatMins(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h;
  return `${displayH}:${m.toString().padStart(2, '0')} ${period}`;
}

function isMealTime(mins: number): boolean {
  // Breakfast: 7-9, Lunch: 12-14, Dinner: 18-21
  return (mins >= 420 && mins <= 540) ||
    (mins >= 720 && mins <= 840) ||
    (mins >= 1080 && mins <= 1260);
}

function buildPrefsText(prefs: Partial<{ food?: { veg?: boolean }; interests?: string[] }>): string {
  const parts: string[] = [];
  if (prefs.food?.veg) parts.push('Vegetarian food only.');
  if (prefs.interests?.length) parts.push(`Interests: ${prefs.interests.join(', ')}.`);
  return parts.join(' ');
}
