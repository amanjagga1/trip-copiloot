import OpenAI from 'openai';
import type { DestinationBrief, TripNode, MergedPreferences } from '@trip-engine/shared';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const BRIEF_SYSTEM_PROMPT = `You are a concise travel briefing engine.
Given a place a traveler is going to, return JSON with the most useful 3–5 facts a traveler needs to know.
Schema:
{
  "essentials": string[],     // top 3-5 must-know facts ("Closes 6 PM", "Modest dress required", "Cash only")
  "checklist": string[] | null,  // what to bring/wear ("water bottle", "ID")
  "bookingInfo": string | null,  // "Book online — sells out by 10 AM" or null if not needed
  "practical": {
    "hours": string | null,
    "dressCode": string | null,
    "accessibility": string | null,
    "averageDuration": string | null
  }
}

Rules:
- Be specific. Bad: "Plan ahead". Good: "Tickets sell out by noon — book online."
- 3–5 essentials max. Cut anything generic.
- Tailor to the traveler context provided (children, food preferences, etc.).
- If unknown, omit the field rather than guessing.`;

interface BriefRequest {
  node: TripNode;
  destination: string;       // city/country (for context)
  preferences?: MergedPreferences;
  hasChildren?: boolean;
}

const BRIEF_TTL_DAYS = 14;

export function isBriefStale(brief?: DestinationBrief): boolean {
  if (!brief) return true;
  const age = Date.now() - new Date(brief.generatedAt).getTime();
  return age > BRIEF_TTL_DAYS * 24 * 60 * 60 * 1000;
}

export async function generateBrief(req: BriefRequest): Promise<DestinationBrief> {
  const prefsText = buildPrefsText(req.preferences, req.hasChildren);

  const userPrompt = `Place: ${req.node.title}${req.node.location?.name ? ` (${req.node.location.name})` : ''}
City/Region: ${req.destination}
Activity type: ${req.node.type}${req.node.tags ? ` (${req.node.tags.join(', ')})` : ''}
Traveler context: ${prefsText || 'general traveler'}

Generate the brief.`;

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o',
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: BRIEF_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
  });

  let parsed: Partial<DestinationBrief> = {};
  try {
    parsed = JSON.parse(completion.choices[0].message.content ?? '{}');
  } catch {
    parsed = { essentials: [] };
  }

  return {
    essentials: parsed.essentials ?? [],
    checklist: parsed.checklist ?? undefined,
    bookingInfo: parsed.bookingInfo ?? undefined,
    practical: parsed.practical ?? undefined,
    generatedAt: new Date().toISOString(),
  };
}

function buildPrefsText(prefs?: MergedPreferences, hasChildren?: boolean): string {
  const parts: string[] = [];
  if (hasChildren) parts.push('traveling with children');
  if (prefs?.food?.veg) parts.push('vegetarian');
  if (prefs?.interests?.length) parts.push(`interests: ${prefs.interests.join(', ')}`);
  return parts.join('; ');
}
