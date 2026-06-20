import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { llmJson } from './llm.js';

interface WeatherResult {
  summary: string;          // "Hot and humid, expect monsoon showers"
  highC: number;            // typical daytime high in C
  lowC: number;             // typical nighttime low in C
  rainExpected: boolean;
  packingHints: string[];   // ["umbrella", "light cottons", "sunscreen"]
}

const SYSTEM = `You are a travel-weather briefing assistant.
Given a destination and a date range, return JSON describing the expected weather based on typical seasonal patterns (you do not have a live forecast, so use climate norms).

Schema:
{
  "summary": string,           // 1 sentence — overall conditions
  "highC": number,             // typical daytime high in Celsius
  "lowC": number,              // typical nighttime low in Celsius
  "rainExpected": boolean,
  "packingHints": string[]     // 3-5 items
}

Rules:
- Base on long-term climate averages for that month.
- Be specific. "Hot" → give numbers.`;

// Re-run weather more aggressively as the trip approaches — climate norms
// don't change, but we want it visible early too.
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const weatherProcessor: PlanProcessor = {
  kind: 'weather',
  watches: ['destination', 'dates'],
  prereqsMet: trip => Boolean(trip.destination && trip.dates?.[0] && trip.dates?.[1]),
  cacheTtlMs: SEVEN_DAYS_MS,
  run: async (trip): Promise<ProcessorRunResult> => {
    const prompt = `Destination: ${trip.destination}
Dates: ${trip.dates[0]} to ${trip.dates[1]}

Return the weather briefing JSON.`;

    const result = await llmJson<WeatherResult>(SYSTEM, prompt);

    return {
      status: 'not-required',
      summary: `${result.summary} (${result.lowC}–${result.highC}°C)`,
      details: result,
    };
  },
};
