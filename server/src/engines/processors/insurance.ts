import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { hasFlightInfo } from './flightInfo.js';
import { llmJson } from './llm.js';

interface InsuranceResult {
  mandatory: boolean;            // is travel/medical insurance legally required for entry?
  recommended: boolean;          // is it strongly recommended even if not mandatory?
  reasons: string[];             // bullet points — "high OPD costs", "Schengen requires €30k cover", etc.
  minCoverage?: string;          // e.g. "€30,000 medical" if mandatory specifies a floor
}

const SYSTEM = `You are a travel-insurance briefing assistant.
Given an origin and destination, return JSON describing whether travel/medical insurance is mandatory for entry, recommended, and why.

Schema:
{
  "mandatory": boolean,           // legally required for entry/visa?
  "recommended": boolean,         // strongly recommended even if not mandatory?
  "reasons": string[],            // 2-4 specific reasons
  "minCoverage": string | null    // coverage floor if the destination specifies one
}

Rules:
- "mandatory" only when the destination has a documented visa/entry requirement (e.g. Schengen, Cuba).
- Reasons must be specific (high OPD costs, remote regions with limited care, adventure activities).`;

export const insuranceProcessor: PlanProcessor = {
  kind: 'insurance',
  watches: ['flightOrigin', 'flightDestination', 'flightDepartureTime', 'flightArrivalTime'],
  prereqsMet: hasFlightInfo,
  run: async (trip): Promise<ProcessorRunResult> => {
    const origin = trip.flightOrigin!;
    const destination = trip.flightDestination!;
    const prompt = `Origin: ${origin}
Destination: ${destination}
Travelers: ${trip.travelers.adults} adults, ${trip.travelers.children.length} children

Return the insurance briefing JSON.`;

    const result = await llmJson<InsuranceResult>(SYSTEM, prompt);

    if (result.mandatory) {
      return {
        status: 'required',
        summary: `Travel insurance mandatory${result.minCoverage ? ` (min ${result.minCoverage})` : ''}`,
        details: result,
      };
    }
    if (result.recommended) {
      return {
        status: 'required',
        summary: 'Travel insurance recommended',
        details: result,
      };
    }
    return {
      status: 'not-required',
      summary: 'Travel insurance not required',
      details: result,
    };
  },
};
