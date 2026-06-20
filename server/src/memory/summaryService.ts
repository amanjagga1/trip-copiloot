import OpenAI from 'openai';
import type { TripMemory, Message } from '@trip-engine/shared';
import { UNPLANNED_DAY } from '@trip-engine/shared';
import { getStore } from '../storage/index.js';
import { getTrip, getNodesForTrip } from '../services/contextService.js';
import { TRIP_SUMMARY_PROMPT, CONVERSATION_SUMMARY_PROMPT } from './summaryPrompts.js';

function formatDayLabel(dayIndex: number): string {
  if (dayIndex === UNPLANNED_DAY) return 'unplanned';
  if (dayIndex === -1) return 'prep';
  return `day ${dayIndex}`;
}

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const SUMMARY_MODEL = 'gpt-4o-mini'; // cheap & fast — summaries don't need top-tier
const RECENT_MESSAGES_FOR_SUMMARY = 60;

// Build a compact textual snapshot of the structured trip state for the
// summary LLM. Same shape used by the orchestrator's prompt builder.
function buildTripSnapshot(
  trip: NonNullable<Awaited<ReturnType<typeof getTrip>>>,
  nodes: Awaited<ReturnType<typeof getNodesForTrip>>
): string {
  const lines: string[] = [];
  lines.push(`Destination: ${trip.destination ?? '(not set)'}`);
  lines.push(`Dates: ${trip.dates[0]} → ${trip.dates[1]}`);
  lines.push(
    `Travelers: ${trip.travelers.adults} adults` +
      (trip.travelers.children.length
        ? `, ${trip.travelers.children
            .map(c => c.label ?? `child${c.age ? ` (${c.age})` : ''}`)
            .join(', ')}`
        : '')
  );
  lines.push(`Phase: ${trip.phase}`);
  if (trip.flightNumber) lines.push(`Flight: ${trip.flightNumber}`);
  if (trip.flightDepartureTime) lines.push(`Departure: ${trip.flightDepartureTime}`);
  if (trip.flightArrivalTime) lines.push(`Arrival: ${trip.flightArrivalTime}`);
  if (trip.hotel) lines.push(`Hotel: ${trip.hotel}`);

  if (nodes.length) {
    lines.push('Nodes:');
    for (const n of nodes) {
      lines.push(
        `  - [${formatDayLabel(n.dayIndex)}] ${n.title} (${n.status}` +
          (n.time?.preferred ? `, ${n.time.preferred}` : '') +
          (n.location?.name ? ` @ ${n.location.name}` : '') +
          ')'
      );
    }
  }

  return lines.join('\n');
}

function renderTranscript(messages: Message[]): string {
  return messages
    .map(m => {
      if (m.role === 'tool') return `tool(${m.toolCallId ?? '?'}): ${m.content}`;
      return `${m.role}: ${m.content}`;
    })
    .join('\n');
}

// Produce a fresh TripMemory by calling the LLM twice (trip + conversation).
// Caller is responsible for persisting via store.saveMemory.
export async function generateMemory(tripId: string): Promise<TripMemory | null> {
  const store = getStore();
  const trip = await getTrip(tripId);
  if (!trip) return null;

  const [nodes, conversation, existing, totalMessages] = await Promise.all([
    getNodesForTrip(tripId),
    store.getConversation(tripId, RECENT_MESSAGES_FOR_SUMMARY),
    store.getMemory(tripId),
    store.countMessages(tripId),
  ]);

  const snapshot = buildTripSnapshot(trip, nodes);
  const transcript = renderTranscript(conversation);

  const [tripSummary, conversationSummary] = await Promise.all([
    openai.chat.completions
      .create({
        model: SUMMARY_MODEL,
        messages: [
          { role: 'system', content: TRIP_SUMMARY_PROMPT },
          { role: 'user', content: snapshot },
        ],
        temperature: 0,
      })
      .then(r => r.choices[0].message.content?.trim() ?? '')
      .catch(err => {
        console.error('trip summary failed', err);
        return existing?.tripSummary ?? '';
      }),
    openai.chat.completions
      .create({
        model: SUMMARY_MODEL,
        messages: [
          { role: 'system', content: CONVERSATION_SUMMARY_PROMPT },
          {
            role: 'user',
            content: transcript || '(no conversation yet)',
          },
        ],
        temperature: 0,
      })
      .then(r => r.choices[0].message.content?.trim() ?? '')
      .catch(err => {
        console.error('conversation summary failed', err);
        return existing?.conversationSummary ?? '';
      }),
  ]);

  return {
    tripId,
    tripSummary,
    conversationSummary,
    generatedAt: new Date().toISOString(),
    freshnessVersion: (existing?.freshnessVersion ?? 0) + 1,
    isDirty: false,
    messageCountAtGeneration: totalMessages,
  };
}
