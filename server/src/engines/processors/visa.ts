import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { hasFlightInfo } from './flightInfo.js';
import { llmJson } from './llm.js';

interface VisaResult {
  required: boolean;        // does the traveler need a visa?
  visaType?: string;        // e.g. "e-visa", "visa on arrival", "embassy"
  notes?: string;           // important caveats — passport validity, fees, processing time
}

const SYSTEM = `You are a visa-requirements assistant.
Given a traveler's country/city of origin and destination, return JSON describing whether a visa is required for a typical tourist visit (≤30 days).

Schema:
{
  "required": boolean,
  "visaType": string | null,    // "visa-free", "visa on arrival", "e-visa", "embassy"
  "notes": string | null         // 1-2 sentences: passport validity rule, processing time, fees, or caveats
}

Rules:
- If unsure about a specific country pair, set required=true and notes="Verify with official consulate before travel".
- Keep notes concise. No marketing fluff.`;

export const visaProcessor: PlanProcessor = {
  kind: 'visa',
  watches: ['flightOrigin', 'flightDestination', 'flightDepartureTime', 'flightArrivalTime'],
  prereqsMet: hasFlightInfo,
  run: async (trip): Promise<ProcessorRunResult> => {
    const origin = trip.flightOrigin!;
    const destination = trip.flightDestination!;

    const prompt = `Origin: ${origin}
Destination: ${destination}
Travelers: ${trip.travelers.adults} adults, ${trip.travelers.children.length} children

Return the visa requirements JSON.`;

    const result = await llmJson<VisaResult>(SYSTEM, prompt);

    if (!result.required) {
      return {
        status: 'not-required',
        summary: `Visa not required (${result.visaType ?? 'visa-free'}) for ${origin} → ${destination}`,
        details: result,
      };
    }

    return {
      status: 'required',
      summary: `Visa required (${result.visaType ?? 'embassy'}) for ${origin} → ${destination}`,
      details: result,
    };
  },
};
