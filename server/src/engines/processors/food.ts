import type { PlanProcessor, ProcessorRunResult } from '../planEngine.js';
import { llmJson } from './llm.js';

interface FoodResult {
  mustTry: Array<{ name: string; description: string }>;  // 4-6 dishes
  dietaryNotes?: string;                                  // veg/halal availability etc.
}

const SYSTEM = `You are a travel-food recommender.
Given a destination, return JSON listing 4-6 iconic local dishes a first-time visitor should try, with one-sentence descriptions.

Schema:
{
  "mustTry": [
    { "name": string, "description": string }
  ],
  "dietaryNotes": string | null     // 1 sentence on veg/halal/vegan availability if relevant
}

Rules:
- Local and specific. Skip generic "street food" — name the actual dish.
- Tailor dietary notes to the traveler context provided.`;

export const foodProcessor: PlanProcessor = {
  kind: 'food',
  watches: ['destination'],
  prereqsMet: trip => Boolean(trip.destination),
  run: async (trip): Promise<ProcessorRunResult> => {
    const prompt = `Destination: ${trip.destination}
Travelers: ${trip.travelers.adults} adults, ${trip.travelers.children.length} children

Return the food recommendations JSON.`;

    const result = await llmJson<FoodResult>(SYSTEM, prompt);

    const top = result.mustTry.slice(0, 3).map(d => d.name).join(', ');
    return {
      status: 'not-required',
      summary: `Try: ${top}`,
      details: result,
    };
  },
};
