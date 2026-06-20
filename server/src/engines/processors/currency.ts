import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { hasFlightInfo } from './flightInfo.js';
import { llmJson } from './llm.js';

interface CurrencyResult {
  destinationCurrency: string;     // ISO code, e.g. "JPY"
  originCurrency: string;          // ISO code, e.g. "INR"
  approxRate: number;              // 1 origin = N destination (approximate)
  cashVsCard: string;              // 1 sentence — local norms
  tips: string[];                  // 2-4 tips ("avoid airport forex desks", etc.)
}

const SYSTEM = `You are a travel currency briefing assistant.
Given an origin and destination, return JSON describing the destination currency, an approximate FX rate (climate-of-the-market — you don't have a live rate, so use rough recent values), and local cash/card norms.

Schema:
{
  "destinationCurrency": string,    // ISO 4217 code
  "originCurrency": string,         // ISO 4217 code
  "approxRate": number,             // 1 unit of origin = N units of destination, approximate
  "cashVsCard": string,             // 1 sentence
  "tips": string[]                  // 2-4 practical tips
}

Rules:
- Mark approxRate as approximate; the user knows it's not live.
- Tips should be specific to the country pair (e.g. "Japan is cash-heavy; carry yen for small shops").`;

export const currencyProcessor: PlanProcessor = {
  kind: 'currency',
  watches: ['flightOrigin', 'flightDestination', 'flightDepartureTime', 'flightArrivalTime'],
  prereqsMet: hasFlightInfo,
  run: async (trip): Promise<ProcessorRunResult> => {
    const origin = trip.flightOrigin!;
    const destination = trip.flightDestination!;
    const prompt = `Origin: ${origin}
Destination: ${destination}

Return the currency briefing JSON.`;

    const result = await llmJson<CurrencyResult>(SYSTEM, prompt);

    return {
      status: 'not-required',
      summary: `1 ${result.originCurrency} ≈ ${result.approxRate} ${result.destinationCurrency}`,
      details: result,
    };
  },
};
