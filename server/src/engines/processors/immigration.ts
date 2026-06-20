import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { llmJson } from './llm.js';

// Day-of immigration guidance for the arrival country, tailored to the
// traveler mix. Surfaced on the Travel phase between the flight and the stay
// (flight → immigration → hotel mirrors the real arrival sequence). Purely
// informational — status is always 'not-required'.
interface ImmigrationResult {
  steps: string[];          // ordered "how to clear immigration" walk-through
  tips: string[];           // general do/don't tips for this destination
  travelerNotes: string[];  // notes specific to THIS group (kids, families, etc.)
  summary: string;          // one-line headline ("e-Gates open to most; family lanes for kids")
}

const SYSTEM = `You are an arrivals/immigration assistant. Given an origin, an arrival country, and the traveler mix, explain how to clear immigration on arrival and give tailored tips.

Schema:
{
  "steps": string[],          // 4-7 ordered steps from deplaning to exiting immigration (arrival/landing card, queue choice, biometrics, officer questions, baggage, customs)
  "tips": string[],           // 3-5 destination-specific tips (documents to have ready, what NOT to do/say, common pitfalls)
  "travelerNotes": string[],  // 1-4 notes SPECIFIC to this traveler mix
  "summary": string           // one short line summarizing the arrival experience
}

Rules:
- Steps are concrete and ordered. Name the actual mechanism for the destination where known (e-Gates, visa-on-arrival counter, arrival card, APC kiosks).
- travelerNotes MUST reflect the given mix: families with children (family/priority lanes, each child needs their own passport, keep kids' documents together), infants, solo adults, large groups. If the mix has children, address them explicitly.
- tips are practical and specific to the destination, not generic.
- Keep every item to one short sentence. No markdown, no preamble — JSON only.`;

export const immigrationProcessor: PlanProcessor = {
  kind: 'immigration',
  watches: ['flightOrigin', 'flightDestination', 'destination', 'travelers'],
  prereqsMet: trip => Boolean(trip.flightOrigin && trip.flightDestination),
  run: async (trip): Promise<ProcessorRunResult> => {
    const origin = trip.flightOrigin!;
    const arrival = trip.flightDestination!;

    const childDesc = trip.travelers.children.length
      ? trip.travelers.children
          .map(c => c.label ?? (c.age != null ? `age ${c.age}` : 'child'))
          .join(', ')
      : 'none';

    const prompt = `Origin: ${origin}
Arrival country/city: ${arrival}${trip.destination ? ` (destination: ${trip.destination})` : ''}
Travelers: ${trip.travelers.adults} adults, ${trip.travelers.children.length} children (${childDesc})

Return the immigration guidance JSON.`;

    const result = await llmJson<ImmigrationResult>(SYSTEM, prompt);

    return {
      status: 'not-required',
      summary: result.summary ?? `Arrival guidance for ${arrival}`,
      details: result,
    };
  },
};
