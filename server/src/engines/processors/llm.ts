import OpenAI from 'openai';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Shared helper for LLM-backed plan-check processors. Returns parsed JSON
// from a single chat completion in JSON mode.
export async function llmJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  const completion = await openai.chat.completions.create({
    model: 'gpt-4o',
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
  });
  const raw = completion.choices[0].message.content ?? '{}';
  return JSON.parse(raw) as T;
}
