import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { addNode } from '../../services/contextService.js';
import { llmJson } from './llm.js';

type Category =
  | 'documents'
  | 'medicines'
  | 'electronics'
  | 'clothing'
  | 'money'
  | 'connectivity';

interface PrepItem {
  text: string;            // short imperative title — "Pack travel adapter (Type C/F)"
  reason?: string;         // 1-line why
  priority: 'must' | 'recommended';
}

interface PrepResult {
  documents: PrepItem[];
  medicines: PrepItem[];
  electronics: PrepItem[];
  clothing: PrepItem[];
  money: PrepItem[];
  connectivity: PrepItem[];
}

const CATEGORIES: Category[] = [
  'documents',
  'medicines',
  'electronics',
  'clothing',
  'money',
  'connectivity',
];

const SYSTEM = `You are a travel-prep assistant. Generate a prep checklist tailored to the trip.

Schema:
{
  "documents":     [{ "text": string, "reason": string | null, "priority": "must" | "recommended" }, ...],
  "medicines":     [...],
  "electronics":   [...],
  "clothing":      [...],
  "money":         [...],
  "connectivity":  [...]
}

Categories:
- documents: passport, tickets, hotel booking confirmation, photocopies, ID, driving permit, insurance card. Do NOT include visa — visa is tracked separately in the trip briefing (it has its own visa field), so it must never appear as a checklist item.
- medicines: a basic kit + destination-specific items (mosquito repellent for tropical, altitude meds for mountains, etc.). Include "consult a doctor for prescriptions" as the first medicines item.
- electronics: phone, charger, power bank, region-specific travel adapter (NAME the plug type for the destination), camera if relevant.
- clothing: weather + duration + cultural-norms aware. Specify counts where useful (e.g. "5 pairs socks" for a 5-day trip).
- money: cash to carry, FX considerations, card acceptance, common scams to watch.
- connectivity: eSIM/SIM, offline maps download (be specific — "Download Google Maps offline for {destination}"), translation app if non-English destination, messaging apps that work in the destination.

Rules:
- Be specific to the trip. "Pack a fleece" if the destination is cold; not generic clothing advice.
- Each item is one short imperative title. Reasons are one short line, optional.
- Use "must" for items where missing them blocks the trip (passport, prescription meds). Everything else is "recommended".
- 4-8 items per category. Avoid filler.
- No markdown, no preamble — just JSON.`;

export const prepChecklistProcessor: PlanProcessor = {
  kind: 'prep_checklist',
  watches: ['destination', 'flightOrigin', 'dates', 'travelers'],
  prereqsMet: trip =>
    Boolean(trip.destination && trip.flightOrigin && trip.dates && trip.travelers),
  // Long TTL — once generated, items live as prep nodes the user manages
  // directly. Re-running would risk re-adding items the user removed.
  cacheTtlMs: 365 * 24 * 60 * 60 * 1000,
  run: async (trip): Promise<ProcessorRunResult> => {
    const tripDays =
      Math.max(
        1,
        Math.round(
          (new Date(trip.dates[1]).getTime() - new Date(trip.dates[0]).getTime()) /
            (24 * 60 * 60 * 1000)
        ) + 1
      );

    const briefing = (trip.planChecks ?? [])
      .filter(c => c.kind === 'visa' || c.kind === 'weather')
      .map(c => `- ${c.kind}: ${c.summary ?? '(no summary)'}`)
      .join('\n');

    const prompt = `Trip:
- Origin: ${trip.flightOrigin}
- Destination: ${trip.destination}
- Dates: ${trip.dates[0]} → ${trip.dates[1]} (${tripDays} days)
- Travelers: ${trip.travelers.adults} adults${
      trip.travelers.children.length
        ? `, ${trip.travelers.children.length} children (${trip.travelers.children
            .map(c => c.label ?? `age ${c.age ?? '?'}`)
            .join(', ')})`
        : ''
    }

Known briefing:
${briefing || '(none yet)'}

Return the prep checklist JSON.`;

    const result = await llmJson<PrepResult>(SYSTEM, prompt);

    let total = 0;
    for (const category of CATEGORIES) {
      const items = result[category] ?? [];
      for (const item of items) {
        if (!item?.text) continue;
        // Visa lives in the trip briefing (its own visa plan-check), not the
        // checklist. Drop any visa item the LLM emits despite the prompt rule
        // so it never gets duplicated as a prep node.
        if (/\bvisas?\b/i.test(item.text)) continue;
        await addNode(trip.id, {
          title: item.text,
          type: 'prep',
          dayIndex: -1,
          notes: item.reason ?? undefined,
          tags: [
            'auto-prep',
            `cat:${category}`,
            ...(item.priority === 'must' ? ['priority:must'] : []),
          ],
        });
        total += 1;
      }
    }

    return {
      status: 'satisfied',
      summary: `Generated ${total} prep items across ${CATEGORIES.length} categories`,
    };
  },
};
